import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError } from "../Api/client";
import { downloadOrderStatisticsPdf, getOrderStatistics } from "../Api/statistics";
import type { OrderStatistics } from "../Api/statistics";
import { formatOrderCost } from "../utils/orderFormat";
import { DashboardLayout, RepairOrderStatusBadge } from "./TecnoFixDashboard";
import "./TecnoFixStatistics.css";

interface TecnoFixStatisticsProps {
  userName: string;
  onNavigate: (section: string) => void;
  onLogout: () => void;
  onSessionExpired: (message: string) => void;
}

const expiredSession = "Su sesión expiró. Inicie sesión nuevamente.";

const HELP = {
  startDate: "Primer día del rango. Se consideran las órdenes según su fecha de recepción.",
  endDate: "Último día del rango, incluido completo.",
  average: "Días entre la recepción y la entrega, solo de órdenes entregadas.",
  billed: "Suma de los presupuestos aprobados de las órdenes entregadas.",
};

// Valida en el navegador con los mismos mensajes que el backend (ERS, ADM-002).
function validateRange(startDate: string, endDate: string): string | null {
  if (!startDate) return "Debe completar el campo Fecha de inicio";
  if (!endDate) return "Debe completar el campo Fecha de término";
  // El formato yyyy-MM-dd se puede comparar como texto.
  if (startDate > endDate) return "La fecha de inicio no puede ser posterior a la fecha de término";
  return null;
}

// Fecha local en formato yyyy-MM-dd, el mismo que usa <input type="date">.
function toInputDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

// Rango con el que se abre la pantalla: desde el primer día del mes actual hasta hoy.
function currentMonthRange(): { start: string; end: string } {
  const today = new Date();
  return {
    start: toInputDate(new Date(today.getFullYear(), today.getMonth(), 1)),
    end: toInputDate(today),
  };
}

function formatRangeDate(value: string): string {
  const [year, month, day] = value.split("-");
  return `${day}-${month}-${year}`;
}

function HelpTip({ text }: { text: string }) {
  return <span className="tf-statsHelp" tabIndex={0} aria-label={text} data-tooltip={text}>?</span>;
}

