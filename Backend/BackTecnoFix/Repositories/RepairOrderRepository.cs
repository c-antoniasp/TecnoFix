using System.Data;
using Microsoft.EntityFrameworkCore;
using TecnoFix.Data;
using TecnoFix.Models;

namespace TecnoFix.Repositories
{
    public class RepairOrderRepository : IRepairOrderRepository
    {
        private readonly AppDbContext _dbContext;

        public RepairOrderRepository(AppDbContext dbContext)
        {
            _dbContext = dbContext;
        }

        public async Task<RepairOrder?> findById(int orderId)
        {
            return await _dbContext.repairOrders
                .Include(o => o.diagnosis)
                .FirstOrDefaultAsync(o => o.id == orderId);
        }

        public async Task<List<RepairOrder>> findByStatuses(params OrderStatus[] statuses)
        {
            return await _dbContext.repairOrders
                .Where(o => statuses.Contains(o.status))
                .OrderBy(o => o.receivedAt)
                .ToListAsync();
        }

        // ORD-004: las ordenes mas recientes aparecen primero.
        public async Task<List<RepairOrder>> findAll()
        {
            return await _dbContext.repairOrders
                .OrderByDescending(o => o.receivedAt)
                .ThenByDescending(o => o.id)
                .ToListAsync();
        }

        // ORD-004: historial de estados desde el evento mas reciente.
        public async Task<List<OrderLog>> findLogsByOrderId(int orderId)
        {
            return await _dbContext.orderLogs
                .Where(log => log.orderId == orderId)
                .OrderByDescending(log => log.createdAt)
                .ThenByDescending(log => log.id)
                .ToListAsync();
        }

        // El cliente vive en "Client", pero su nombre y correo pertenecen a
        // "User"; ambas tablas se unen por user_id (no por client_id).
        public async Task<Dictionary<int, ClientContact>> findClientContacts(
            IReadOnlyCollection<int> clientIds)
        {
            var contacts = new Dictionary<int, ClientContact>();

            if (clientIds.Count == 0)
                return contacts;

            var connection = _dbContext.Database.GetDbConnection();
            bool openedHere = connection.State != ConnectionState.Open;

            if (openedHere)
                await connection.OpenAsync();

            try
            {
                using var command = connection.CreateCommand();
                command.CommandText = """
                    SELECT c.client_id, u.name, u.email
                    FROM "Client" AS c
                    INNER JOIN "User" AS u ON u.user_id = c.user_id
                    WHERE c.client_id = ANY(@clientIds);
                    """;

                var parameter = command.CreateParameter();
                parameter.ParameterName = "clientIds";
                parameter.Value = clientIds.Distinct().ToArray();
                command.Parameters.Add(parameter);

                await using var reader = await command.ExecuteReaderAsync();

                while (await reader.ReadAsync())
                {
                    int clientId = reader.GetInt32(0);

                    contacts[clientId] = new ClientContact
                    {
                        clientId = clientId,
                        name = reader.GetString(1),
                        email = reader.GetString(2)
                    };
                }
            }
            finally
            {
                if (openedHere)
                    await connection.CloseAsync();
            }

            return contacts;
        }

        public async Task<Dictionary<int, string>> findUserNames(
            IReadOnlyCollection<int> userIds)
        {
            var names = new Dictionary<int, string>();

            if (userIds.Count == 0)
                return names;

            var connection = _dbContext.Database.GetDbConnection();
            bool openedHere = connection.State != ConnectionState.Open;

            if (openedHere)
                await connection.OpenAsync();

            try
            {
                // Se consulta "User" directamente: el mapeo TPT de EF une
                // las tablas derivadas por client_id/technician_id, columnas
                // que no son la clave de esa tabla en esta base.
                using var command = connection.CreateCommand();
                command.CommandText = """
                    SELECT user_id, name
                    FROM "User"
                    WHERE user_id = ANY(@userIds);
                    """;

                var parameter = command.CreateParameter();
                parameter.ParameterName = "userIds";
                parameter.Value = userIds.Distinct().ToArray();
                command.Parameters.Add(parameter);

                await using var reader = await command.ExecuteReaderAsync();

                while (await reader.ReadAsync())
                {
                    names[reader.GetInt32(0)] = reader.GetString(1);
                }
            }
            finally
            {
                if (openedHere)
                    await connection.CloseAsync();
            }

            return names;
        }

        public void addDiagnosis(Diagnosis diagnosis)
        {
            _dbContext.diagnoses.Add(diagnosis);
        }

        public void addOrderLog(OrderLog orderLog)
        {
            _dbContext.orderLogs.Add(orderLog);
        }

        public async Task saveChanges()
        {
            await _dbContext.SaveChangesAsync();
        }
    }
}
