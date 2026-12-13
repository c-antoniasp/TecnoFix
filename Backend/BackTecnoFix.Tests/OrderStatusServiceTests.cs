using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using TecnoFix.Data;
using TecnoFix.DTO;
using TecnoFix.Exceptions;
using TecnoFix.Models;
using TecnoFix.Repositories;
using TecnoFix.Services;

namespace BackTecnoFix.Tests;

// ORD-004: el técnico avanza el estado de una orden y, al quedar lista para retiro,
// se avisa al cliente con la bitácora en PDF.
public class OrderStatusServiceTests : IAsyncLifetime
{
    private SqliteConnection connection = null!;
    private AppDbContext context = null!;
    private CapturingEmailService email = null!;
    private OrderStatusService service = null!;
    private User client = null!;
    private User technician = null!;
    private EquipmentType notebook = null!;

    public async Task InitializeAsync()
    {
        connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await context.Database.EnsureCreatedAsync();

        client = newUser(UserRole.CLIENT, "Juan Pérez", "juan@example.test");
        technician = newUser(UserRole.TECHNICIAN, "Ana Rojas", "ana@example.test");
        notebook = new EquipmentType { id = Guid.NewGuid(), name = "Notebook", enabled = true };
        context.users.AddRange(client, technician);
        context.equipmentTypes.Add(notebook);
        await context.SaveChangesAsync();

        email = new CapturingEmailService();
        var notifier = new OrderNotificationService(
            new OrderLogPdfGenerator(), email, NullLogger<OrderNotificationService>.Instance);
        service = new OrderStatusService(new RepairOrderRepository(context), notifier);
    }

    public async Task DisposeAsync()
    {
        await context.DisposeAsync();
        await connection.DisposeAsync();
    }

    [Fact]
    public async Task marksOrderReadyForPickupLogsTheChangeAndEmailsTheLogPdf()
    {
        var order = await createOrderWithStatus(OrderStatus.IN_REPAIR);

        var response = await service.updateStatus(
            order.id,
            new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "  Equipo probado y limpio.  " },
            technician.id);

        Assert.Equal("Estado de la orden actualizado exitosamente.", response.message);
        Assert.Equal(nameof(OrderStatus.READY_FOR_PICKUP), response.status);
        Assert.True(response.clientNotified);
        Assert.Equal("EMAIL", response.notificationChannel);
        Assert.Equal($"bitacora-orden-{order.id}.pdf", response.pdfFileName);

        var updated = await context.repairOrders.Include(o => o.logs).SingleAsync(o => o.id == order.id);
        Assert.Equal(OrderStatus.READY_FOR_PICKUP, updated.status);
        var log = Assert.Single(updated.logs);
        Assert.Equal(technician.id, log.responsibleUserId);
        Assert.Equal(OrderStatus.READY_FOR_PICKUP, log.loggedStatus);
        Assert.Equal("Equipo probado y limpio.", log.comment);

