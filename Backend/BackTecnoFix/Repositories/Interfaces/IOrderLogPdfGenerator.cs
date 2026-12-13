using TecnoFix.Models;

namespace TecnoFix.Services
{
    // ORD-004: genera el PDF con la bitácora del equipo.
    public interface IOrderLogPdfGenerator
    {
        byte[] generate(
            RepairOrder order,
            User client,
            IReadOnlyList<OrderLog> logs,
            IReadOnlyDictionary<Guid, string> responsibleNames);
    }
}
