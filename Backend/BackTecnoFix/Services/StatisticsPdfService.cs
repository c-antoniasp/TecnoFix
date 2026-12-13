using System.Globalization;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using TecnoFix.DTO;

namespace TecnoFix.Services
{
    // ADM-002: exporta a PDF el mismo resultado que se muestra en pantalla.
    public class StatisticsPdfService : IStatisticsPdfService
    {
        private const string inkColor = "#0F172A";
        private const string mutedColor = "#64748B";
        private const string borderColor = "#E2E8F0";
        private const string brandColor = "#065F46";

        private static readonly CultureInfo chileCulture = new("es-CL");

        public byte[] generate(OrderStatisticsDTO statistics)
        {
            return Document.Create(document => document.Page(page =>
            {
                page.Size(PageSizes.A4);
                page.Margin(40);
                page.DefaultTextStyle(style => style.FontSize(10).FontColor(inkColor));

                page.Header().Column(header =>
                {
                    header.Item().Text("TecnoFix · Estadísticas de órdenes").FontSize(18).Bold().FontColor(brandColor);
                    header.Item().Text($"Órdenes recibidas entre el {formatDate(statistics.startDate)} y el {formatDate(statistics.endDate)}")
                        .FontColor(mutedColor);
                });

                page.Content().PaddingTop(16).Column(content =>
                {
                    content.Spacing(16);

                    content.Item().Element(container => summaryTable(container, statistics));

                    content.Item().Text("Órdenes por estado").FontSize(13).Bold();
                    content.Item().Element(container => countTable(container, "Estado",
                        statistics.ordersByStatus.Select(s => (s.label, s.count))));

                    content.Item().Text("Órdenes por técnico responsable").FontSize(13).Bold();
                    content.Item().Element(container => countTable(container, "Técnico",
                        statistics.ordersByTechnician.Select(t => (t.technicianName, t.count))));
                });

                page.Footer().AlignRight().Text(text =>
                {
                    text.Span($"Generado el {ChileTime.now().ToString("dd-MM-yyyy HH:mm", chileCulture)} · Página ").FontColor(mutedColor);
                    text.CurrentPageNumber().FontColor(mutedColor);
                });
            })).GeneratePdf();
        }

        private static void summaryTable(IContainer container, OrderStatisticsDTO statistics)
        {
            var rows = new (string label, string value)[]
            {
                ("Total de órdenes recibidas", statistics.totalOrders.ToString(chileCulture)),
                ("Presupuestos aprobados", statistics.approvedBudgets.ToString(chileCulture)),
                ("Presupuestos rechazados", statistics.rejectedBudgets.ToString(chileCulture)),
                ("Órdenes entregadas", statistics.deliveredOrders.ToString(chileCulture)),
                ("Tiempo promedio de atención", statistics.averageAttentionDays is double days
                    ? $"{days.ToString("0.0", chileCulture)} días"
                    : "Sin órdenes entregadas"),
                ("Monto total facturado", statistics.totalBilled.ToString("C0", chileCulture))
            };

            container.Table(table =>
            {
                table.ColumnsDefinition(columns =>
                {
                    columns.RelativeColumn(2);
                    columns.RelativeColumn(1);
                });

                foreach (var (label, value) in rows)
                {
                    table.Cell().Element(cell).Text(label);
                    table.Cell().Element(cell).AlignRight().Text(value).Bold();
                }
            });
        }

        private static void countTable(IContainer container, string firstColumn, IEnumerable<(string name, int count)> rows)
        {
            container.Table(table =>
            {
                table.ColumnsDefinition(columns =>
                {
                    columns.RelativeColumn(3);
                    columns.RelativeColumn(1);
                });

                table.Header(header =>
                {
                    header.Cell().Element(cell).Text(firstColumn).Bold().FontColor(mutedColor);
                    header.Cell().Element(cell).AlignRight().Text("Órdenes").Bold().FontColor(mutedColor);
                });

                foreach (var (name, count) in rows)
                {
                    table.Cell().Element(cell).Text(name);
                    table.Cell().Element(cell).AlignRight().Text(count.ToString(chileCulture));
                }
            });
        }

        private static IContainer cell(IContainer container)
        {
            return container.BorderBottom(1).BorderColor(borderColor).PaddingVertical(5);
        }

        private static string formatDate(DateOnly date) => date.ToString("dd-MM-yyyy", chileCulture);
    }
}
