namespace TecnoFix.DTO
{
    // ADM-002: resultado de la consulta de estadísticas para un rango de fechas de recepción.
    public class OrderStatisticsDTO
    {
        public DateOnly startDate { get; set; }
        public DateOnly endDate { get; set; }
        public int totalOrders { get; set; }
        public List<StatusCountDTO> ordersByStatus { get; set; } = new();
        public List<TechnicianCountDTO> ordersByTechnician { get; set; } = new();
        public int approvedBudgets { get; set; }
        public int rejectedBudgets { get; set; }
        public int deliveredOrders { get; set; }
        // Null cuando no hay órdenes entregadas en el rango.
        public double? averageAttentionDays { get; set; }
        public decimal totalBilled { get; set; }
    }

    public class StatusCountDTO
    {
        public string status { get; set; } = string.Empty;
        public string label { get; set; } = string.Empty;
        public int count { get; set; }
    }

    public class TechnicianCountDTO
    {
        public Guid? technicianId { get; set; }
        public string technicianName { get; set; } = string.Empty;
        public int count { get; set; }
    }
}
