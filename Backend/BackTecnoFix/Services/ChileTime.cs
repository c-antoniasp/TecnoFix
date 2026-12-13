namespace TecnoFix.Services
{
    // Las fechas se guardan en UTC, pero los usuarios trabajan con la hora de Chile.
    public static class ChileTime
    {
        public static readonly TimeZoneInfo zone = findZone();

        public static DateTime now() => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, zone);

        // Medianoche de ese día en Chile, expresada en UTC.
        public static DateTime startOfDayUtc(DateOnly localDate)
        {
            var localMidnight = localDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
            return TimeZoneInfo.ConvertTimeToUtc(localMidnight, zone);
        }

        private static TimeZoneInfo findZone()
        {
            try
            {
                return TimeZoneInfo.FindSystemTimeZoneById("America/Santiago");
            }
            catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException)
            {
                // Si el contenedor no trae la base de zonas horarias, se usa la hora estándar de Chile.
                return TimeZoneInfo.CreateCustomTimeZone("Chile", TimeSpan.FromHours(-4), "Chile", "Chile");
            }
        }
    }
}
