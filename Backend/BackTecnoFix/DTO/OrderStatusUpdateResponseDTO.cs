namespace TecnoFix.DTO
{
    // ORD-004: resultado de actualizar el estado de una orden.
    public class OrderStatusUpdateResponseDTO
    {
        public string message { get; set; } = string.Empty;
        public string status { get; set; } = string.Empty;

        // Solo se informa cuando la orden pasa a "Lista para retiro".
        public bool clientNotified { get; set; }
        public string? notificationChannel { get; set; }
        public string? notificationDetail { get; set; }
        public string? pdfFileName { get; set; }
    }
}
