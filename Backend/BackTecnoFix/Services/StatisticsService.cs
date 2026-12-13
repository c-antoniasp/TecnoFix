using System.Globalization;
using TecnoFix.DTO;
using TecnoFix.Exceptions;
using TecnoFix.Models;
using TecnoFix.Repositories;

namespace TecnoFix.Services
{
    // ADM-002: estadísticas de órdenes según su fecha de recepción.
    public class StatisticsService : IStatisticsService
    {
        private const string noOrdersMessage = "No existen órdenes registradas en el rango de fechas seleccionado";
        private const string withoutTechnician = "Sin técnico asignado";

        // Orden del ciclo de vida, para que la tabla por estado se lea en secuencia.
        private static readonly (OrderStatus status, string label)[] statusLabels =
        {
            (OrderStatus.RECEIVED, "Recibida"),
            (OrderStatus.IN_DIAGNOSIS, "En diagnóstico"),
            (OrderStatus.QUOTED, "Presupuestada"),
            (OrderStatus.IN_REPAIR, "En reparación"),
            (OrderStatus.READY_FOR_PICKUP, "Lista para retiro"),
            (OrderStatus.DELIVERED, "Entregada"),
            (OrderStatus.REJECTED, "Rechazada")
        };

        private readonly IStatisticsRepository _statisticsRepository;

        public StatisticsService(IStatisticsRepository statisticsRepository)
        {
            _statisticsRepository = statisticsRepository;
        }

        public async Task<OrderStatisticsDTO> getOrderStatistics(string? startDate, string? endDate)
        {
            var start = parseDate(startDate, "Fecha de inicio");
            var end = parseDate(endDate, "Fecha de término");
            if (start > end)
                throw new BusinessException("La fecha de inicio no puede ser posterior a la fecha de término");

            // Días según la hora de Chile; el rango incluye el día de término completo:
            // [inicio 00:00, día siguiente al término 00:00).
            var orders = await _statisticsRepository.findOrdersReceivedBetween(
                ChileTime.startOfDayUtc(start), ChileTime.startOfDayUtc(end.AddDays(1)));
            if (orders.Count == 0)
                throw new BusinessException(noOrdersMessage, 404);

            var technicianIds = orders.Where(o => o.technicianId.HasValue).Select(o => o.technicianId!.Value);
            var technicianNames = await _statisticsRepository.findUserNames(technicianIds);

            // El tiempo de atención y lo facturado se calculan solo con órdenes entregadas.
            var delivered = orders
                .Where(o => o.status == OrderStatus.DELIVERED && o.deliveredAt.HasValue)
                .ToList();

            return new OrderStatisticsDTO
            {
                startDate = start,
                endDate = end,
                totalOrders = orders.Count,
                ordersByStatus = statusLabels
                    .Select(s => new StatusCountDTO
                    {
                        status = s.status.ToString(),
                        label = s.label,
                        count = orders.Count(o => o.status == s.status)
                    })
                    .ToList(),
                ordersByTechnician = orders
                    .GroupBy(o => o.technicianId)
                    .Select(g => new TechnicianCountDTO
                    {
                        technicianId = g.Key,
                        technicianName = g.Key is Guid id && technicianNames.TryGetValue(id, out var name)
                            ? name
                            : withoutTechnician,
                        count = g.Count()
                    })
                    .OrderByDescending(t => t.count)
                    .ThenBy(t => t.technicianName, StringComparer.Create(new CultureInfo("es-CL"), true))
                    .ToList(),
                approvedBudgets = orders.Count(o => o.budgetApproved == true),
                rejectedBudgets = orders.Count(o => o.budgetApproved == false),
                deliveredOrders = delivered.Count,
                averageAttentionDays = delivered.Count == 0
                    ? null
                    : Math.Round(delivered.Average(o => (o.deliveredAt!.Value - o.receivedAt).TotalDays), 1),
                // Una orden rechazada se entrega sin reparar, así que su presupuesto no se factura.
                totalBilled = delivered.Where(o => o.budgetApproved == true).Sum(o => o.totalCost)
            };
        }

        private static DateOnly parseDate(string? value, string fieldName)
        {
            if (string.IsNullOrWhiteSpace(value))
                throw new BusinessException($"Debe completar el campo {fieldName}");

            if (!DateOnly.TryParseExact(value.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
                throw new BusinessException($"El campo {fieldName} no tiene una fecha válida");

            return date;
        }
    }
}
