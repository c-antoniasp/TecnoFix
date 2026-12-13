using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using TecnoFix.Data;
using TecnoFix.DTO;
using TecnoFix.Exceptions;
using TecnoFix.Models;
using TecnoFix.Repositories;
using TecnoFix.Services;

namespace BackTecnoFix.Tests;

// Pruebas unitarias para registro de entrega de equipos
public class OrderDeliveryServiceTests : IAsyncLifetime
{
    private SqliteConnection connection = null!;
    private AppDbContext context = null!;
    private RepairOrderService service = null!;
    private User client = null!;
    private User technician = null!;
    private User admin = null!;
    private EquipmentType notebook = null!;

    public async Task InitializeAsync()
    {
        connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await context.Database.EnsureCreatedAsync();

        client = newUser(UserRole.CLIENT, "Juan Pérez", "juan@example.test", "123456785");
        technician = newUser(UserRole.TECHNICIAN, "Ana Rojas", "ana@example.test");
        admin = newUser(UserRole.ADMIN, "Antonio Barraza", "admin@example.test");
        notebook = new EquipmentType { id = Guid.NewGuid(), name = "Notebook", enabled = true };
        context.users.AddRange(client, technician, admin);
        context.equipmentTypes.Add(notebook);
        await context.SaveChangesAsync();

        service = new RepairOrderService(new RepairOrderRepository(context), new EquipmentTypeRepository(context));
    }

    public async Task DisposeAsync()
    {
        await context.DisposeAsync();
        await connection.DisposeAsync();
    }

    [Fact]
    public async Task registersDeliveryWhenOrderIsReadyForPickupAndLogsEvent()
    {
        var order = await createOrderWithStatus(OrderStatus.READY_FOR_PICKUP);

        var response = await service.registerDelivery(
            order.id,
            new RegisterDeliveryRequestDTO
            {
                pickupName = "  María Pérez  ",
                deliveryNotes = "  Retira con cargador original  "
            },
            technician.id);

        var updated = await context.repairOrders.Include(o => o.logs).SingleAsync(o => o.id == order.id);
        Assert.Equal(order.id, response.orderNumber);
        Assert.Equal(nameof(OrderStatus.DELIVERED), response.status);
        Assert.Equal(OrderStatus.DELIVERED, updated.status);
        Assert.Equal("María Pérez", updated.pickupName);
        Assert.Equal("Retira con cargador original", updated.deliveryNotes);
        Assert.NotNull(updated.deliveredAt);

        var log = Assert.Single(updated.logs);
        Assert.Equal(technician.id, log.responsibleUserId);
        Assert.Equal(OrderStatus.DELIVERED, log.loggedStatus);
        Assert.Equal(updated.deliveredAt, log.loggedAt);
    }

    [Fact]
    public async Task registersDeliveryWhenOrderIsRejectedWithoutOptionalNotes()
    {
        var order = await createOrderWithStatus(OrderStatus.REJECTED);

        var response = await service.registerDelivery(
            order.id,
            new RegisterDeliveryRequestDTO
            {
                pickupName = "Juan Pérez",
                deliveryNotes = "   "
            },
            admin.id);

        var updated = await context.repairOrders.Include(o => o.logs).SingleAsync(o => o.id == order.id);
        Assert.Equal(OrderStatus.DELIVERED, updated.status);
        Assert.Equal("Juan Pérez", response.pickupName);
        Assert.Null(updated.deliveryNotes);
        Assert.NotNull(updated.deliveredAt);
        Assert.Equal(admin.id, Assert.Single(updated.logs).responsibleUserId);
    }

    [Theory]
    [InlineData(OrderStatus.RECEIVED)]
    [InlineData(OrderStatus.IN_DIAGNOSIS)]
    [InlineData(OrderStatus.QUOTED)]
    [InlineData(OrderStatus.IN_REPAIR)]
    [InlineData(OrderStatus.DELIVERED)]
    public async Task rejectsDeliveryWhenOrderIsNotReadyForPickupOrRejected(OrderStatus invalidStatus)
    {
        var order = await createOrderWithStatus(invalidStatus);

        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            service.registerDelivery(
                order.id,
                new RegisterDeliveryRequestDTO { pickupName = "Juan Pérez" },
                technician.id));

        Assert.Equal(400, exception.statusCode);
        Assert.Equal("El equipo aún no está listo para retiro", exception.Message);
    }

    [Fact]
    public async Task rejectsDeliveryWhenPickupNameIsEmpty()
    {
        var order = await createOrderWithStatus(OrderStatus.READY_FOR_PICKUP);

        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            service.registerDelivery(
                order.id,
                new RegisterDeliveryRequestDTO { pickupName = "   ", deliveryNotes = "Observación" },
                technician.id));

        Assert.Equal(400, exception.statusCode);
        Assert.Equal("Debe completar el campo Nombre de quien retira el equipo", exception.Message);
    }

    [Fact]
    public async Task returnsNotFoundWhenOrderDoesNotExist()
    {
        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            service.registerDelivery(
                999,
                new RegisterDeliveryRequestDTO { pickupName = "Juan Pérez" },
                admin.id));

        Assert.Equal(404, exception.statusCode);
    }

    [Fact]
    public async Task getOrdersForDeliveryIncludesClientAndEquipmentDetails()
    {
        var order = await createOrderWithStatus(OrderStatus.READY_FOR_PICKUP);

        var list = await service.getOrdersForDelivery();

        var item = Assert.Single(list);
        Assert.Equal(order.id, item.orderId);
        Assert.Equal(client.name, item.clientName);
        Assert.Equal(client.rut, item.clientRut);
        Assert.Equal(notebook.name, item.equipmentType);
        Assert.Equal(nameof(OrderStatus.READY_FOR_PICKUP), item.status);
    }

    private async Task<RepairOrder> createOrderWithStatus(OrderStatus status)
    {
        var order = new RepairOrder
        {
            clientId = client.id,
            technicianId = technician.id,
            equipmentTypeId = notebook.id,
            status = status,
            brandModel = "Lenovo ThinkPad T14",
            faultDescription = "No enciende",
            laborCost = 15000,
            partsCost = 25000
        };
        context.repairOrders.Add(order);
        await context.SaveChangesAsync();
        return order;
    }

    private static User newUser(UserRole role, string name, string email, string? rut = null) => new()
    {
        id = Guid.NewGuid(),
        role = role,
        name = name,
        email = email,
        password = "hash",
        rut = rut
    };
}
