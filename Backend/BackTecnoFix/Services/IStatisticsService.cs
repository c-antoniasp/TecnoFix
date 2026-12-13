using TecnoFix.DTO;

namespace TecnoFix.Services
{
    public interface IStatisticsService
    {
        // Las fechas llegan como texto (yyyy-MM-dd) para responder con los mensajes de la ERS.
        Task<OrderStatisticsDTO> getOrderStatistics(string? startDate, string? endDate);
    }
}
