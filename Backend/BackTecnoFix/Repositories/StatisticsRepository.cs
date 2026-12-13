using Microsoft.EntityFrameworkCore;
using TecnoFix.Data;
using TecnoFix.Models;

namespace TecnoFix.Repositories
{
    public class StatisticsRepository : IStatisticsRepository
    {
        private readonly AppDbContext _dbContext;

        public StatisticsRepository(AppDbContext dbContext)
        {
            _dbContext = dbContext;
        }

        public Task<List<RepairOrder>> findOrdersReceivedBetween(DateTime fromUtc, DateTime toUtc)
        {
            return _dbContext.repairOrders
                .AsNoTracking()
                .Where(o => o.receivedAt >= fromUtc && o.receivedAt < toUtc)
                .ToListAsync();
        }

        public async Task<Dictionary<Guid, string>> findUserNames(IEnumerable<Guid> userIds)
        {
            var ids = userIds.Distinct().ToList();
            if (ids.Count == 0) return new Dictionary<Guid, string>();

            return await _dbContext.users
                .AsNoTracking()
                .Where(u => ids.Contains(u.id))
                .ToDictionaryAsync(u => u.id, u => u.name);
        }
    }
}
