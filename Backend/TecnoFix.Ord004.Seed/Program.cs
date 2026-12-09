using Microsoft.Extensions.Configuration;
using Npgsql;

// Herramienta de desarrollo para ORD-004.
// Crea ordenes de prueba en cada estado de la maquina de estados.
//
//   dotnet run                 -> recrea las ordenes de prueba
//   dotnet run -- --reset      -> igual que dotnet run
//   dotnet run -- --list       -> lista las ordenes de prueba
//   dotnet run -- --delete     -> elimina las ordenes de prueba

var config = new ConfigurationBuilder()
    .AddUserSecrets<Program>(optional: true)
    .AddEnvironmentVariables()
    .Build();

string? connectionString = config.GetConnectionString("DefaultConnection");

if (string.IsNullOrWhiteSpace(connectionString))
{
    Console.Error.WriteLine(
        "No se encontro ConnectionStrings:DefaultConnection. " +
        "Configurala con 'dotnet user-secrets set' en Backend/BackTecnoFix " +
        "o con la variable ConnectionStrings__DefaultConnection.");
    return 1;
}

var flags = args.Select(arg => arg.ToLowerInvariant()).ToHashSet();

await using var connection = new NpgsqlConnection(connectionString);
await connection.OpenAsync();

if (flags.Contains("--list"))
{
    await listOrders(connection);
    return 0;
}

if (flags.Contains("--delete"))
{
    int deleted = await deleteOrders(connection);
    Console.WriteLine($"Ordenes de prueba eliminadas: {deleted}");
    return 0;
}

int clientId = await getClientId(connection);
int technicianUserId = await getTechnicianUserId(connection);

int recreated = await deleteOrders(connection);
Console.WriteLine($"Ordenes de prueba previas eliminadas: {recreated}");

int created = await createFixtureOrders(connection, clientId, technicianUserId);
Console.WriteLine($"Ordenes de prueba creadas: {created}");

await listOrders(connection);
return 0;

// ---------------------------------------------------------------- ordenes

static async Task<int> createFixtureOrders(
    NpgsqlConnection connection,
    int clientId,
    int technicianUserId)
{
    // Numeros fijos 3001..3007 para que las pruebas de Postman sean estables.
    var fixtures = new (int number, string status, string equipment, string brand,
        string failure, string accessories)[]
    {
        (3001, "RECEIVED", "Notebook", "Lenovo ThinkPad T14", "No enciende", "Cargador"),
        (3002, "IN_DIAGNOSIS", "PC de escritorio", "Armada", "Pantalla azul", "Cable de poder"),
        (3003, "QUOTED", "Notebook", "HP Pavilion", "Se sobrecalienta", "Cargador"),
        (3004, "IN_REPAIR", "Impresora", "Epson L3250", "No imprime", "Cable USB"),
        (3005, "READY_FOR_PICKUP", "Notebook", "Dell Inspiron", "Teclado no responde", "Cargador"),
        (3006, "DELIVERED", "Monitor", "Samsung 24\"", "Sin imagen", "Cable HDMI"),
        (3007, "REJECTED", "PC de escritorio", "Acer Aspire", "No da video", "Cable de poder")
    };

    DateTime baseDate = DateTime.Now.AddDays(-3);

    foreach (var fixture in fixtures)
    {
        DateTime receivedAt = baseDate.AddMinutes(fixture.number - 3000);

        int orderId = await insertOrder(
            connection,
            clientId,
            fixture.number,
            fixture.status,
            fixture.equipment,
            fixture.brand,
            fixture.failure,
            fixture.accessories,
            receivedAt);

        if (hasDiagnosis(fixture.status))
            await insertDiagnosis(connection, orderId);

        await insertLogChain(connection, orderId, technicianUserId, fixture.status, receivedAt);
    }

    return fixtures.Length;
}

static async Task<int> insertOrder(
    NpgsqlConnection connection,
    int clientId,
    int orderNumber,
    string status,
    string equipment,
    string brand,
    string failure,
    string accessories,
    DateTime receivedAt)
{
    const string sql = """
        INSERT INTO "RepairOrder"
            (client_id, order_number, equipment_type, brand_model, serial_number,
             reported_failure, accessories, status, received_at)
        VALUES
            (@clientId, @orderNumber, @equipment, @brand, @serial,
             @failure, @accessories, @status::order_status, @receivedAt)
        RETURNING order_id;
        """;

    await using var command = new NpgsqlCommand(sql, connection);
    command.Parameters.AddWithValue("clientId", clientId);
    command.Parameters.AddWithValue("orderNumber", orderNumber);
    command.Parameters.AddWithValue("equipment", equipment);
    command.Parameters.AddWithValue("brand", brand);
    command.Parameters.AddWithValue("serial", $"SN-ORD004-{orderNumber}");
    command.Parameters.AddWithValue("failure", failure);
    command.Parameters.AddWithValue("accessories", accessories);
    command.Parameters.AddWithValue("status", status);
    command.Parameters.AddWithValue("receivedAt", receivedAt);

    return Convert.ToInt32(await command.ExecuteScalarAsync());
}

static async Task insertDiagnosis(NpgsqlConnection connection, int orderId)
{
    const string sql = """
        INSERT INTO "Diagnosis"
            (order_id, technical_diagnosis, labor_cost, parts_cost, total_cost)
        VALUES
            (@orderId, @technical, @labor, @parts, @total);
        """;

    await using var command = new NpgsqlCommand(sql, connection);
    command.Parameters.AddWithValue("orderId", orderId);
    command.Parameters.AddWithValue(
        "technical",
        "Se realizo limpieza interna, revision de componentes y prueba de funcionamiento.");
    command.Parameters.AddWithValue("labor", 25000m);
    command.Parameters.AddWithValue("parts", 15000m);
    command.Parameters.AddWithValue("total", 40000m);

    await command.ExecuteNonQueryAsync();
}

