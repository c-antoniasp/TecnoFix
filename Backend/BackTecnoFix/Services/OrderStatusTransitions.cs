using TecnoFix.Models;

namespace TecnoFix.Services
{
    // ORD-004: transiciones de estado que puede ejecutar el técnico.
    //
    // Las demás transiciones tienen su propio flujo y no se ofrecen aquí:
    // - RECEIVED -> IN_DIAGNOSIS -> QUOTED: diagnóstico y presupuesto (ORD-002),
    //   que asigna el técnico responsable y registra el presupuesto.
    // - QUOTED -> IN_REPAIR / REJECTED: decisión del cliente sobre el presupuesto.
    // - READY_FOR_PICKUP / REJECTED -> DELIVERED: registro de entrega (ORD-006),
    //   que exige el nombre de quien retira.
    public static class OrderStatusTransitions
    {
        private static readonly Dictionary<OrderStatus, OrderStatus[]> transitions =
            new Dictionary<OrderStatus, OrderStatus[]>
            {
                [OrderStatus.IN_REPAIR] = new[] { OrderStatus.READY_FOR_PICKUP }
            };

        public static IReadOnlyList<OrderStatus> allowedNextStatuses(
            OrderStatus currentStatus)
        {
            return transitions.TryGetValue(currentStatus, out OrderStatus[]? next)
                ? next
                : Array.Empty<OrderStatus>();
        }

        public static bool isAllowed(OrderStatus currentStatus, OrderStatus targetStatus)
        {
            return allowedNextStatuses(currentStatus).Contains(targetStatus);
        }
    }
}
