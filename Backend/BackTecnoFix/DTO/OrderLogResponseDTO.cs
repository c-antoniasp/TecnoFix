namespace TecnoFix.DTO
{
    // ORD-004: evento de la bitacora de una orden.
    public class OrderLogResponseDTO
    {
        public Guid logId { get; set; }
        public int orderId { get; set; }
        public Guid userId { get; set; }
        public string responsibleName { get; set; } = string.Empty;
        public string status { get; set; } = string.Empty;
        public string? comment { get; set; }
        public DateTime createdAt { get; set; }
    }
}
