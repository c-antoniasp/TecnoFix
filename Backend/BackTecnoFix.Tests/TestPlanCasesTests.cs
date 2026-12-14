using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using TecnoFix.Data;
using TecnoFix.DTO;
using TecnoFix.Exceptions;
using TecnoFix.Models;
using TecnoFix.Repositories;
using TecnoFix.Services;

namespace BackTecnoFix.Tests;

// Casos del plan de pruebas (tabla de la presentación). Cada test corresponde a una fila,
// con los mismos datos de prueba y el resultado esperado escrito en la tabla.
// Para ejecutar solo el plan: dotnet test --filter "FullyQualifiedName~TestPlanCasesTests"
public class TestPlanCasesTests : IAsyncLifetime
{
    private SqliteConnection connection = null!;
    private AppDbContext context = null!;
    private RepairOrderRepository repairOrderRepository = null!;
    private CapturingEmailService email = null!;
    private User client = null!;
    private User otherClient = null!;
    private User technician = null!;
    private User admin = null!;
    private EquipmentType notebook = null!;

    public async Task InitializeAsync()
    {
        QuestPDF.Settings.License = QuestPDF.Infrastructure.LicenseType.Community;

        connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await context.Database.EnsureCreatedAsync();

        client = newUser(UserRole.CLIENT, "Juan Pérez", "juan@example.test");
        otherClient = newUser(UserRole.CLIENT, "María Soto", "maria@example.test");
        technician = newUser(UserRole.TECHNICIAN, "Ana Rojas", "ana@example.test");
        admin = newUser(UserRole.ADMIN, "Antonio Barraza", "admin@example.test");
        notebook = new EquipmentType { id = Guid.NewGuid(), name = "Notebook", enabled = true };
        context.users.AddRange(client, otherClient, technician, admin);
        context.equipmentTypes.Add(notebook);
        await context.SaveChangesAsync();

        repairOrderRepository = new RepairOrderRepository(context);
        email = new CapturingEmailService();
    }

    public async Task DisposeAsync()
    {
        await context.DisposeAsync();
        await connection.DisposeAsync();
    }

    // ORD-004 #1: avanzar una orden «En reparación» a «Lista para retiro».
    [Fact]
    public async Task ord004_1_advancesToReadyForPickupLogsAndEmailsThePdf()
    {
        var order = await addOrder(OrderStatus.IN_REPAIR);

        var response = await orderStatusService().updateStatus(order.id,
            new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "Reparación terminada." }, technician.id);

        Assert.Equal(OrderStatus.READY_FOR_PICKUP, await statusOf(order.id));
        var log = Assert.Single(await logsOf(order.id));
        Assert.Equal(OrderStatus.READY_FOR_PICKUP, log.loggedStatus);
        Assert.Equal("Reparación terminada.", log.comment);
        Assert.Equal(technician.id, log.responsibleUserId);

