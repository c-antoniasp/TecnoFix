namespace TecnoFix.Models
{
    // Resultado del aviso al cliente cuando la orden queda lista para retiro.
    public class NotificationResult
    {
        public bool clientNotified { get; set; }

        // "EMAIL" si se envio por SMTP; "OUTBOX" si quedo guardado en disco.
        public string? channel { get; set; }
        public string? detail { get; set; }
        public string? pdfFileName { get; set; }
    }
}
