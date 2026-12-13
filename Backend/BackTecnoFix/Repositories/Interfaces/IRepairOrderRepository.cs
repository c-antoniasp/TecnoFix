using TecnoFix.Models;

namespace TecnoFix.Repositories
{
    public interface IRepairOrderRepository
    {
        Task<List<User>> findClients();
        Task<bool> clientExists(Guid clientId);
        // Guarda la orden y su primer evento de bitácora en una sola transacción.
        Task<RepairOrder> add(RepairOrder order, OrderLog firstLog);

        Task<RepairOrder?> findById(int orderId);
        Task<List<RepairOrder>> findByClient(Guid clientId);
        Task<RepairOrder?> findClientOrderTracking(int orderId, Guid clientId);
        Task<bool> trySaveBudgetDecision(RepairOrder order, bool approved, OrderLog decisionLog);

        Task<List<RepairOrder>> findByStatuses(params OrderStatus[] statuses);

        Task<List<RepairOrder>> findAllWithEquipmentType();

        Task<Dictionary<Guid, User>> findUsersByIds(IEnumerable<Guid> userIds);

        // ORD-004: bitácora de una orden, del evento más reciente al más antiguo.
        Task<List<OrderLog>> findLogsByOrderId(int orderId);

        void addOrderLog(OrderLog orderLog);

        Task saveChanges();
    }
}
