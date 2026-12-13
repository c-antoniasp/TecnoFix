using TecnoFix.Models;

namespace TecnoFix.Services
{
    // ORD-004: cuando la orden pasa a "Lista para retiro" se envía al cliente
    // un correo con la bitácora del equipo en PDF.
    //
    // El correo sale por el mismo servicio de Brevo que el resto del sistema. Si el
    // envío falla, el cambio de estado ya quedó guardado: se informa en la respuesta
    // que el cliente no fue notificado, sin deshacer la actualización.
    public class OrderNotificationService : IOrderNotificationService
    {
        private readonly IOrderLogPdfGenerator _pdfGenerator;
        private readonly IEmailService _emailService;
        private readonly ILogger<OrderNotificationService> _logger;

        public OrderNotificationService(
            IOrderLogPdfGenerator pdfGenerator,
            IEmailService emailService,
            ILogger<OrderNotificationService> logger)
        {
            _pdfGenerator = pdfGenerator;
            _emailService = emailService;
            _logger = logger;
        }

        public async Task<NotificationResult> sendReadyForPickup(
            RepairOrder order,
            User client,
            IReadOnlyList<OrderLog> logs,
            IReadOnlyDictionary<Guid, string> responsibleNames)
        {
            string pdfFileName = $"bitacora-orden-{order.id}.pdf";
            string subject = $"TecnoFix - Orden #{order.id} lista para retiro";
            string body = buildBody(order, client);

            // El estado ya se guardó: ni un fallo del PDF ni uno del correo deben
            // convertir la respuesta en un error 500.
            try
            {
                byte[] pdf = _pdfGenerator.generate(order, client, logs, responsibleNames);

                await _emailService.SendEmailAsync(
                    client.email, subject, body, attachment: new EmailAttachment(pdfFileName, pdf));

                return new NotificationResult
                {
                    clientNotified = true,
                    channel = "EMAIL",
                    detail = $"Correo enviado a {client.email}",
                    pdfFileName = pdfFileName
                };
            }
            catch (Exception exception)
            {
                _logger.LogError(exception, "No se pudo enviar el correo de retiro de la orden {OrderId}", order.id);

                return new NotificationResult
                {
                    clientNotified = false,
                    channel = null,
                    detail = "No se pudo enviar el correo al cliente. El estado de la orden sí fue actualizado.",
                    pdfFileName = pdfFileName
                };
            }
        }

        private static string buildBody(RepairOrder order, User client)
        {
            string equipment = string.Join(" ", new[] { order.equipmentType?.name, order.brandModel }
                .Where(part => !string.IsNullOrWhiteSpace(part)));

            return
                $"Estimado/a {client.name}:\n\n" +
                $"Le informamos que el equipo asociado a la orden #{order.id} " +
                $"({equipment}) se encuentra listo para retiro.\n\n" +
                "Adjuntamos un archivo PDF con la bitácora del equipo.\n\n" +
                "Atentamente,\n" +
                "Equipo TecnoFix";
        }
    }
}
