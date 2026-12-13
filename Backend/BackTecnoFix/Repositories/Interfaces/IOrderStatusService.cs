using TecnoFix.DTO;

namespace TecnoFix.Services
{
    // ORD-004: actualizar el estado de una orden.
    public interface IOrderStatusService
    {
        Task<List<OrderStatusListItemDTO>> getOrders();

        Task<List<OrderLogResponseDTO>> getOrderLogs(int orderId);

        Task<OrderStatusUpdateResponseDTO> updateStatus(
            int orderId,
            UpdateOrderStatusRequestDTO request,
            Guid technicianUserId);
    }
}
