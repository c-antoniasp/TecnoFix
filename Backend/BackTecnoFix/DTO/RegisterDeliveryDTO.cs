namespace TecnoFix.DTO
{
    public class DeliveryOrderResponseDTO
    {
        public int orderId { get; set; }
        public int orderNumber { get; set; }
        public string clientName { get; set; } = string.Empty;
        public string? clientRut { get; set; }
        public string equipmentType { get; set; } = string.Empty;
        public string brandModel { get; set; } = string.Empty;
        public string? serialNumber { get; set; }
        public string? accessories { get; set; }
        public string status { get; set; } = string.Empty;
        public decimal totalCost { get; set; }
        public DateTime receivedAt { get; set; }
        public DateTime? deliveredAt { get; set; }
        public string? pickupName { get; set; }
        public string? deliveryNotes { get; set; }
    }

    public class RegisterDeliveryRequestDTO
    {
        public string pickupName { get; set; } = string.Empty;
        public string? deliveryNotes { get; set; }
    }

    public class RegisterDeliveryResponseDTO
    {
        public int orderNumber { get; set; }
        public string status { get; set; } = string.Empty;
        public string pickupName { get; set; } = string.Empty;
        public string? deliveryNotes { get; set; }
        public DateTime deliveredAt { get; set; }
        public string message { get; set; } = string.Empty;
    }
}