        var sent = Assert.Single(email.sent);
        Assert.Equal("juan@example.test", sent.to);
        Assert.Contains($"#{order.id}", sent.subject);
        Assert.NotNull(sent.attachment);
        Assert.Equal($"bitacora-orden-{order.id}.pdf", sent.attachment!.fileName);
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(sent.attachment.content, 0, 4));
    }

    [Fact]
    public async Task keepsTheStatusChangeWhenTheEmailCannotBeSent()
    {
        var order = await createOrderWithStatus(OrderStatus.IN_REPAIR);
        email.failure = new InvalidOperationException("No se pudo enviar el correo electrónico.");

        var response = await service.updateStatus(
            order.id,
            new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "Listo" },
            technician.id);

        Assert.False(response.clientNotified);
        Assert.Equal(OrderStatus.READY_FOR_PICKUP, (await context.repairOrders.SingleAsync(o => o.id == order.id)).status);
    }

    [Fact]
    public async Task keepsTheStatusChangeWhenThePdfCannotBeGenerated()
    {
        var order = await createOrderWithStatus(OrderStatus.IN_REPAIR);
        var notifier = new OrderNotificationService(
            new FailingPdfGenerator(), email, NullLogger<OrderNotificationService>.Instance);
        var failingService = new OrderStatusService(new RepairOrderRepository(context), notifier);

        var response = await failingService.updateStatus(
            order.id,
            new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "Listo" },
            technician.id);

        Assert.False(response.clientNotified);
        Assert.Empty(email.sent);
        Assert.Equal(OrderStatus.READY_FOR_PICKUP, (await context.repairOrders.SingleAsync(o => o.id == order.id)).status);
    }

    private sealed class FailingPdfGenerator : IOrderLogPdfGenerator
    {
        public byte[] generate(RepairOrder order, User client, IReadOnlyList<OrderLog> logs, IReadOnlyDictionary<Guid, string> responsibleNames)
            => throw new DllNotFoundException("libQuestPdfSkia");
    }

    // Entregar (ORD-006), diagnosticar (ORD-002) y decidir el presupuesto tienen su propio flujo.
    [Theory]
    [InlineData(OrderStatus.READY_FOR_PICKUP, "DELIVERED")]
    [InlineData(OrderStatus.REJECTED, "DELIVERED")]
    [InlineData(OrderStatus.RECEIVED, "IN_DIAGNOSIS")]
    [InlineData(OrderStatus.IN_DIAGNOSIS, "QUOTED")]
    [InlineData(OrderStatus.QUOTED, "IN_REPAIR")]
    [InlineData(OrderStatus.IN_REPAIR, "DELIVERED")]
    public async Task rejectsTransitionsOwnedByOtherFlows(OrderStatus current, string target)
    {
        var order = await createOrderWithStatus(current);

        var exception = await Assert.ThrowsAsync<BusinessException>(() => service.updateStatus(
            order.id, new UpdateOrderStatusRequestDTO { status = target, comment = "Avance" }, technician.id));

        Assert.Equal("La transición de estado no es válida", exception.Message);
        Assert.Equal(current, (await context.repairOrders.SingleAsync(o => o.id == order.id)).status);
        Assert.Empty(email.sent);
    }

    [Fact]
    public async Task rejectsChangesOnDeliveredOrders()
    {
        var order = await createOrderWithStatus(OrderStatus.DELIVERED);

        var exception = await Assert.ThrowsAsync<BusinessException>(() => service.updateStatus(
            order.id, new UpdateOrderStatusRequestDTO { status = "READY_FOR_PICKUP", comment = "Avance" }, technician.id));

        Assert.Equal("La orden ya fue entregada y no puede modificarse", exception.Message);
    }

    [Theory]
    [InlineData(null, "Avance", "El estado ingresado no es válido")]
    [InlineData("LISTA", "Avance", "El estado ingresado no es válido")]
    [InlineData("READY_FOR_PICKUP", "   ", "Debe ingresar un comentario del avance")]
    public async Task validatesTheRequest(string? status, string comment, string message)
    {
        var order = await createOrderWithStatus(OrderStatus.IN_REPAIR);

        var exception = await Assert.ThrowsAsync<BusinessException>(() => service.updateStatus(
            order.id, new UpdateOrderStatusRequestDTO { status = status, comment = comment }, technician.id));

        Assert.Equal(message, exception.Message);
    }

    [Fact]
    public async Task reportsMissingOrdersWith404()
    {
        var exception = await Assert.ThrowsAsync<BusinessException>(() => service.getOrderLogs(9999));

        Assert.Equal("La orden de reparación no existe", exception.Message);
        Assert.Equal(404, exception.statusCode);
    }

    [Fact]
    public async Task listsOrdersWithClientNameAndOnlyTheirOwnTransitions()
    {
        var inRepair = await createOrderWithStatus(OrderStatus.IN_REPAIR);
        var ready = await createOrderWithStatus(OrderStatus.READY_FOR_PICKUP);

        var orders = await service.getOrders();

        var repairItem = orders.Single(o => o.orderId == inRepair.id);
        Assert.Equal(inRepair.id, repairItem.orderNumber);
        Assert.Equal("Juan Pérez", repairItem.clientName);
        Assert.Equal("Notebook", repairItem.equipmentType);
        Assert.Equal(new[] { "READY_FOR_PICKUP" }, repairItem.allowedNextStatuses);
        Assert.Empty(orders.Single(o => o.orderId == ready.id).allowedNextStatuses);
    }

    [Fact]
    public async Task returnsTheLogNewestFirstWithResponsibleNames()
    {
        var order = await createOrderWithStatus(OrderStatus.IN_REPAIR);
        context.orderLogs.AddRange(
            newLog(order, OrderStatus.RECEIVED, new DateTime(2026, 11, 1, 12, 0, 0, DateTimeKind.Utc)),
            newLog(order, OrderStatus.IN_REPAIR, new DateTime(2026, 11, 3, 12, 0, 0, DateTimeKind.Utc)));
        await context.SaveChangesAsync();

        var logs = await service.getOrderLogs(order.id);

        Assert.Equal(new[] { "IN_REPAIR", "RECEIVED" }, logs.Select(l => l.status));
        Assert.All(logs, l => Assert.Equal("Ana Rojas", l.responsibleName));
    }

    private OrderLog newLog(RepairOrder order, OrderStatus status, DateTime loggedAt) => new()
    {
        id = Guid.NewGuid(),
        orderId = order.id,
        responsibleUserId = technician.id,
        loggedStatus = status,
        comment = "Avance",
        loggedAt = loggedAt
    };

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
        internal List<(string to, string subject, EmailAttachment? attachment)> sent { get; } = new();
        internal Exception? failure { get; set; }

        public Task SendEmailAsync(string to, string subject, string body, string? htmlBody = null, EmailAttachment? attachment = null)
        {
            if (failure is not null)
                return Task.FromException(failure);

            sent.Add((to, subject, attachment));
            return Task.CompletedTask;
        }
    }
}