        Assert.True(response.clientNotified);
        var sent = Assert.Single(email.sent);
        Assert.Equal(client.email, sent.to);
        Assert.NotNull(sent.attachment);
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(sent.attachment!.content, 0, 4));
    }

    // ORD-004 #2: rechazar el cambio de estado sin comentario.
    [Fact]
    public async Task ord004_2_rejectsTheChangeWithoutComment()
    {
        var order = await addOrder(OrderStatus.IN_REPAIR);

        var exception = await Assert.ThrowsAsync<BusinessException>(() => orderStatusService().updateStatus(order.id,
            new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "" }, technician.id));

        Assert.Equal("Debe ingresar un comentario del avance", exception.Message);
        Assert.Equal(OrderStatus.IN_REPAIR, await statusOf(order.id));
        Assert.Empty(email.sent);
    }

    // ORD-005 #1: el cliente consulta el seguimiento de su orden «Presupuestada».
    // El ERS pide el historial ordenado desde el evento más reciente al más antiguo.
    [Fact]
    public async Task ord005_1_clientSeesStatusEquipmentFailureBudgetAndNewestFirstHistory()
    {
        var order = await addOrder(OrderStatus.QUOTED, technicalDiagnosis: "Placa madre dañada");
        context.orderLogs.AddRange(
            newLog(order.id, OrderStatus.RECEIVED, admin.id, new DateTime(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc)),
            newLog(order.id, OrderStatus.IN_DIAGNOSIS, technician.id, new DateTime(2026, 12, 2, 12, 0, 0, DateTimeKind.Utc)),
            newLog(order.id, OrderStatus.QUOTED, technician.id, new DateTime(2026, 12, 3, 12, 0, 0, DateTimeKind.Utc)));
        await context.SaveChangesAsync();

        var tracking = await repairOrderService().getClientOrderTracking(order.id, client.id);

        Assert.Equal("QUOTED", tracking.detail.order.status);
        Assert.Equal("Notebook", tracking.detail.order.equipmentType);
        Assert.Equal("HP Pavilion", tracking.detail.order.brandModel);
        Assert.Equal("No enciende", tracking.detail.order.reportedFailure);
        Assert.NotNull(tracking.detail.budget);
        Assert.Equal(40000, tracking.detail.budget!.totalCost);
        Assert.Equal(new[] { "QUOTED", "IN_DIAGNOSIS", "RECEIVED" }, tracking.history.Select(h => h.status));
    }

    // ORD-005 #2: el cliente no puede ver una orden de otro cliente.
    [Fact]
    public async Task ord005_2_clientCannotSeeAnotherClientsOrder()
    {
        var order = await addOrder(OrderStatus.QUOTED);

        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            repairOrderService().getClientOrderTracking(order.id, otherClient.id));

        Assert.Equal("No tiene acceso a esta orden.", exception.Message);
        Assert.Equal(403, exception.statusCode);
    }

    // ORD-006 #1: registrar la entrega de una orden lista para retiro.
    [Fact]
    public async Task ord006_1_registersTheDeliveryWithDateTimeAndPickupName()
    {
        var order = await addOrder(OrderStatus.READY_FOR_PICKUP);
        var before = DateTime.UtcNow;

        var response = await repairOrderService().registerDelivery(order.id,
            new RegisterDeliveryRequestDTO { pickupName = "María Pérez", deliveryNotes = null }, technician.id);

        context.ChangeTracker.Clear();
        var saved = await context.repairOrders.SingleAsync(o => o.id == order.id);
        Assert.Equal(OrderStatus.DELIVERED, saved.status);
        Assert.Equal("María Pérez", saved.pickupName);
        Assert.Null(saved.deliveryNotes);
        Assert.NotNull(saved.deliveredAt);
        Assert.InRange(saved.deliveredAt!.Value, before.AddSeconds(-1), DateTime.UtcNow.AddSeconds(1));
        Assert.Equal("DELIVERED", response.status);
        Assert.Equal(OrderStatus.DELIVERED, Assert.Single(await logsOf(order.id)).loggedStatus);
    }

    // ORD-006 #2: rechazar la entrega de una orden que no está lista.
    [Fact]
    public async Task ord006_2_rejectsTheDeliveryOfAnOrderNotReady()
    {
        var order = await addOrder(OrderStatus.IN_REPAIR);

        var exception = await Assert.ThrowsAsync<BusinessException>(() => repairOrderService().registerDelivery(order.id,
            new RegisterDeliveryRequestDTO { pickupName = "María Pérez" }, technician.id));

        Assert.Equal("El equipo aún no está listo para retiro", exception.Message);
        Assert.Equal(OrderStatus.IN_REPAIR, await statusOf(order.id));
    }

    // ADM-002 #1: consultar un rango válido y exportar a PDF.
    [Fact]
    public async Task adm002_1_queriesAValidRangeAndExportsThePdf()
    {
        // Entregada y aprobada: recibida el 02-12 y entregada el 05-12 (3 días), $40.000.
        await addOrder(OrderStatus.DELIVERED, budgetApproved: true,
            receivedAt: utc(2026, 12, 2), deliveredAt: utc(2026, 12, 5));
        await addOrder(OrderStatus.REJECTED, budgetApproved: false, receivedAt: utc(2026, 12, 10));
        await addOrder(OrderStatus.IN_REPAIR, budgetApproved: true, receivedAt: utc(2026, 12, 20));
        // Fuera del rango: no se cuenta.
        await addOrder(OrderStatus.RECEIVED, receivedAt: utc(2026, 11, 25));

        var statistics = await new StatisticsService(new StatisticsRepository(context))
            .getOrderStatistics("2026-12-01", "2026-12-31");

        Assert.Equal(3, statistics.totalOrders);
        Assert.Equal(1, statistics.ordersByStatus.Single(s => s.status == "DELIVERED").count);
        Assert.Equal(1, statistics.ordersByStatus.Single(s => s.status == "REJECTED").count);
        Assert.Equal(1, statistics.ordersByStatus.Single(s => s.status == "IN_REPAIR").count);
        Assert.Equal(3, Assert.Single(statistics.ordersByTechnician).count);
        Assert.Equal(2, statistics.approvedBudgets);
        Assert.Equal(1, statistics.rejectedBudgets);
        Assert.Equal(3.0, statistics.averageAttentionDays);
        Assert.Equal(40000, statistics.totalBilled);

        byte[] pdf = new StatisticsPdfService().generate(statistics);
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(pdf, 0, 4));
    }

    // ADM-002 #2: rechazar un rango invertido.
    [Fact]
    public async Task adm002_2_rejectsAnInvertedRange()
    {
        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            new StatisticsService(new StatisticsRepository(context)).getOrderStatistics("2026-12-31", "2026-12-01"));

        Assert.Equal("La fecha de inicio no puede ser posterior a la fecha de término", exception.Message);
    }

    // USU-001 #1 (regresión): el login sigue validando el formato del correo.
    [Fact]
    public async Task usu001_1_loginStillValidatesTheEmailFormat()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Jwt:Key"] = "clave-de-pruebas-de-al-menos-32-caracteres",
                ["Jwt:Issuer"] = "TecnoFix",
                ["Jwt:Audience"] = "TecnoFix"
            })
            .Build();
        var auth = new AuthService(new UserRepository(context), configuration);

        var exception = await Assert.ThrowsAsync<AuthException>(() =>
            auth.login(new LoginRequestDTO { email = "usuario@correo", password = "Clave1234" }));

        Assert.Equal("El correo electrónico no tiene un formato válido", exception.Message);
        Assert.Equal(400, exception.statusCode);
    }

    // ORD-001 #1 (regresión): registrar una orden con datos válidos.
    [Fact]
    public async Task ord001_1_registersAnOrderWithCorrelativeNumberReceivedStatusAndFirstLog()
    {
        var service = repairOrderService();
        var request = new RegisterRepairOrderRequestDTO
        {
            clientId = client.id,
            equipmentTypeId = notebook.id,
            brandModel = "HP Pavilion",
            faultDescription = "No enciende"
        };

        var first = await service.registerOrder(request, technician.id, isTechnician: true);
        var second = await service.registerOrder(request, technician.id, isTechnician: true);

        Assert.Equal(first.orderNumber + 1, second.orderNumber);
        Assert.Equal("RECEIVED", first.status);
        Assert.Equal(OrderStatus.RECEIVED, await statusOf(first.orderNumber));
        var log = Assert.Single(await logsOf(first.orderNumber));
        Assert.Equal(OrderStatus.RECEIVED, log.loggedStatus);
        Assert.Equal(technician.id, log.responsibleUserId);
    }

    // ORD-003 #1 (regresión): el cliente aprueba un presupuesto.
    [Fact]
    public async Task ord003_1_clientApprovesTheBudget()
    {
        var order = await addOrder(OrderStatus.QUOTED);

        var response = await repairOrderService().decideBudget(order.id, client.id, new BudgetDecisionRequestDTO(true));

        Assert.Equal("IN_REPAIR", response.status);
        Assert.Equal(OrderStatus.IN_REPAIR, await statusOf(order.id));
        var log = Assert.Single(await logsOf(order.id));
        Assert.Equal(OrderStatus.IN_REPAIR, log.loggedStatus);
        Assert.Equal(client.id, log.responsibleUserId);
    }

    // ADM-001 #1 (regresión): no deshabilitar un tipo con órdenes en proceso.
    [Fact]
    public async Task adm001_1_cannotDisableATypeWithOrdersInProgress()
    {
        await addOrder(OrderStatus.IN_REPAIR);

        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            new EquipmentTypeService(new EquipmentTypeRepository(context)).toggleStatus(notebook.id));

        Assert.Equal("El tipo de equipo tiene órdenes en proceso y no puede ser deshabilitado", exception.Message);
        context.ChangeTracker.Clear();
        Assert.True((await context.equipmentTypes.SingleAsync()).enabled);
    }

    private RepairOrderService repairOrderService() =>
        new(repairOrderRepository, new EquipmentTypeRepository(context));

    private OrderStatusService orderStatusService() =>
        new(repairOrderRepository, new OrderNotificationService(
            new OrderLogPdfGenerator(), email, NullLogger<OrderNotificationService>.Instance));

    private async Task<RepairOrder> addOrder(
        OrderStatus status,
        bool? budgetApproved = null,
        string? technicalDiagnosis = null,
        DateTime? receivedAt = null,
        DateTime? deliveredAt = null)
    {
        var order = new RepairOrder
        {
            clientId = client.id,
            technicianId = technician.id,
            equipmentTypeId = notebook.id,
            status = status,
            brandModel = "HP Pavilion",
            faultDescription = "No enciende",
            technicalDiagnosis = technicalDiagnosis,
            laborCost = 15000,
            partsCost = 25000,
            budgetApproved = budgetApproved,
            receivedAt = receivedAt ?? DateTime.UtcNow,
            deliveredAt = deliveredAt
        };
        context.repairOrders.Add(order);
        await context.SaveChangesAsync();
        return order;
    }

    private async Task<OrderStatus> statusOf(int orderId)
    {
        context.ChangeTracker.Clear();
        return (await context.repairOrders.AsNoTracking().SingleAsync(o => o.id == orderId)).status;
    }

    private Task<List<OrderLog>> logsOf(int orderId) =>
        context.orderLogs.AsNoTracking().Where(l => l.orderId == orderId).ToListAsync();

    private static OrderLog newLog(int orderId, OrderStatus status, Guid responsible, DateTime loggedAt) => new()
    {
        id = Guid.NewGuid(),
        orderId = orderId,
        responsibleUserId = responsible,
        loggedStatus = status,
        comment = "Avance",
        loggedAt = loggedAt
    };

    private static DateTime utc(int year, int month, int day) => new(year, month, day, 15, 0, 0, DateTimeKind.Utc);

    private static User newUser(UserRole role, string name, string email) => new()
    {
        id = Guid.NewGuid(),
        role = role,
        name = name,
        email = email,
        password = "hash"
    };

    private sealed class CapturingEmailService : IEmailService
    {
        internal List<(string to, EmailAttachment? attachment)> sent { get; } = new();

        public Task SendEmailAsync(string to, string subject, string body, string? htmlBody = null, EmailAttachment? attachment = null)
        {
            sent.Add((to, attachment));
            return Task.CompletedTask;
        }
    }
}
