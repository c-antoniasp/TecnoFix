using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using TecnoFix.Data;
using TecnoFix.DTO;
using TecnoFix.Exceptions;
using TecnoFix.Models;
using TecnoFix.Repositories;
using TecnoFix.Services;

namespace BackTecnoFix.Tests;

// Regresión del ciclo de vida completo de una orden, con los servicios reales sobre una
// misma base: ORD-001 → ORD-002 → ORD-003 → ORD-004 → ORD-006, y ADM-002 al final.
// Cada requerimiento tiene sus propios tests; aquí se comprueba que siguen funcionando juntos
// y que cada transición deja su registro en la bitácora con el responsable correcto.
public class OrderLifecycleRegressionTests : IAsyncLifetime
{
    private SqliteConnection connection = null!;
    private AppDbContext context = null!;
    private RepairOrderService repairOrders = null!;
    private TechnicianService technicianService = null!;
    private OrderStatusService orderStatus = null!;
    private StatisticsService statistics = null!;
    private CapturingNotifier notifier = null!;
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

        client = newUser(UserRole.CLIENT, "Juan Pérez", "juan@example.test");
        technician = newUser(UserRole.TECHNICIAN, "Ana Rojas", "ana@example.test");
        admin = newUser(UserRole.ADMIN, "Antonio Barraza", "admin@example.test");
        notebook = new EquipmentType { id = Guid.NewGuid(), name = "Notebook", enabled = true };
        context.users.AddRange(client, technician, admin);
        context.equipmentTypes.Add(notebook);
        await context.SaveChangesAsync();

