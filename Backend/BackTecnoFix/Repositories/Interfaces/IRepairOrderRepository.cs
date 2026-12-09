using TecnoFix.Models;

namespace TecnoFix.Repositories
{
    public interface IRepairOrderRepository
    {
        Task<RepairOrder?> findById(int orderId);

        Task<List<RepairOrder>> findByStatuses(params OrderStatus[] statuses);

        // ORD-004: listado completo de ordenes.
        Task<List<RepairOrder>> findAll();

        // ORD-004: bitacora de una orden (mas reciente primero).
        Task<List<OrderLog>> findLogsByOrderId(int orderId);

        // ORD-004: nombre y correo del cliente duenio de una orden.
        Task<Dictionary<int, ClientContact>> findClientContacts(
            IReadOnlyCollection<int> clientIds);

        // ORD-004: nombres de los responsables de la bitacora.
        Task<Dictionary<int, string>> findUserNames(
            IReadOnlyCollection<int> userIds);

        void addDiagnosis(Diagnosis diagnosis);

        void addOrderLog(OrderLog orderLog);

        Task saveChanges();
    }
}
