using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TecnoFix.Exceptions;
using TecnoFix.Services;

namespace TecnoFix.Controller
{
    // ADM-002: consultar y exportar estadísticas de órdenes (solo administradores).
    [ApiController]
    [Route("api/statistics")]
    [Authorize]
    public class StatisticsController : ControllerBase
    {
        private readonly IStatisticsService _statisticsService;
        private readonly IStatisticsPdfService _statisticsPdfService;

        public StatisticsController(IStatisticsService statisticsService, IStatisticsPdfService statisticsPdfService)
        {
            _statisticsService = statisticsService;
            _statisticsPdfService = statisticsPdfService;
        }

        [HttpGet("orders")]
        [Authorize(Roles = "ADMIN")]
        public async Task<IActionResult> getOrderStatistics([FromQuery] string? startDate, [FromQuery] string? endDate)
        {
            try
            {
                return Ok(await _statisticsService.getOrderStatistics(startDate, endDate));
            }
            catch (BusinessException ex)
            {
                return StatusCode(ex.statusCode, new { message = ex.Message });
            }
            catch (Exception)
            {
                return StatusCode(500, new { message = "Ocurrió un error interno en el servidor." });
            }
        }

        [HttpGet("orders/pdf")]
        [Authorize(Roles = "ADMIN")]
        public async Task<IActionResult> exportOrderStatistics([FromQuery] string? startDate, [FromQuery] string? endDate)
        {
            try
            {
                var statistics = await _statisticsService.getOrderStatistics(startDate, endDate);
                var pdf = _statisticsPdfService.generate(statistics);
                var fileName = $"estadisticas_{statistics.startDate:yyyy-MM-dd}_{statistics.endDate:yyyy-MM-dd}.pdf";
                return File(pdf, "application/pdf", fileName);
            }
            catch (BusinessException ex)
            {
                return StatusCode(ex.statusCode, new { message = ex.Message });
            }
            catch (Exception)
            {
                return StatusCode(500, new { message = "Ocurrió un error interno en el servidor." });
            }
        }
    }
}