static async Task insertLogChain(
    NpgsqlConnection connection,
    int orderId,
    int userId,
    string finalStatus,
    DateTime receivedAt)
{
    string[] chain = stateChain(finalStatus);

    for (int index = 0; index < chain.Length; index++)
    {
        const string sql = """
            INSERT INTO "OrderLog"
                (order_id, user_id, status, comment, created_at)
            VALUES
                (@orderId, @userId, @status::order_status, @comment, @createdAt);
            """;

        await using var command = new NpgsqlCommand(sql, connection);
        command.Parameters.AddWithValue("orderId", orderId);
        command.Parameters.AddWithValue("userId", userId);
        command.Parameters.AddWithValue("status", chain[index]);
        command.Parameters.AddWithValue("comment", commentFor(chain[index]));
        command.Parameters.AddWithValue("createdAt", receivedAt.AddMinutes(index * 15));

        await command.ExecuteNonQueryAsync();
    }
}

// ---------------------------------------------------------------- apoyo

static bool hasDiagnosis(string status)
{
    return status is "QUOTED" or "IN_REPAIR" or "READY_FOR_PICKUP"
        or "DELIVERED" or "REJECTED";
}

static string[] stateChain(string finalStatus)
{
    return finalStatus switch
    {
        "RECEIVED" => new[] { "RECEIVED" },
        "IN_DIAGNOSIS" => new[] { "RECEIVED", "IN_DIAGNOSIS" },
        "QUOTED" => new[] { "RECEIVED", "IN_DIAGNOSIS", "QUOTED" },
        "IN_REPAIR" => new[] { "RECEIVED", "IN_DIAGNOSIS", "QUOTED", "IN_REPAIR" },
        "READY_FOR_PICKUP" => new[]
        {
            "RECEIVED", "IN_DIAGNOSIS", "QUOTED", "IN_REPAIR", "READY_FOR_PICKUP"
        },
        "DELIVERED" => new[]
        {
            "RECEIVED", "IN_DIAGNOSIS", "QUOTED", "IN_REPAIR",
            "READY_FOR_PICKUP", "DELIVERED"
        },
        "REJECTED" => new[] { "RECEIVED", "IN_DIAGNOSIS", "QUOTED", "REJECTED" },
        _ => Array.Empty<string>()
    };
}

static string commentFor(string status)
{
    return status switch
    {
        "RECEIVED" => "Orden registrada en recepcion",
        "IN_DIAGNOSIS" => "Orden abierta para diagnostico",
        "QUOTED" => "Diagnostico y presupuesto registrados",
        "IN_REPAIR" => "Presupuesto aprobado por el cliente, inicia reparacion",
        "READY_FOR_PICKUP" => "Reparacion finalizada, equipo disponible para retiro",
        "DELIVERED" => "Equipo entregado al cliente",
        "REJECTED" => "Presupuesto rechazado por el cliente",
        _ => status
    };
}

static async Task<int> deleteOrders(NpgsqlConnection connection)
{
    const string sql = """
        DELETE FROM "Diagnosis"
        WHERE order_id IN (SELECT order_id FROM "RepairOrder" WHERE order_number >= 3000);

        DELETE FROM "OrderLog"
        WHERE order_id IN (SELECT order_id FROM "RepairOrder" WHERE order_number >= 3000);

        DELETE FROM "RepairOrder" WHERE order_number >= 3000;
        """;

    await using var command = new NpgsqlCommand(sql, connection);
    return await command.ExecuteNonQueryAsync();
}

static async Task listOrders(NpgsqlConnection connection)
{
    const string sql = """
        SELECT order_number, status::text, equipment_type, brand_model, received_at
        FROM "RepairOrder"
        WHERE order_number >= 3000
        ORDER BY order_number;
        """;

    await using var command = new NpgsqlCommand(sql, connection);
    await using var reader = await command.ExecuteReaderAsync();

    Console.WriteLine();
    Console.WriteLine("order_number | estado | equipo | marca | recibida");
    Console.WriteLine(new string('-', 88));

    while (await reader.ReadAsync())
    {
        Console.WriteLine(
            $"{reader.GetInt32(0),12} | {reader.GetString(1),-16} | " +
            $"{reader.GetString(2)} | {reader.GetString(3)} | " +
            $"{reader.GetDateTime(4):dd-MM-yyyy HH:mm}");
    }
}

static async Task<int> getClientId(NpgsqlConnection connection)
{
    const string sql = """SELECT client_id FROM "Client" ORDER BY client_id LIMIT 1;""";

    await using var command = new NpgsqlCommand(sql, connection);
    var result = await command.ExecuteScalarAsync();

    return result is int clientId
        ? clientId
        : throw new InvalidOperationException(
            "No hay clientes en la tabla \"Client\". Crea uno antes de generar ordenes.");
}

static async Task<int> getTechnicianUserId(NpgsqlConnection connection)
{
    const string sql = """
        SELECT user_id FROM "User"
        WHERE role = 'TECHNICIAN'
        ORDER BY user_id
        LIMIT 1;
        """;

    await using var command = new NpgsqlCommand(sql, connection);
    var result = await command.ExecuteScalarAsync();

    return result is int userId
        ? userId
        : throw new InvalidOperationException(
            "No hay usuarios TECHNICIAN en la tabla \"User\".");
}
