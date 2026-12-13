using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using TecnoFix.Data;
using TecnoFix.DTO;
using TecnoFix.Exceptions;
using TecnoFix.Models;
using TecnoFix.Repositories;
using TecnoFix.Services;

namespace BackTecnoFix.Tests;

// ADM-002: estadísticas de órdenes por rango de fechas de recepción.
public class StatisticsServiceTests : IAsyncLifetime
{
    private SqliteConnection connection = null!;
    private AppDbContext context = null!;
    private StatisticsService service = null!;
    private User client = null!;
    private User ana = null!;
    private User bruno = null!;
    private EquipmentType notebook = null!;

    public async Task InitializeAsync()
    {
        connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await context.Database.EnsureCreatedAsync();

        client = newUser(UserRole.CLIENT, "Juan Pérez");
        ana = newUser(UserRole.TECHNICIAN, "Ana Rojas");
        bruno = newUser(UserRole.TECHNICIAN, "Bruno Díaz");
        notebook = new EquipmentType { id = Guid.NewGuid(), name = "Notebook", enabled = true };
        context.users.AddRange(client, ana, bruno);
        context.equipmentTypes.Add(notebook);
        await context.SaveChangesAsync();

        service = new StatisticsService(new StatisticsRepository(context));
    }

    public async Task DisposeAsync()
    {
        await context.DisposeAsync();
        await connection.DisposeAsync();
    }

    [Fact]
    public async Task summarizesOrdersReceivedInsideTheRange()
    {
        // Entregada con presupuesto aprobado: 4 días de atención, se factura.
        addOrder(OrderStatus.DELIVERED, ana, "2026-11-02T15:00:00Z", approved: true, labor: 10000, parts: 5000,
            deliveredAt: "2026-11-06T15:00:00Z");
        // Entregada tras rechazar el presupuesto: 2 días, no se factura.
        addOrder(OrderStatus.DELIVERED, ana, "2026-11-10T15:00:00Z", approved: false, labor: 20000, parts: 0,
            deliveredAt: "2026-11-12T15:00:00Z");
        addOrder(OrderStatus.IN_REPAIR, bruno, "2026-11-15T15:00:00Z", approved: true, labor: 7000, parts: 3000);
        addOrder(OrderStatus.REJECTED, bruno, "2026-11-20T15:00:00Z", approved: false, labor: 1000, parts: 0);
        addOrder(OrderStatus.RECEIVED, null, "2026-11-30T15:00:00Z");
        // Fuera del rango: no debe contarse.
        addOrder(OrderStatus.DELIVERED, ana, "2026-12-05T15:00:00Z", approved: true, labor: 99000, parts: 0,
            deliveredAt: "2026-12-06T15:00:00Z");
        await context.SaveChangesAsync();

        var result = await service.getOrderStatistics("2026-11-01", "2026-11-30");

        Assert.Equal(new DateOnly(2026, 11, 1), result.startDate);
        Assert.Equal(new DateOnly(2026, 11, 30), result.endDate);
        Assert.Equal(5, result.totalOrders);
        Assert.Equal(
            new[] { "RECEIVED", "IN_DIAGNOSIS", "QUOTED", "IN_REPAIR", "READY_FOR_PICKUP", "DELIVERED", "REJECTED" },
            result.ordersByStatus.Select(s => s.status));
        Assert.Equal(new[] { 1, 0, 0, 1, 0, 2, 1 }, result.ordersByStatus.Select(s => s.count));
        Assert.Equal("En diagnóstico", result.ordersByStatus[1].label);

        Assert.Collection(result.ordersByTechnician,
            t => { Assert.Equal("Ana Rojas", t.technicianName); Assert.Equal(2, t.count); },
            t => { Assert.Equal("Bruno Díaz", t.technicianName); Assert.Equal(2, t.count); },
            t => { Assert.Equal("Sin técnico asignado", t.technicianName); Assert.Null(t.technicianId); Assert.Equal(1, t.count); });

        Assert.Equal(2, result.approvedBudgets);
        Assert.Equal(2, result.rejectedBudgets);
        Assert.Equal(2, result.deliveredOrders);
        Assert.Equal(3.0, result.averageAttentionDays);
        Assert.Equal(15000m, result.totalBilled);
    }

