using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using TecnoFix.Data;
using TecnoFix.DTO;
using TecnoFix.Exceptions;
using TecnoFix.Models;
using TecnoFix.Repositories;
using TecnoFix.Services;

namespace BackTecnoFix.Tests;

// ADM-001: catálogo de tipos de equipo (registrar, editar, habilitar y deshabilitar).
//
// La regla «solo se puede deshabilitar si todas sus órdenes están entregadas» se consulta
// con SQL nativo de Postgres sobre el enum order_status. En SQLite el estado se guarda
// como número, así que el caso «solo órdenes entregadas» se prueba de forma manual.
public class EquipmentTypeServiceTests : IAsyncLifetime
{
    private SqliteConnection connection = null!;
    private AppDbContext context = null!;
    private EquipmentTypeService service = null!;

    public async Task InitializeAsync()
    {
        connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await context.Database.EnsureCreatedAsync();
        service = new EquipmentTypeService(new EquipmentTypeRepository(context));
    }

    public async Task DisposeAsync()
    {
        await context.DisposeAsync();
        await connection.DisposeAsync();
    }

    [Fact]
    public async Task registersANewTypeEnabledWithTrimmedValues()
    {
        var created = await service.create(new EquipmentTypeRequestDTO { name = "  Notebook ", description = "  Portátiles " });

        Assert.Equal("Notebook", created.name);
        Assert.Equal("Portátiles", created.description);
        Assert.True(created.enabled);
        Assert.Single(context.equipmentTypes);
    }

    [Fact]
    public async Task blankDescriptionIsStoredAsEmpty()
    {
        var created = await service.create(new EquipmentTypeRequestDTO { name = "Impresora", description = "   " });

        Assert.Null(created.description);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task nameIsRequiredWhenRegistering(string name)
    {
        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            service.create(new EquipmentTypeRequestDTO { name = name }));

        Assert.Equal("Debe completar el campo Nombre", exception.Message);
        Assert.Empty(context.equipmentTypes);
    }

    [Fact]
    public async Task nameMustBeUniqueIgnoringCase()
    {
        await service.create(new EquipmentTypeRequestDTO { name = "Notebook" });

        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            service.create(new EquipmentTypeRequestDTO { name = " NOTEBOOK " }));

        Assert.Equal("El tipo de equipo ingresado ya se encuentra registrado", exception.Message);
        Assert.Equal(409, exception.statusCode);
        Assert.Single(context.equipmentTypes);
    }

    [Fact]
    public async Task editsNameAndDescription()
    {
        var created = await service.create(new EquipmentTypeRequestDTO { name = "Notebook", description = "Antes" });

        var updated = await service.update(created.id, new EquipmentTypeRequestDTO { name = "Notebook gamer", description = "Después" });

        Assert.Equal("Notebook gamer", updated.name);
        Assert.Equal("Después", updated.description);
    }

    [Fact]
    public async Task editingOnlyTheCaseOfTheSameNameIsAllowed()
    {
        var created = await service.create(new EquipmentTypeRequestDTO { name = "notebook" });

        var updated = await service.update(created.id, new EquipmentTypeRequestDTO { name = "Notebook" });

        Assert.Equal("Notebook", updated.name);
    }

    [Fact]
    public async Task cannotRenameToAnotherExistingName()
    {
        await service.create(new EquipmentTypeRequestDTO { name = "Notebook" });
        var printer = await service.create(new EquipmentTypeRequestDTO { name = "Impresora" });

        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            service.update(printer.id, new EquipmentTypeRequestDTO { name = "notebook" }));

        Assert.Equal("El tipo de equipo ingresado ya se encuentra registrado", exception.Message);
        Assert.Equal("Impresora", (await context.equipmentTypes.AsNoTracking().SingleAsync(e => e.id == printer.id)).name);
    }

    [Fact]
    public async Task nameIsRequiredWhenEditing()
    {
        var created = await service.create(new EquipmentTypeRequestDTO { name = "Notebook" });

        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            service.update(created.id, new EquipmentTypeRequestDTO { name = " " }));

        Assert.Equal("Debe completar el campo Nombre", exception.Message);
    }

    [Fact]
    public async Task unknownTypesReturn404()
    {
        var exception = await Assert.ThrowsAsync<BusinessException>(() => service.toggleStatus(Guid.NewGuid()));

        Assert.Equal(404, exception.statusCode);
    }

    [Fact]
    public async Task aTypeWithoutOrdersCanBeDisabledAndEnabledAgain()
    {
        var created = await service.create(new EquipmentTypeRequestDTO { name = "Notebook" });

        var disabled = await service.toggleStatus(created.id);
        Assert.False(disabled.enabled);

        var enabled = await service.toggleStatus(created.id);
        Assert.True(enabled.enabled);
    }

    [Fact]
    public async Task aTypeWithOrdersInProgressCannotBeDisabled()
    {
        var created = await service.create(new EquipmentTypeRequestDTO { name = "Notebook" });
        await addOrder(created.id, OrderStatus.IN_REPAIR);

        var exception = await Assert.ThrowsAsync<BusinessException>(() => service.toggleStatus(created.id));

        Assert.Equal("El tipo de equipo tiene órdenes en proceso y no puede ser deshabilitado", exception.Message);
        Assert.True((await context.equipmentTypes.AsNoTracking().SingleAsync()).enabled);
    }

    // Un tipo deshabilitado no se ofrece en ORD-001, pero sigue en el catálogo completo.
    [Fact]
    public async Task disabledTypesAreHiddenFromNewOrdersButKeptInTheCatalog()
    {
        var notebook = await service.create(new EquipmentTypeRequestDTO { name = "Notebook" });
        await service.create(new EquipmentTypeRequestDTO { name = "Impresora" });
        await service.toggleStatus(notebook.id);

        var enabled = await service.getEnabled();
        var all = await service.getAll();

        Assert.Equal(new[] { "Impresora" }, enabled.Select(e => e.name));
        Assert.Equal(2, all.Count());
    }

    private async Task addOrder(Guid equipmentTypeId, OrderStatus status)
    {
        var client = new User { id = Guid.NewGuid(), role = UserRole.CLIENT, name = "Juan Pérez", email = $"{Guid.NewGuid()}@example.test", password = "hash" };
        context.users.Add(client);
        context.repairOrders.Add(new RepairOrder
        {
            clientId = client.id,
            equipmentTypeId = equipmentTypeId,
            status = status,
            brandModel = "Lenovo ThinkPad T14",
            faultDescription = "No enciende"
        });
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
    }
}
