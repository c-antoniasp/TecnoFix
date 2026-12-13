namespace TecnoFix.DTO
{
    // ORD-004: orden desplegada en el listado del tecnico.
    public class OrderStatusListItemDTO
    {
        public int orderId { get; set; }
        public int orderNumber { get; set; }
        public Guid clientId { get; set; }
        public string clientName { get; set; } = string.Empty;
        public string equipmentType { get; set; } = string.Empty;
        public string brandModel { get; set; } = string.Empty;
        public string status { get; set; } = string.Empty;
        public DateTime receivedAt { get; set; }

        // Estados a los que el tecnico puede avanzar segun la transicion actual.
        public List<string> allowedNextStatuses { get; set; } = new List<string>();
    }
}
