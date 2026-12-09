using TecnoFix.Models;

namespace TecnoFix.Services
{
    // Nombres legibles de los estados para documentos y mensajes.
    public static class OrderStatusLabels
    {
        public static string toSpanish(OrderStatus status)
        {
            return status switch
            {
                OrderStatus.RECEIVED => "Recibida",
                OrderStatus.IN_DIAGNOSIS => "En diagnóstico",
                OrderStatus.QUOTED => "Presupuestada",
                OrderStatus.IN_REPAIR => "En reparación",
                OrderStatus.READY_FOR_PICKUP => "Lista para retiro",
                OrderStatus.DELIVERED => "Entregada",
                OrderStatus.REJECTED => "Rechazada",
                _ => status.ToString()
            };
        }
    }
}
