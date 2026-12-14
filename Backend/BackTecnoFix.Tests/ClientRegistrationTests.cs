using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using TecnoFix.Data;
using TecnoFix.DTO;
using TecnoFix.Models;
using TecnoFix.Services;

namespace BackTecnoFix.Tests;

// USU-002: registro de clientes con contraseña temporal enviada por correo.
public class ClientRegistrationTests : IAsyncLifetime
{
    private SqliteConnection connection = null!;
    private AppDbContext context = null!;
    private CapturingEmailService email = null!;
    private ClientService service = null!;

    public async Task InitializeAsync()
    {
        connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await context.Database.EnsureCreatedAsync();

        email = new CapturingEmailService();
        service = new ClientService(new ClientRepository(context), email);
    }

    public async Task DisposeAsync()
    {
        await context.DisposeAsync();
        await connection.DisposeAsync();
    }

    [Fact]
    public async Task registersTheClientAndEmailsAWorkingTemporaryPassword()
    {
        var response = await service.RegisterClientAsync(validRequest());

        Assert.True(response.Success);
        var saved = await context.users.SingleAsync();
        Assert.Equal(UserRole.CLIENT, saved.role);
        Assert.Equal("Juan Pérez Soto", saved.name);
        Assert.Equal("juan@example.test", saved.email);
        Assert.Equal("12345670K", saved.rut);
        Assert.Equal("+56912345678", saved.phone);

        // La contraseña temporal tiene 8 caracteres y es la que permite iniciar sesión.
        var sent = Assert.Single(email.sent);
        Assert.Equal("juan@example.test", sent.to);
        var temporaryPassword = Regex.Match(sent.body, @"es: (\S+)").Groups[1].Value;
        Assert.Equal(8, temporaryPassword.Length);
        Assert.True(BCrypt.Net.BCrypt.Verify(temporaryPassword, saved.password));
    }

    [Fact]
    public async Task normalizesEmailAndRutBeforeSaving()
    {
        var request = validRequest();
        request.Correo = "  Juan@Example.TEST ";
        request.Rut = " 12345670k ";

        var response = await service.RegisterClientAsync(request);

        Assert.True(response.Success);
        var saved = await context.users.SingleAsync();
        Assert.Equal("juan@example.test", saved.email);
        Assert.Equal("12345670K", saved.rut);
    }

    [Theory]
    [InlineData("Nombre", "Debe completar el campo Nombre y apellidos")]
    [InlineData("Correo", "Debe completar el campo Correo electrónico")]
    [InlineData("Rut", "Debe completar el campo RUT")]
    [InlineData("Telefono", "Debe completar el campo Teléfono de contacto")]
    public async Task everyFieldIsRequired(string emptyField, string message)
    {
        var request = validRequest();
        typeof(RegisterClientRequestDto).GetProperty(emptyField)!.SetValue(request, "   ");

        var response = await service.RegisterClientAsync(request);

        Assert.False(response.Success);
        Assert.Equal(message, response.Message);
        Assert.Empty(context.users);
        Assert.Empty(email.sent);
    }

    [Fact]
    public async Task rejectsAnInvalidEmailFormat()
    {
        var request = validRequest();
        request.Correo = "juan.example.test";

        var response = await service.RegisterClientAsync(request);

        Assert.Equal("El correo electrónico no tiene un formato válido", response.Message);
    }

    [Fact]
    public async Task rejectsAnEmailThatIsAlreadyRegistered()
    {
        await service.RegisterClientAsync(validRequest());
        var request = validRequest();
        request.Correo = "JUAN@example.test";
        request.Rut = "111111111";

        var response = await service.RegisterClientAsync(request);

        Assert.False(response.Success);
        Assert.Equal("El correo electrónico ingresado ya se encuentra registrado", response.Message);
        Assert.Single(context.users);
    }

    [Theory]
    [InlineData("12.345.670-K")]
    [InlineData("12345670-K")]
    [InlineData("1234K")]
    [InlineData("1234567890K")]
    [InlineData("12345A70K")]
    public async Task rejectsRutsWithDotsDashesOrWrongLength(string rut)
    {
        var request = validRequest();
        request.Rut = rut;

        var response = await service.RegisterClientAsync(request);

        Assert.False(response.Success);
        Assert.Equal("El RUT debe ingresarse sin puntos ni guion (ej.: 12345670K)", response.Message);
    }

    [Fact]
    public async Task rejectsARutWithAWrongCheckDigit()
    {
        var request = validRequest();
        request.Rut = "123456701";

        var response = await service.RegisterClientAsync(request);

        Assert.False(response.Success);
        Assert.Equal("El RUT ingresado no es válido según el algoritmo de verificación", response.Message);
        Assert.Empty(context.users);
    }

    [Fact]
    public async Task rejectsARutThatIsAlreadyRegistered()
    {
        await service.RegisterClientAsync(validRequest());
        var request = validRequest();
        request.Correo = "otra@example.test";

        var response = await service.RegisterClientAsync(request);

        Assert.False(response.Success);
        Assert.Equal("El RUT ingresado ya se encuentra registrado", response.Message);
        Assert.Single(context.users);
    }

    [Fact]
    public async Task keepsTheClientWhenTheEmailCannotBeSent()
    {
        email.failure = new InvalidOperationException("Brevo no disponible");

        var response = await service.RegisterClientAsync(validRequest());

        Assert.False(response.Success);
        Assert.Equal("El cliente fue registrado, pero no se pudo enviar el correo con su contraseña temporal", response.Message);
        Assert.Single(context.users);
    }

    // Módulo 11: cuerpos de 7 y 8 dígitos, dígito verificador numérico, 0 y K.
    [Theory]
    [InlineData("12345670K", true)]
    [InlineData("12345670k", true)]
    [InlineData("111111111", true)]
    [InlineData("10000009", true)]
    [InlineData("123456701", false)]
    [InlineData("10000008", false)]
    [InlineData("1234567", false)]
    public void validatesTheChileanCheckDigit(string rut, bool valid)
    {
        Assert.Equal(valid, ClientService.ValidarRutChileno(rut));
    }

    [Fact]
    public void temporaryPasswordsHaveEightAlphanumericCharactersAndVary()
    {
        var passwords = Enumerable.Range(0, 20).Select(_ => ClientService.GenerarPasswordTemporal()).ToList();

        Assert.All(passwords, password => Assert.Matches("^[A-Za-z0-9]{8}$", password));
        Assert.True(passwords.Distinct().Count() > 1);
    }

    private static RegisterClientRequestDto validRequest() => new()
    {
        Nombre = "Juan Pérez Soto",
        Correo = "juan@example.test",
        Rut = "12345670K",
        Telefono = "+56912345678"
    };

    private sealed class CapturingEmailService : IEmailService
    {
        internal List<(string to, string body)> sent { get; } = new();
        internal Exception? failure { get; set; }

        public Task SendEmailAsync(string to, string subject, string body, string? htmlBody = null, EmailAttachment? attachment = null)
        {
            if (failure is not null)
                return Task.FromException(failure);

            sent.Add((to, body));
            return Task.CompletedTask;
        }
    }
}
