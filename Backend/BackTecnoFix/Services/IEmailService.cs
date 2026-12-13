namespace TecnoFix.Services;

/// <summary>
/// Archivo adjunto de un correo, por ejemplo la bitácora en PDF (ORD-004).
/// </summary>
public record EmailAttachment(string fileName, byte[] content);

/// <summary>
/// Interfaz para el servicio de envío de notificaciones y correos electrónicos.
/// </summary>
public interface IEmailService
{
    /// <summary>
    /// Envía un correo electrónico al destinatario indicado.
    /// </summary>
    /// <param name="to">Dirección de correo destino.</param>
    /// <param name="subject">Asunto del correo.</param>
    /// <param name="body">Cuerpo del correo en texto plano.</param>
    /// <param name="htmlBody">Cuerpo del correo en HTML (opcional).</param>
    /// <param name="attachment">Archivo adjunto (opcional).</param>
    Task SendEmailAsync(string to, string subject, string body, string? htmlBody = null, EmailAttachment? attachment = null);
}
