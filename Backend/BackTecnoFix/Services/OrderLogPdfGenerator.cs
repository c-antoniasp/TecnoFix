using System.Globalization;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using TecnoFix.Models;

namespace TecnoFix.Services
{
    // ORD-004: bitácora del equipo en PDF, adjunta al correo de "Lista para retiro".
    // Usa QuestPDF, igual que la exportación de estadísticas (ADM-002).
    public class OrderLogPdfGenerator : IOrderLogPdfGenerator
    {
        private const string inkColor = "#0F172A";
        private const string mutedColor = "#64748B";
        private const string borderColor = "#E2E8F0";
        private const string brandColor = "#065F46";

        private static readonly CultureInfo chileCulture = new("es-CL");

        public byte[] generate(
            RepairOrder order,
            User client,
            IReadOnlyList<OrderLog> logs,
            IReadOnlyDictionary<Guid, string> responsibleNames)
        {
            return Document.Create(document => document.Page(page =>
            {
                page.Size(PageSizes.A4);
                page.Margin(40);
                page.DefaultTextStyle(style => style.FontSize(10).FontColor(inkColor));

                page.Header().Column(header =>
                {
                    header.Item().Text("TecnoFix · Bitácora de la orden").FontSize(18).Bold().FontColor(brandColor);
                    header.Item().Text($"Orden de reparación #{order.id}").FontColor(mutedColor);
                });

                page.Content().PaddingTop(16).Column(content =>
                {
                    content.Spacing(16);
                    content.Item().Element(container => detailTable(container, order, client));
                    content.Item().Text("Bitácora").FontSize(13).Bold();
                    content.Item().Element(container => logTable(container, logs, responsibleNames));
                });

                page.Footer().AlignRight().Text(text =>
                {
                    text.Span($"Generado el {formatDateTime(DateTime.UtcNow)} · Página ").FontColor(mutedColor);
                    text.CurrentPageNumber().FontColor(mutedColor);
                });
            })).GeneratePdf();
        }

        private static void detailTable(IContainer container, RepairOrder order, User client)
        {
            var rows = new List<(string label, string value)>
            {
                ("Cliente", client.name),
                ("Correo", client.email),
                ("Equipo", string.Join(" - ", new[] { order.equipmentType?.name, order.brandModel }
                    .Where(part => !string.IsNullOrWhiteSpace(part)))),
                ("Estado actual", OrderStatusLabels.toSpanish(order.status)),
                ("Fecha de recepción", formatDateTime(order.receivedAt)),
                ("Falla reportada", order.faultDescription)
            };

            if (!string.IsNullOrWhiteSpace(order.serialNumber))
                rows.Insert(3, ("Número de serie", order.serialNumber));

            container.Table(table =>
            {
                table.ColumnsDefinition(columns =>
                {
                    columns.RelativeColumn(1);
                    columns.RelativeColumn(3);
                });

                foreach (var (label, value) in rows)
                {
                    table.Cell().Element(cell).Text(label).FontColor(mutedColor);
                    table.Cell().Element(cell).Text(value);
                }
            });
        }

        private static void logTable(
            IContainer container,
            IReadOnlyList<OrderLog> logs,
            IReadOnlyDictionary<Guid, string> responsibleNames)
        {
            container.Table(table =>
            {
                table.ColumnsDefinition(columns =>
                {
                    columns.ConstantColumn(95);
                    columns.RelativeColumn(1);
                    columns.RelativeColumn(1);
                    columns.RelativeColumn(2);
                });

                table.Header(header =>
                {
                    foreach (var title in new[] { "Fecha", "Estado", "Responsable", "Comentario" })
                        header.Cell().Element(cell).Text(title).Bold().FontColor(mutedColor);
                });

                foreach (var log in logs)
                {
                    table.Cell().Element(cell).Text(formatDateTime(log.loggedAt));
                    table.Cell().Element(cell).Text(OrderStatusLabels.toSpanish(log.loggedStatus));
                    table.Cell().Element(cell).Text(
                        responsibleNames.TryGetValue(log.responsibleUserId, out var name) ? name : "Usuario no disponible");
                    table.Cell().Element(cell).Text(
                        string.IsNullOrWhiteSpace(log.comment) ? "Sin comentario" : log.comment.Trim());
                }
            });
        }

        private static IContainer cell(IContainer container)
        {
            return container.BorderBottom(1).BorderColor(borderColor).PaddingVertical(5).PaddingRight(6);
        }

        // Las fechas se guardan en UTC; el documento las muestra en hora de Chile.
        private static string formatDateTime(DateTime utc)
        {
            var value = DateTime.SpecifyKind(utc, DateTimeKind.Utc);
            return TimeZoneInfo.ConvertTimeFromUtc(value, ChileTime.zone).ToString("dd-MM-yyyy HH:mm", chileCulture);
        }
    }
}
