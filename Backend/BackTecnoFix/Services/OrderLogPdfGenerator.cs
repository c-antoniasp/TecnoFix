using System.Globalization;
using System.Text;
using TecnoFix.Models;

namespace TecnoFix.Services
{
    // ORD-004: genera un PDF (A4) con los datos de la orden y su bitacora.
    // Se implementa con PDF 1.4 basico para no agregar dependencias externas.
    public class OrderLogPdfGenerator : IOrderLogPdfGenerator
    {
        private const float pageWidth = 595f;
        private const float pageHeight = 842f;
        private const float marginLeft = 40f;
        private const float firstLineY = 800f;
        private const float lineHeight = 13f;
        private const int maxLinesPerPage = 56;
        private const int maxTextLength = 95;

        private static readonly Encoding winAnsiEncoding;

        static OrderLogPdfGenerator()
        {
            Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
            winAnsiEncoding = Encoding.GetEncoding(1252);
        }

        public byte[] generate(
            RepairOrder order,
            ClientContact client,
            IReadOnlyList<OrderLog> logs,
            IReadOnlyDictionary<int, string> responsibleNames)
        {
            List<PdfLine> lines = buildLines(order, client, logs, responsibleNames);
            List<List<PdfLine>> pages = paginate(lines);

            return writeDocument(pages);
        }

        // ------------------------------------------------------------ contenido

        private static List<PdfLine> buildLines(
            RepairOrder order,
            ClientContact client,
            IReadOnlyList<OrderLog> logs,
            IReadOnlyDictionary<int, string> responsibleNames)
        {
            var lines = new List<PdfLine>();

            lines.Add(new PdfLine("TecnoFix - Bitácora de la orden", true));
            lines.Add(new PdfLine($"Orden de reparación #{order.orderNumber}", true));
            lines.Add(new PdfLine(string.Empty, false));

            lines.Add(new PdfLine($"Cliente: {client.name}", false));
            lines.Add(new PdfLine($"Correo: {client.email}", false));
            lines.Add(new PdfLine(
                $"Equipo: {order.equipmentType} - {order.brandModel}", false));

            if (!string.IsNullOrWhiteSpace(order.serialNumber))
                lines.Add(new PdfLine($"Número de serie: {order.serialNumber}", false));

            lines.Add(new PdfLine(
                $"Estado actual: {OrderStatusLabels.toSpanish(order.status)}", false));
            lines.Add(new PdfLine(
                $"Fecha de recepción: {order.receivedAt.ToString("dd-MM-yyyy HH:mm", CultureInfo.InvariantCulture)}",
                false));

            foreach (string line in wrap($"Falla reportada: {order.reportedFailure}"))
                lines.Add(new PdfLine(line, false));

            lines.Add(new PdfLine(string.Empty, false));
            lines.Add(new PdfLine("Bitácora", true));
            lines.Add(new PdfLine(string.Empty, false));

            // La bitacora se muestra en orden cronologico dentro del PDF.
            foreach (OrderLog log in logs.OrderBy(l => l.createdAt).ThenBy(l => l.id))
            {
                string responsible = responsibleNames.TryGetValue(log.userId, out string? name)
                    ? name
                    : $"Usuario {log.userId}";

                lines.Add(new PdfLine(
                    $"{log.createdAt.ToString("dd-MM-yyyy HH:mm", CultureInfo.InvariantCulture)} | " +
                    $"{OrderStatusLabels.toSpanish(log.status)} | {responsible}",
                    true));

                string comment = string.IsNullOrWhiteSpace(log.comment)
                    ? "Sin comentario"
                    : log.comment.Trim();

                foreach (string line in wrap(comment))
                    lines.Add(new PdfLine("    " + line, false));
            }

            lines.Add(new PdfLine(string.Empty, false));
            lines.Add(new PdfLine(
                $"Documento generado por TecnoFix el {DateTime.Now.ToString("dd-MM-yyyy HH:mm", CultureInfo.InvariantCulture)}",
                false));

            return lines;
        }

        private static List<string> wrap(string text)
        {
            string clean = sanitize(text);
            string[] words = clean.Split(
                ' ',
                StringSplitOptions.RemoveEmptyEntries);

            var result = new List<string>();

            if (words.Length == 0)
            {
                result.Add(string.Empty);
                return result;
            }

            var current = new StringBuilder();

            foreach (string word in words)
            {
                if (current.Length == 0)
                {
                    current.Append(word);
                    continue;
                }

                if (current.Length + 1 + word.Length > maxTextLength)
                {
                    result.Add(current.ToString());
                    current.Clear();
                    current.Append(word);
                    continue;
                }

                current.Append(' ').Append(word);
            }

            if (current.Length > 0)
                result.Add(current.ToString());

            return result;
        }

        // Reemplaza caracteres fuera de WinAnsi (comillas tipograficas, guiones
        // largos, flechas y saltos de linea) para que el PDF sea valido.
        private static string sanitize(string text)
        {
            if (string.IsNullOrEmpty(text))
                return string.Empty;

            var result = new StringBuilder(text.Length);

            foreach (char character in text)
            {
                switch (character)
                {
                    case '\n':
                    case '\r':
                    case '\t':
                        result.Append(' ');
                        break;
                    case '\u2013':
                    case '\u2014':
                        result.Append('-');
                        break;
                    case '\u2018':
                    case '\u2019':
                        result.Append('\'');
                        break;
                    case '\u201C':
                    case '\u201D':
                        result.Append('"');
                        break;
                    case '\u2026':
                        result.Append("...");
                        break;
                    default:
                        if ((character >= 32 && character <= 126) ||
                            (character >= 160 && character <= 255))
                        {
                            result.Append(character);
                        }
                        else
                        {
                            result.Append('?');
                        }
                        break;
                }
            }

            return result.ToString();
        }

