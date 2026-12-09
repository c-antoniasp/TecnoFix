namespace TecnoFix.DTO
{
    // ORD-004: datos para avanzar el estado de una orden.
    public class UpdateOrderStatusRequestDTO
    {
        public string? status { get; set; }
        public string? comment { get; set; }
    }
}
