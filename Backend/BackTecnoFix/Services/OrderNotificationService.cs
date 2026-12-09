using System.Net;
using System.Net.Mail;
using Microsoft.Extensions.Options;
using TecnoFix.Configuration;
using TecnoFix.Models;

namespace TecnoFix.Services
{
    // ORD-004: cuando la orden pasa a "Lista para retiro" se envia al cliente
    // un correo con la bitacora del equipo en PDF.
    //
    // Si el SMTP no esta configurado (o falla), el PDF y el mensaje quedan
    // guardados en la carpeta "outbox" para no perder la notificacion ni
    // bloquear la actualizacion del estado.
    public class OrderNotificationService : IOrderNotificationService
    {
        private readonly IOrderLogPdfGenerator _pdfGenerator;
        private readonly EmailSettings _settings;
        private readonly IWebHostEnvironment _environment;
        private readonly ILogger<OrderNotificationService> _logger;

        public OrderNotificationService(
            IOrderLogPdfGenerator pdfGenerator,
            IOptions<EmailSettings> settings,
            IWebHostEnvironment environment,
            ILogger<OrderNotificationService> logger)
        {
            _pdfGenerator = pdfGenerator;
            _settings = settings.Value;
            _environment = environment;
            _logger = logger;
        }

        public async Task<NotificationResult> sendReadyForPickup(
            RepairOrder order,
            ClientContact client,
            IReadOnlyList<OrderLog> logs,
            IReadOnlyDictionary<int, string> responsibleNames)
        {
            byte[] pdf = _pdfGenerator.generate(order, client, logs, responsibleNames);

            string pdfFileName = $"bitacora-orden-{order.orderNumber}.pdf";
            string subject = $"TecnoFix - Orden #{order.orderNumber} lista para retiro";
            string body = buildBody(order, client);

            if (!_settings.enabled || string.IsNullOrWhiteSpace(_settings.host))
            {
                string savedPath = await saveToOutbox(
                    pdfFileName, pdf, client.email, subject, body);

                _logger.LogWarning(
                    "Correo de retiro no enviado: SMTP no configurado. " +
                    "Copia guardada en {Path}",
                    savedPath);

                return new NotificationResult
                {
                    clientNotified = false,
                    channel = "OUTBOX",
                    detail = $"SMTP no configurado. El PDF y el mensaje se guardaron en {savedPath}",
                    pdfFileName = pdfFileName
                };
            }

            try
            {
                await sendEmail(client.email, subject, body, pdf, pdfFileName);

                _logger.LogInformation(
                    "Correo de retiro enviado a {Email} para la orden {OrderNumber}",
                    client.email,
                    order.orderNumber);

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
                string savedPath = await saveToOutbox(
                    pdfFileName, pdf, client.email, subject, body);

                _logger.LogError(
                    exception,
                    "No se pudo enviar el correo de retiro. Copia guardada en {Path}",
                    savedPath);

                return new NotificationResult
                {
                    clientNotified = false,
                    channel = "OUTBOX",
                    detail = $"No se pudo enviar el correo: {exception.Message}. " +
                             $"Copia guardada en {savedPath}",
                    pdfFileName = pdfFileName
                };
            }
        }

        private static string buildBody(RepairOrder order, ClientContact client)
        {
            return
                $"Estimado/a {client.name}:\n\n" +
                $"Le informamos que el equipo asociado a la orden #{order.orderNumber} " +
                $"({order.equipmentType} {order.brandModel}) se encuentra listo para retiro.\n\n" +
                "Adjuntamos un archivo PDF con la bitacora del equipo.\n\n" +
                "Atentamente,\n" +
                "Equipo TecnoFix";
        }

        private async Task sendEmail(
            string clientEmail,
            string subject,
            string body,
            byte[] pdf,
            string pdfFileName)
        {
            using var message = new MailMessage
            {
                From = new MailAddress(_settings.from, _settings.fromName),
                Subject = subject,
                Body = body,
                IsBodyHtml = false
            };

            message.To.Add(clientEmail);

            var attachment = new Attachment(
                new MemoryStream(pdf),
                pdfFileName,
                "application/pdf");

            message.Attachments.Add(attachment);

            using var smtpClient = new SmtpClient(_settings.host, _settings.port)
            {
                EnableSsl = _settings.useStartTls
            };

            if (!string.IsNullOrWhiteSpace(_settings.username))
            {
                smtpClient.Credentials = new NetworkCredential(
                    _settings.username,
                    _settings.password);
            }

            await smtpClient.SendMailAsync(message);
        }

        private async Task<string> saveToOutbox(
            string pdfFileName,
            byte[] pdf,
            string clientEmail,
            string subject,
            string body)
        {
            string outboxPath = string.IsNullOrWhiteSpace(_settings.outboxPath)
                ? "outbox"
                : _settings.outboxPath;

            string directory = Path.Combine(_environment.ContentRootPath, outboxPath);
            Directory.CreateDirectory(directory);

            string pdfPath = Path.Combine(directory, pdfFileName);
            await File.WriteAllBytesAsync(pdfPath, pdf);

            string messagePath = Path.ChangeExtension(pdfPath, ".txt");
            await File.WriteAllTextAsync(
                messagePath,
                $"Para: {clientEmail}\nAsunto: {subject}\n\n{body}\n");

            return pdfPath;
        }
    }
}
