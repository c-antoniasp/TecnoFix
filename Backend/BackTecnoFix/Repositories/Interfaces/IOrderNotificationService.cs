using TecnoFix.Models;

namespace TecnoFix.Services
{
    // ORD-004: avisar al cliente cuando la orden queda lista para retiro.
    public interface IOrderNotificationService
    {
        Task<NotificationResult> sendReadyForPickup(
            RepairOrder order,
            User client,
            IReadOnlyList<OrderLog> logs,
            IReadOnlyDictionary<Guid, string> responsibleNames);
    }
}