        // -------------------------------------------------------------- paginas

        private static List<List<PdfLine>> paginate(List<PdfLine> lines)
        {
            var pages = new List<List<PdfLine>>();

            for (int index = 0; index < lines.Count; index += maxLinesPerPage)
            {
                pages.Add(lines.GetRange(
                    index,
                    Math.Min(maxLinesPerPage, lines.Count - index)));
            }

            if (pages.Count == 0)
                pages.Add(new List<PdfLine>());

            return pages;
        }

        // ---------------------------------------------------------------- PDF

        private static byte[] writeDocument(List<List<PdfLine>> pages)
        {
            var objects = new List<byte[]>();
            const int firstPageObjectNumber = 5;

            // 1: catalogo, 2: arbol de paginas, 3 y 4: fuentes Helvetica.
            objects.Add(ascii("<< /Type /Catalog /Pages 2 0 R >>"));

            var kids = new StringBuilder();
            for (int index = 0; index < pages.Count; index++)
                kids.Append($"{firstPageObjectNumber + index * 2} 0 R ");

            objects.Add(ascii(
                $"<< /Type /Pages /Kids [ {kids}] /Count {pages.Count} >>"));

            objects.Add(ascii(
                "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica " +
                "/Encoding /WinAnsiEncoding >>"));

            objects.Add(ascii(
                "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold " +
                "/Encoding /WinAnsiEncoding >>"));

            for (int index = 0; index < pages.Count; index++)
            {
                int contentObjectNumber = firstPageObjectNumber + index * 2 + 1;

                objects.Add(ascii(
                    $"<< /Type /Page /Parent 2 0 R " +
                    $"/MediaBox [0 0 {pageWidth} {pageHeight}] " +
                    $"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> " +
                    $"/Contents {contentObjectNumber} 0 R >>"));

                byte[] content = buildContent(pages[index], index + 1, pages.Count);

                objects.Add(concat(
                    ascii($"<< /Length {content.Length} >>\nstream\n"),
                    content,
                    ascii("\nendstream")));
            }

            using var document = new MemoryStream();

            writeAscii(document, "%PDF-1.4\n");
            document.Write(new byte[] { 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A });

            var offsets = new List<long>();

            for (int index = 0; index < objects.Count; index++)
            {
                offsets.Add(document.Position);
                writeAscii(document, $"{index + 1} 0 obj\n");
                document.Write(objects[index]);
                writeAscii(document, "\nendobj\n");
            }

            long xrefPosition = document.Position;

            writeAscii(document, $"xref\n0 {objects.Count + 1}\n");
            writeAscii(document, "0000000000 65535 f \n");

            foreach (long offset in offsets)
                writeAscii(document, $"{offset:D10} 00000 n \n");

            writeAscii(
                document,
                $"trailer\n<< /Size {objects.Count + 1} /Root 1 0 R >>\n" +
                $"startxref\n{xrefPosition}\n%%EOF\n");

            return document.ToArray();
        }

        private static byte[] buildContent(
            List<PdfLine> lines,
            int pageNumber,
            int totalPages)
        {
            var content = new StringBuilder();

            content.Append("BT\n");
            content.Append($"/F1 9 Tf\n{lineHeight} TL\n");
            content.Append($"{marginLeft} {firstLineY} Td\n");

            foreach (PdfLine line in lines)
            {
                string font = line.bold ? "F2" : "F1";
                content.Append($"/{font} 9 Tf\n");
                content.Append($"({escape(line.text)}) Tj\n");
                content.Append("T*\n");
            }

            // Pie de pagina con posicion absoluta.
            content.Append("/F1 8 Tf\n");
            content.Append($"1 0 0 1 {marginLeft} 40 Tm\n");
            content.Append($"(Página {pageNumber} de {totalPages}) Tj\n");
            content.Append("ET");

            return winAnsiEncoding.GetBytes(content.ToString());
        }

        private static string escape(string text)
        {
            string clean = sanitize(text);
            var result = new StringBuilder(clean.Length);

            foreach (char character in clean)
            {
                switch (character)
                {
                    case '\\':
                        result.Append("\\\\");
                        break;
                    case '(':
                        result.Append("\\(");
                        break;
                    case ')':
                        result.Append("\\)");
                        break;
                    default:
                        result.Append(character);
                        break;
                }
            }

            return result.ToString();
        }

        private static byte[] ascii(string text)
        {
            return Encoding.ASCII.GetBytes(text);
        }

        private static void writeAscii(Stream stream, string text)
        {
            byte[] bytes = ascii(text);
            stream.Write(bytes, 0, bytes.Length);
        }

        private static byte[] concat(params byte[][] parts)
        {
            using var result = new MemoryStream();

            foreach (byte[] part in parts)
                result.Write(part, 0, part.Length);

            return result.ToArray();
        }

        private readonly record struct PdfLine(string text, bool bold);
    }
}
