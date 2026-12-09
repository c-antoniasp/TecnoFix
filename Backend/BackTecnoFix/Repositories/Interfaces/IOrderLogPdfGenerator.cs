using TecnoFix.Models;

namespace TecnoFix.Services
{
    // ORD-004: genera el PDF con la bitacora del equipo.
    public interface IOrderLogPdfGenerator
    {
        byte[] generate(
            RepairOrder order,
            ClientContact client,
            IReadOnlyList<OrderLog> logs,
            IReadOnlyDictionary<int, string> responsibleNames);
    }
}
