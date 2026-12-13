namespace TecnoFix.Models
{
    // Resultado del aviso al cliente cuando la orden queda lista para retiro.
    public class NotificationResult
    {
        public bool clientNotified { get; set; }

        // "EMAIL" si el correo se envió por Brevo; null si no se pudo enviar.
        public string? channel { get; set; }
        public string? detail { get; set; }
        public string? pdfFileName { get; set; }
    }
}