        var repairOrderRepository = new RepairOrderRepository(context);
        notifier = new CapturingNotifier();
        repairOrders = new RepairOrderService(repairOrderRepository, new EquipmentTypeRepository(context));
        technicianService = new TechnicianService(
            new UserRepository(context), new TechnicianRepository(context), new NoEmailService(), repairOrderRepository);
        orderStatus = new OrderStatusService(repairOrderRepository, notifier);
        statistics = new StatisticsService(new StatisticsRepository(context));
    }

    public async Task DisposeAsync()
    {
        await context.DisposeAsync();
        await connection.DisposeAsync();
    }

    [Fact]
    public async Task approvedOrderGoesThroughEveryStateAndLogsEachTransition()
    {
        int orderId = await registerOrderAsAdmin();
        Assert.Equal(OrderStatus.RECEIVED, await statusOf(orderId));

        await technicianService.startDiagnosis(orderId, technician.id);
        Assert.Equal(OrderStatus.IN_DIAGNOSIS, await statusOf(orderId));

        decimal total = await technicianService.registerDiagnosis(orderId, new RegisterDiagnosisRequestDTO
        {
            technicalDiagnosis = "Placa madre dañada",
            laborCost = 15000,
            partsCost = 25000
        }, technician.id);
        Assert.Equal(40000, total);
        Assert.Equal(OrderStatus.QUOTED, await statusOf(orderId));

        await repairOrders.decideBudget(orderId, client.id, new BudgetDecisionRequestDTO(true));
        Assert.Equal(OrderStatus.IN_REPAIR, await statusOf(orderId));

        var ready = await orderStatus.updateStatus(orderId,
            new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "Equipo reparado y probado" }, technician.id);
        Assert.True(ready.clientNotified);
        Assert.Equal(OrderStatus.READY_FOR_PICKUP, await statusOf(orderId));
        Assert.Equal(new[] { orderId }, notifier.notifiedOrders);

        await repairOrders.registerDelivery(orderId, new RegisterDeliveryRequestDTO { pickupName = "Juan Pérez" }, technician.id);
        Assert.Equal(OrderStatus.DELIVERED, await statusOf(orderId));

        // Una entrada en la bitácora por estado, cada una con quien hizo el cambio.
        await assertLog(orderId,
            (OrderStatus.RECEIVED, admin.id),
            (OrderStatus.IN_DIAGNOSIS, technician.id),
            (OrderStatus.QUOTED, technician.id),
            (OrderStatus.IN_REPAIR, client.id),
            (OrderStatus.READY_FOR_PICKUP, technician.id),
            (OrderStatus.DELIVERED, technician.id));

        // Una orden entregada ya no puede modificarse (ORD-004).
        var locked = await Assert.ThrowsAsync<BusinessException>(() => orderStatus.updateStatus(orderId,
            new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "Otro cambio" }, technician.id));
        Assert.Equal("La orden ya fue entregada y no puede modificarse", locked.Message);

        // ADM-002 la cuenta como aprobada, entregada y facturada.
        var result = await statisticsForToday();
        Assert.Equal(1, result.totalOrders);
        Assert.Equal(1, result.approvedBudgets);
        Assert.Equal(0, result.rejectedBudgets);
        Assert.Equal(1, result.deliveredOrders);
        Assert.NotNull(result.averageAttentionDays);
        Assert.Equal(40000, result.totalBilled);
        Assert.Equal(1, result.ordersByStatus.Single(s => s.status == "DELIVERED").count);
        Assert.Equal("Ana Rojas", Assert.Single(result.ordersByTechnician).technicianName);
    }

    [Fact]
    public async Task rejectedBudgetSkipsTheRepairAndIsDeliveredWithoutBilling()
    {
        int orderId = await registerOrderAsAdmin();
        await technicianService.startDiagnosis(orderId, technician.id);
        await technicianService.registerDiagnosis(orderId, new RegisterDiagnosisRequestDTO
        {
            technicalDiagnosis = "Pantalla rota",
            laborCost = 10000,
            partsCost = 90000
        }, technician.id);

        await repairOrders.decideBudget(orderId, client.id, new BudgetDecisionRequestDTO(false));
        Assert.Equal(OrderStatus.REJECTED, await statusOf(orderId));

        // La decisión no se puede cambiar (ORD-003).
        var again = await Assert.ThrowsAsync<BusinessException>(() =>
            repairOrders.decideBudget(orderId, client.id, new BudgetDecisionRequestDTO(true)));
        Assert.StartsWith("El presupuesto no está disponible para su aprobación", again.Message);
        Assert.Equal(OrderStatus.REJECTED, await statusOf(orderId));

        // El técnico no puede llevar una orden rechazada a reparación ni a retiro (ORD-004).
        var invalid = await Assert.ThrowsAsync<BusinessException>(() => orderStatus.updateStatus(orderId,
            new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "Avance" }, technician.id));
        Assert.Equal("La transición de estado no es válida", invalid.Message);

        // Se entrega sin reparar (ORD-006).
        await repairOrders.registerDelivery(orderId, new RegisterDeliveryRequestDTO { pickupName = "Juan Pérez" }, admin.id);
        Assert.Equal(OrderStatus.DELIVERED, await statusOf(orderId));
        Assert.Empty(notifier.notifiedOrders);

        await assertLog(orderId,
            (OrderStatus.RECEIVED, admin.id),
            (OrderStatus.IN_DIAGNOSIS, technician.id),
            (OrderStatus.QUOTED, technician.id),
            (OrderStatus.REJECTED, client.id),
            (OrderStatus.DELIVERED, admin.id));

        var result = await statisticsForToday();
        Assert.Equal(0, result.approvedBudgets);
        Assert.Equal(1, result.rejectedBudgets);
        Assert.Equal(1, result.deliveredOrders);
        Assert.Equal(0, result.totalBilled);
    }

    // Ningún paso se puede adelantar: cada operación fuera de orden falla y no cambia la orden.
    [Fact]
    public async Task stepsCannotBeTakenOutOfOrder()
    {
        int orderId = await registerOrderAsAdmin();

        var earlyDecision = await Assert.ThrowsAsync<BusinessException>(() =>
            repairOrders.decideBudget(orderId, client.id, new BudgetDecisionRequestDTO(true)));
        Assert.StartsWith("El presupuesto no está disponible para su aprobación", earlyDecision.Message);

        var earlyDelivery = await Assert.ThrowsAsync<BusinessException>(() =>
            repairOrders.registerDelivery(orderId, new RegisterDeliveryRequestDTO { pickupName = "Juan Pérez" }, technician.id));
        Assert.Equal("El equipo aún no está listo para retiro", earlyDelivery.Message);

        var skipToReady = await Assert.ThrowsAsync<BusinessException>(() => orderStatus.updateStatus(orderId,
            new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "Avance" }, technician.id));
        Assert.Equal("La transición de estado no es válida", skipToReady.Message);

        Assert.Equal(OrderStatus.RECEIVED, await statusOf(orderId));
        await assertLog(orderId, (OrderStatus.RECEIVED, admin.id));
        Assert.Empty(notifier.notifiedOrders);
    }

    // Solo el cliente dueño de la orden puede decidir su presupuesto (ORD-003).
    [Fact]
    public async Task anotherClientCannotDecideTheBudget()
    {
        int orderId = await registerOrderAsAdmin();
        await technicianService.startDiagnosis(orderId, technician.id);
        await technicianService.registerDiagnosis(orderId, new RegisterDiagnosisRequestDTO
        {
            technicalDiagnosis = "Batería agotada",
            laborCost = 5000,
            partsCost = 20000
        }, technician.id);
        var otherClient = newUser(UserRole.CLIENT, "María Soto", "maria@example.test");
        context.users.Add(otherClient);
        await context.SaveChangesAsync();

        var exception = await Assert.ThrowsAsync<BusinessException>(() =>
            repairOrders.decideBudget(orderId, otherClient.id, new BudgetDecisionRequestDTO(true)));

        Assert.Equal(403, exception.statusCode);
        Assert.Equal(OrderStatus.QUOTED, await statusOf(orderId));
    }

    private async Task<int> registerOrderAsAdmin()
    {
        var response = await repairOrders.registerOrder(new RegisterRepairOrderRequestDTO
        {
            clientId = client.id,
            equipmentTypeId = notebook.id,
            brandModel = "Lenovo ThinkPad T14",
            faultDescription = "No enciende"
        }, admin.id, isTechnician: false);
        return response.orderNumber;
    }

    private async Task<OrderStatus> statusOf(int orderId)
    {
        context.ChangeTracker.Clear();
        return (await context.repairOrders.AsNoTracking().SingleAsync(o => o.id == orderId)).status;
    }

    private async Task assertLog(int orderId, params (OrderStatus status, Guid responsible)[] expected)
    {
        var logs = await context.orderLogs.AsNoTracking().Where(l => l.orderId == orderId).ToListAsync();

        Assert.Equal(expected.Length, logs.Count);
        foreach (var (status, responsible) in expected)
        {
            var log = Assert.Single(logs, l => l.loggedStatus == status);
            Assert.Equal(responsible, log.responsibleUserId);
        }
    }

    private Task<OrderStatisticsDTO> statisticsForToday()
    {
        string today = DateOnly.FromDateTime(ChileTime.now()).ToString("yyyy-MM-dd");
        return statistics.getOrderStatistics(today, today);
    }

    private static User newUser(UserRole role, string name, string email) => new()
    {
        id = Guid.NewGuid(),
        role = role,
        name = name,
        email = email,
        password = "hash"
    };

    private sealed class CapturingNotifier : IOrderNotificationService
    {
        internal List<int> notifiedOrders { get; } = new();

        public Task<NotificationResult> sendReadyForPickup(
            RepairOrder order, User client, IReadOnlyList<OrderLog> logs, IReadOnlyDictionary<Guid, string> responsibleNames)
        {
            notifiedOrders.Add(order.id);
            return Task.FromResult(new NotificationResult { clientNotified = true, channel = "EMAIL" });
        }
    }

    private sealed class NoEmailService : IEmailService
    {
        public Task SendEmailAsync(string to, string subject, string body, string? htmlBody = null, EmailAttachment? attachment = null)
            => Task.CompletedTask;
    }
}