    [Fact]
    public async Task averageIsEmptyWhenNoOrderWasDelivered()
    {
        addOrder(OrderStatus.IN_DIAGNOSIS, ana, "2026-11-10T15:00:00Z");
        await context.SaveChangesAsync();

        var result = await service.getOrderStatistics("2026-11-10", "2026-11-10");

        Assert.Equal(0, result.deliveredOrders);
        Assert.Null(result.averageAttentionDays);
        Assert.Equal(0m, result.totalBilled);
    }

    [Fact]
    public async Task rangeUsesChileanCalendarDays()
    {
        // 23:00 del 30-nov en Chile (UTC-3 en verano) ya es 1-dic en UTC.
        addOrder(OrderStatus.RECEIVED, ana, "2026-12-01T02:00:00Z");
        await context.SaveChangesAsync();

        var november = await service.getOrderStatistics("2026-11-30", "2026-11-30");
        Assert.Equal(1, november.totalOrders);

        var error = await Assert.ThrowsAsync<BusinessException>(() => service.getOrderStatistics("2026-12-01", "2026-12-01"));
        Assert.Equal("No existen órdenes registradas en el rango de fechas seleccionado", error.Message);
        Assert.Equal(404, error.statusCode);
    }

    [Theory]
    [InlineData(null, "2026-11-30", "Debe completar el campo Fecha de inicio")]
    [InlineData("  ", "2026-11-30", "Debe completar el campo Fecha de inicio")]
    [InlineData("2026-11-01", null, "Debe completar el campo Fecha de término")]
    [InlineData("2026-12-01", "2026-11-30", "La fecha de inicio no puede ser posterior a la fecha de término")]
    [InlineData("01-11-2026", "2026-11-30", "El campo Fecha de inicio no tiene una fecha válida")]
    public async Task rejectsInvalidRanges(string? start, string? end, string message)
    {
        var error = await Assert.ThrowsAsync<BusinessException>(() => service.getOrderStatistics(start, end));
        Assert.Equal(message, error.Message);
        Assert.Equal(400, error.statusCode);
    }

    private void addOrder(OrderStatus status, User? technician, string receivedAt,
        bool? approved = null, decimal labor = 0, decimal parts = 0, string? deliveredAt = null)
    {
        context.repairOrders.Add(new RepairOrder
        {
            clientId = client.id,
            technicianId = technician?.id,
            equipmentTypeId = notebook.id,
            status = status,
            brandModel = "Lenovo ThinkPad",
            faultDescription = "No enciende",
            laborCost = labor,
            partsCost = parts,
            budgetApproved = approved,
            receivedAt = DateTime.Parse(receivedAt).ToUniversalTime(),
            deliveredAt = deliveredAt is null ? null : DateTime.Parse(deliveredAt).ToUniversalTime()
        });
    }

    private static User newUser(UserRole role, string name) => new()
    {
        id = Guid.NewGuid(), name = name, email = $"{Guid.NewGuid():N}@example.test", role = role, password = "hash"
    };
}

public class StatisticsApiTests : IAsyncLifetime
{
    private const string endpoint = "/api/statistics/orders";
    private const string range = "?startDate=2026-11-01&endDate=2026-11-30";
    private const string password = "Estadistica123";
    private readonly SqliteConnection connection = new("Data Source=:memory:");
    private StatisticsFactory factory = null!;
    private User admin = null!;
    private User technician = null!;
    private User client = null!;

    public async Task InitializeAsync()
    {
        await connection.OpenAsync();
        factory = new StatisticsFactory(connection);
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await context.Database.EnsureCreatedAsync();

        var hash = BCrypt.Net.BCrypt.HashPassword(password, 4);
        admin = newUser("admin", UserRole.ADMIN, hash);
        technician = newUser("tecnico", UserRole.TECHNICIAN, hash);
        client = newUser("cliente", UserRole.CLIENT, hash);
        var equipmentType = new EquipmentType { id = Guid.NewGuid(), name = "Notebook", enabled = true };
        context.users.AddRange(admin, technician, client);
        context.equipmentTypes.Add(equipmentType);
        context.repairOrders.Add(new RepairOrder
        {
            clientId = client.id,
            technicianId = technician.id,
            equipmentTypeId = equipmentType.id,
            status = OrderStatus.RECEIVED,
            brandModel = "Lenovo ThinkPad",
            faultDescription = "No enciende",
            receivedAt = new DateTime(2026, 11, 15, 15, 0, 0, DateTimeKind.Utc)
        });
        await context.SaveChangesAsync();
    }

