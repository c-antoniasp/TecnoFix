using TecnoFix.Models;

namespace TecnoFix.Services
{
    // ORD-004: transiciones de estado que puede ejecutar el tecnico.
    //
    // QUOTED -> IN_REPAIR y QUOTED -> REJECTED las realiza el cliente al
    // aprobar o rechazar el presupuesto (ORD-003), por lo que no se ofrecen
    // al tecnico. Una orden DELIVERED ya no se puede modificar.
    public static class OrderStatusTransitions
    {
        private static readonly Dictionary<OrderStatus, OrderStatus[]> transitions =
            new Dictionary<OrderStatus, OrderStatus[]>
            {
                [OrderStatus.RECEIVED] = new[] { OrderStatus.IN_DIAGNOSIS },
                [OrderStatus.IN_DIAGNOSIS] = new[] { OrderStatus.QUOTED },
                [OrderStatus.IN_REPAIR] = new[] { OrderStatus.READY_FOR_PICKUP },
                [OrderStatus.READY_FOR_PICKUP] = new[] { OrderStatus.DELIVERED },
                [OrderStatus.REJECTED] = new[] { OrderStatus.DELIVERED }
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
