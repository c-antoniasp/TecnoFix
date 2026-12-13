using TecnoFix.Models;

namespace TecnoFix.Repositories
{
    public interface IStatisticsRepository
    {
        // Órdenes con fecha de recepción en [fromUtc, toUtc).
        Task<List<RepairOrder>> findOrdersReceivedBetween(DateTime fromUtc, DateTime toUtc);

        Task<Dictionary<Guid, string>> findUserNames(IEnumerable<Guid> userIds);
    }
}