    public async Task DisposeAsync()
    {
        await factory.DisposeAsync();
        await connection.DisposeAsync();
    }

    [Fact]
    public async Task adminGetsStatisticsAsJson()
    {
        using var http = await loggedClient(admin);

        var result = await http.GetFromJsonAsync<OrderStatisticsDTO>(endpoint + range);

        Assert.NotNull(result);
        Assert.Equal(1, result.totalOrders);
        Assert.Equal("tecnico", Assert.Single(result.ordersByTechnician).technicianName);
    }

    [Fact]
    public async Task adminCanExportStatisticsToPdf()
    {
        using var http = await loggedClient(admin);

        using var response = await http.GetAsync(endpoint + "/pdf" + range);

        response.EnsureSuccessStatusCode();
        Assert.Equal("application/pdf", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal("estadisticas_2026-11-01_2026-11-30.pdf", response.Content.Headers.ContentDisposition?.FileNameStar);
        var bytes = await response.Content.ReadAsByteArrayAsync();
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(bytes, 0, 4));
    }

    [Theory]
    [InlineData("")]
    [InlineData("/pdf")]
    public async Task validationErrorsReturnTheErsMessage(string suffix)
    {
        using var http = await loggedClient(admin);

        using var missing = await http.GetAsync(endpoint + suffix + "?endDate=2026-11-30");
        await assertMessage(missing, HttpStatusCode.BadRequest, "Debe completar el campo Fecha de inicio");

        using var empty = await http.GetAsync(endpoint + suffix + "?startDate=2027-01-01&endDate=2027-01-31");
        await assertMessage(empty, HttpStatusCode.NotFound, "No existen órdenes registradas en el rango de fechas seleccionado");
    }

    [Theory]
    [InlineData(null, HttpStatusCode.Unauthorized)]
    [InlineData(UserRole.TECHNICIAN, HttpStatusCode.Forbidden)]
    [InlineData(UserRole.CLIENT, HttpStatusCode.Forbidden)]
    public async Task onlyAdministratorsCanQueryStatistics(UserRole? role, HttpStatusCode status)
    {
        using var http = role switch
        {
            UserRole.TECHNICIAN => await loggedClient(technician),
            UserRole.CLIENT => await loggedClient(client),
            _ => createClient()
        };

        using var json = await http.GetAsync(endpoint + range);
        using var pdf = await http.GetAsync(endpoint + "/pdf" + range);

        Assert.Equal(status, json.StatusCode);
        Assert.Equal(status, pdf.StatusCode);
    }

    private HttpClient createClient() => factory.CreateClient(new WebApplicationFactoryClientOptions
    {
        BaseAddress = new Uri("https://localhost")
    });

    private async Task<HttpClient> loggedClient(User user)
    {
        var http = createClient();
        using var response = await http.PostAsJsonAsync("/api/auth/login", new { user.email, password });
        response.EnsureSuccessStatusCode();
        return http;
    }

    private static async Task assertMessage(HttpResponseMessage response, HttpStatusCode status, string message)
    {
        Assert.Equal(status, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(message, body.GetProperty("message").GetString());
    }

    private static User newUser(string name, UserRole role, string hash) => new()
    {
        id = Guid.NewGuid(), name = name, email = $"{name}@example.test", role = role, password = hash
    };

    private sealed class StatisticsFactory(SqliteConnection connection) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["Jwt:Key"] = "statistics-test-key-only-1234567890",
                    ["Jwt:Issuer"] = "TecnoFix",
                    ["Jwt:Audience"] = "TecnoFixUsers",
                    ["Jwt:ExpirationMinutes"] = "60"
                }));
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IDbContextOptionsConfiguration<AppDbContext>>();
                services.AddDbContext<AppDbContext>(options => options.UseSqlite(connection));
            });
        }
    }
}
