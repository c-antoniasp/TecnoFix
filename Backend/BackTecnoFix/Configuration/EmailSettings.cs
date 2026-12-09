namespace TecnoFix.Configuration
{
    // Configuracion SMTP para el correo de "Listo para retiro" (ORD-004).
    // La contrasena debe configurarse con user-secrets o variables de entorno.
    public class EmailSettings
    {
        public bool enabled { get; set; }
        public string host { get; set; } = string.Empty;
        public int port { get; set; } = 587;
        public bool useStartTls { get; set; } = true;
        public string username { get; set; } = string.Empty;
        public string password { get; set; } = string.Empty;
        public string from { get; set; } = "no-reply@tecnofix.cl";
        public string fromName { get; set; } = "TecnoFix";

        // Carpeta donde se guarda una copia cuando el SMTP no esta configurado.
        public string outboxPath { get; set; } = "outbox";
    }
}
