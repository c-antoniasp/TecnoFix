using TecnoFix.DTO;

namespace TecnoFix.Services
{
    public interface IStatisticsPdfService
    {
        byte[] generate(OrderStatisticsDTO statistics);
    }
}
