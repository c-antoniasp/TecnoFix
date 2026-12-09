namespace TecnoFix.Models
{
    // Datos de contacto del cliente duenio de una orden (tablas "Client" + "User").
    public class ClientContact
    {
        public int clientId { get; set; }
        public string name { get; set; } = string.Empty;
        public string email { get; set; } = string.Empty;
    }
}