// Pantalla de estadísticas de órdenes (ADM-002): solo administradores.
export default function TecnoFixStatistics({ userName, onNavigate, onLogout, onSessionExpired }: TecnoFixStatisticsProps) {
  const [initialRange] = useState(currentMonthRange);
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);
  const [statistics, setStatistics] = useState<OrderStatistics | null>(null);
  const [error, setError] = useState<string | null>(null);
  // La pantalla parte consultando el mes actual.
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const request = useRef<AbortController | null>(null);
  const sessionExpired = useRef(onSessionExpired);
  sessionExpired.current = onSessionExpired;

  const handleError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.status === 401) {
      sessionExpired.current(expiredSession);
      return;
    }
    setError(err instanceof Error ? err.message : fallback);
  };

  // Consulta el rango indicado; una consulta nueva cancela la anterior.
  const runQuery = async (start: string, end: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const result = await getOrderStatistics(start, end, controller.signal);
      if (!controller.signal.aborted) setStatistics(result);
    } catch (err) {
      if (controller.signal.aborted) return;
      setStatistics(null);
      handleError(err, "No se pudieron consultar las estadísticas.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  const runQueryRef = useRef(runQuery);
  runQueryRef.current = runQuery;

  useEffect(() => {
    void runQueryRef.current(initialRange.start, initialRange.end);
    return () => request.current?.abort();
  }, [initialRange]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateRange(startDate, endDate);
    setError(validation);
    if (validation) {
      setStatistics(null);
      return;
    }

    setLoading(true);
    await runQuery(startDate, endDate);
  };

  // Exporta exactamente el rango que se está mostrando, aunque se hayan editado las fechas.
  const handleExport = async () => {
    if (!statistics || exporting) return;
    setError(null);
    setExporting(true);
    try {
      await downloadOrderStatisticsPdf(statistics.startDate, statistics.endDate);
    } catch (err) {
      handleError(err, "No se pudo exportar el PDF.");
    } finally {
      setExporting(false);
    }
  };

  const busy = loading || exporting;

  return (
    <DashboardLayout
      active="Estadísticas"
      role="Administrador"
      userName={userName}
      onNavigate={onNavigate}
      onLogout={onLogout}
      navigationDisabled={busy}
      className="tf-statistics"
    >
      <header className="tf-statsHeader">
        <h1 id="tf-stats-title">Estadísticas de órdenes</h1>
        <p>Consulte el resumen de las órdenes recibidas dentro de un rango de fechas.</p>
      </header>

      <form className="tf-statsForm" onSubmit={handleSubmit} noValidate aria-labelledby="tf-stats-title">
        <div className="tf-statsField">
          <div className="tf-statsLabel">
            <label htmlFor="tf-stats-start">Fecha de inicio</label>
            <HelpTip text={HELP.startDate} />
          </div>
          <input
            id="tf-stats-start"
            className="tf-input"
            type="date"
            value={startDate}
            max={endDate || undefined}
            onChange={(event) => setStartDate(event.target.value)}
            aria-invalid={error === "Debe completar el campo Fecha de inicio" || undefined}
            disabled={busy}
          />
        </div>
        <div className="tf-statsField">
          <div className="tf-statsLabel">
            <label htmlFor="tf-stats-end">Fecha de término</label>
            <HelpTip text={HELP.endDate} />
          </div>
          <input
            id="tf-stats-end"
            className="tf-input"
            type="date"
            value={endDate}
            min={startDate || undefined}
            onChange={(event) => setEndDate(event.target.value)}
            aria-invalid={error === "Debe completar el campo Fecha de término" || undefined}
            disabled={busy}
          />
        </div>
        <div className="tf-statsActions">
          <button
            className="tf-button"
            type="button"
            onClick={handleExport}
            disabled={!statistics || busy}
            title="Descargar el resultado de la consulta en PDF"
          >
            {exporting ? "Exportando…" : "Exportar PDF"}
          </button>
          <button className="tf-button tf-buttonPrimary" type="submit" disabled={busy} title="Consultar las estadísticas del rango">
            {loading ? "Consultando…" : "Consultar"}
          </button>
        </div>
      </form>

      {error && <p className="tf-alert tf-alertError" role="alert">{error}</p>}

      {statistics ? (
        <section className="tf-statsResult" aria-label="Resultado de la consulta">
          <p className="tf-statsRange">
            Órdenes recibidas entre el {formatRangeDate(statistics.startDate)} y el {formatRangeDate(statistics.endDate)}
          </p>

          <div className="tf-statsCards">
            <article className="tf-statsCard is-featured">
              <span className="tf-statsCardLabel">Órdenes recibidas</span>
              <strong className="tf-statsCardValue">{statistics.totalOrders}</strong>
            </article>
            <article className="tf-statsCard">
              <span className="tf-statsCardLabel">Presupuestos aprobados</span>
              <strong className="tf-statsCardValue">{statistics.approvedBudgets}</strong>
            </article>
            <article className="tf-statsCard">
              <span className="tf-statsCardLabel">Presupuestos rechazados</span>
              <strong className="tf-statsCardValue">{statistics.rejectedBudgets}</strong>
            </article>
            <article className="tf-statsCard">
              <span className="tf-statsCardLabel">
                Tiempo promedio de atención <HelpTip text={HELP.average} />
              </span>
              <strong className="tf-statsCardValue">
                {statistics.averageAttentionDays === null
                  ? "—"
                  : `${statistics.averageAttentionDays.toLocaleString("es-CL", { maximumFractionDigits: 1 })} días`}
              </strong>
              <span className="tf-statsCardHint">
                {statistics.deliveredOrders === 1 ? "1 orden entregada" : `${statistics.deliveredOrders} órdenes entregadas`}
              </span>
            </article>
            <article className="tf-statsCard">
              <span className="tf-statsCardLabel">
                Monto total facturado <HelpTip text={HELP.billed} />
              </span>
              <strong className="tf-statsCardValue">{formatOrderCost(statistics.totalBilled)}</strong>
            </article>
          </div>

          <div className="tf-statsTables">
            <section className="tf-panel" aria-labelledby="tf-stats-status-title">
              <header className="tf-panelHeader">
                <h2 id="tf-stats-status-title">Órdenes por estado</h2>
              </header>
              <table className="tf-statsTable" aria-labelledby="tf-stats-status-title">
                <thead>
                  <tr><th scope="col">Estado</th><th scope="col">Órdenes</th></tr>
                </thead>
                <tbody>
                  {statistics.ordersByStatus.map((item) => (
                    <tr key={item.status}>
                      <td><RepairOrderStatusBadge status={item.status} /></td>
                      <td>{item.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="tf-panel" aria-labelledby="tf-stats-tech-title">
              <header className="tf-panelHeader">
                <h2 id="tf-stats-tech-title">Órdenes por técnico responsable</h2>
              </header>
              <table className="tf-statsTable" aria-labelledby="tf-stats-tech-title">
                <thead>
                  <tr><th scope="col">Técnico</th><th scope="col">Órdenes</th></tr>
                </thead>
                <tbody>
                  {statistics.ordersByTechnician.map((item) => (
                    <tr key={item.technicianId ?? "none"}>
                      <td>{item.technicianName}</td>
                      <td>{item.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </section>
      ) : (
        !error && !loading && <p className="tf-empty">Seleccione un rango de fechas y presione «Consultar».</p>
      )}
    </DashboardLayout>
  );
}
