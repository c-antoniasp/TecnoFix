import { useEffect, useRef, useState } from "react";
import { ApiError } from "../Api/client";
import type { ClientRepairOrder, ClientRepairOrderTracking, decideBudget, getClientOrderTracking, getClientOrders } from "../Api/repairOrders";
import { formatOrderCost, formatOrderDate, formatOrderDateTime } from "../utils/orderFormat";
import ConfirmDialog from "./ConfirmDialog";
import { DashboardLayout, RepairOrderStatusBadge } from "./TecnoFixDashboard";

interface TecnoFixClientOrdersProps {
  userName: string;
  onNavigate: (section: string) => void;
  onLogout: () => void;
  onSessionExpired: (message: string) => void;
  onLoadOrders: typeof getClientOrders;
  onLoadTracking: typeof getClientOrderTracking;
  onDecideBudget: typeof decideBudget;
}

type TrackingResult = { orderId: number; refreshCount: number } & (
  { data: ClientRepairOrderTracking } | { error: string }
);

const expiredSession = "Su sesión expiró. Inicie sesión nuevamente.";

export default function TecnoFixClientOrders({
  userName, onNavigate, onLogout, onSessionExpired, onLoadOrders, onLoadTracking, onDecideBudget,
}: TecnoFixClientOrdersProps) {
  const [orders, setOrders] = useState<ClientRepairOrder[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [tracking, setTracking] = useState<TrackingResult | null>(null);
  const [decision, setDecision] = useState<boolean | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshCount, setRefreshCount] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null);
  const submission = useRef<AbortController | null>(null);
  const selectedSummary = orders.find(({ order }) => order.orderId === selectedOrderId)?.order;
  const orderId = selectedSummary?.orderId;
  const trackingResult = tracking?.orderId === orderId && tracking?.refreshCount === refreshCount ? tracking : null;
  const tracked = trackingResult && "data" in trackingResult ? trackingResult.data : null;
  const selected = tracked?.detail;
  const trackingError = trackingResult && "error" in trackingResult ? trackingResult.error : "";
  const trackingLoading = orderId !== undefined && !trackingResult;
  const panelOrder = selected?.order ?? selectedSummary;

  useEffect(() => {
    const controller = new AbortController();
    onLoadOrders(controller.signal)
      .then((nextOrders) => {
        if (!controller.signal.aborted) setOrders(nextOrders);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onSessionExpired(expiredSession);
        else setLoadError(error instanceof Error ? error.message : "No se pudieron cargar sus órdenes.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refreshCount, onLoadOrders, onSessionExpired]);

  useEffect(() => {
    if (orderId === undefined) return;

    const controller = new AbortController();
    onLoadTracking(orderId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setTracking({ orderId, refreshCount, data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired(expiredSession);
          return;
        }
        setTracking({
          orderId,
          refreshCount,
          error: error instanceof Error ? error.message : "No se pudo cargar el seguimiento de la orden.",
        });
      });

    return () => controller.abort();
  }, [orderId, refreshCount, onLoadTracking, onSessionExpired]);

  useEffect(() => () => submission.current?.abort(), []);

  const refresh = () => {
    setLoadError("");
    setLoading(true);
    setRefreshCount((count) => count + 1);
  };

  const confirmDecision = async () => {
    if (!selected?.canDecideBudget || decision === null || submission.current) return;

    const orderId = selected.order.orderId;
    const controller = new AbortController();
    submission.current = controller;
    setDecision(null);
    setNotice(null);
    setSubmitting(true);

    try {
      const response = await onDecideBudget(orderId, decision, controller.signal);
      if (controller.signal.aborted) return;
      setOrders((current) => current.map((item) => item.order.orderId === orderId
        ? {
            ...item,
            order: { ...item.order, status: response.status },
            canDecideBudget: false,
            availableForPickup: response.availableForPickup,
            decisionDate: response.decisionDate,
          }
        : item));
      setNotice({ message: response.message, error: false });
      refresh();
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired(expiredSession);
        return;
      }
      setNotice({
        message: error instanceof Error ? error.message : "No se pudo registrar la decisión.",
        error: true,
      });
      if (error instanceof ApiError && [0, 403, 404, 409].includes(error.status)) refresh();
    } finally {
      submission.current = null;
      if (!controller.signal.aborted) setSubmitting(false);
    }
  };

  return (
    <DashboardLayout
      active="Órdenes"
      role="Cliente"
      userName={userName}
      onNavigate={onNavigate}
      onLogout={onLogout}
      navigationDisabled={submitting}
      className="tf-clientOrders"
    >
      <header className="tf-hero">
        <h1 className="tf-title">Mis órdenes</h1>
        <button className="tf-button" type="button" onClick={refresh} disabled={loading || submitting}>
          Actualizar
        </button>
      </header>
      {loadError && <p className="tf-alert tf-alertError" role="alert">{loadError}</p>}
      {notice && (
        <p className={`tf-alert ${notice.error ? "tf-alertError" : "tf-alertSuccess"}`} role={notice.error ? "alert" : "status"}>
          {notice.message}
        </p>
      )}
      <div className="tf-mainGrid">
        <section className="tf-panel" aria-labelledby="tf-client-order-list-title" aria-busy={loading}>
          <header className="tf-panelHeader">
            <h2 id="tf-client-order-list-title">Órdenes de reparación</h2>
          </header>
          {loading && <p className="tf-empty" role="status">Cargando órdenes…</p>}
          {!loading && !loadError && orders.length === 0 && <p className="tf-empty">No tiene órdenes registradas.</p>}
          {orders.length > 0 && (
            <ul className="tf-clientOrderList">
              {orders.map(({ order }) => (
                <li key={order.orderId}>
                  <button
                    className="tf-clientOrderRow"
                    type="button"
                    disabled={submitting}
                    aria-pressed={selectedOrderId === order.orderId}
                    onClick={() => {
                      if (selectedOrderId !== order.orderId) setTracking(null);
                      setSelectedOrderId(order.orderId);
                      setNotice(null);
                    }}
                  >
                    <span>
                      <span className="tf-orderId">Orden #{order.orderNumber}</span>
                      <span className="tf-device">{order.brandModel}</span>
                    </span>
                    <RepairOrderStatusBadge status={order.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="tf-panel" aria-labelledby="tf-client-order-detail-title" aria-busy={submitting || trackingLoading}>
          <header className="tf-panelHeader">
            <h2 id="tf-client-order-detail-title">{panelOrder ? `Orden #${panelOrder.orderNumber}` : "Detalle de la orden"}</h2>
            {panelOrder && <RepairOrderStatusBadge status={panelOrder.status} />}
          </header>
          {!panelOrder && <p className="tf-empty">Seleccione una orden para ver su detalle.</p>}
          {trackingLoading && <p className="tf-empty" role="status">Cargando seguimiento…</p>}
          {trackingError && <p className="tf-alert tf-alertError" role="alert">{trackingError}</p>}
          {tracked && selected && (
            <div className="tf-clientOrderBody">
              <dl className="tf-clientOrderFacts">
                <div><dt>Equipo</dt><dd>{selected.order.equipmentType ? `${selected.order.equipmentType} · ` : ""}{selected.order.brandModel}</dd></div>
                {tracked.serialNumber && <div><dt>Número de serie</dt><dd>{tracked.serialNumber}</dd></div>}
                {tracked.accessories && <div><dt>Accesorios</dt><dd>{tracked.accessories}</dd></div>}
                <div><dt>Recepción</dt><dd>{formatOrderDate(selected.order.receivedAt)}</dd></div>
                <div><dt>Falla reportada</dt><dd>{selected.order.reportedFailure}</dd></div>
              </dl>
              {selected.budget ? (
                <>
                  <h3>Presupuesto</h3>
                  <dl className="tf-clientOrderFacts">
                    {selected.budget.technicalDiagnosis && (
                      <div><dt>Diagnóstico técnico</dt><dd>{selected.budget.technicalDiagnosis}</dd></div>
                    )}
                    <div><dt>Mano de obra</dt><dd>{formatOrderCost(selected.budget.laborCost)}</dd></div>
                    <div><dt>Repuestos</dt><dd>{formatOrderCost(selected.budget.partsCost)}</dd></div>
                    <div><dt>Total</dt><dd><strong>{formatOrderCost(selected.budget.totalCost)}</strong></dd></div>
                  </dl>
                  {selected.decisionDate && <p className="tf-device">Decisión registrada el {formatOrderDate(selected.decisionDate)}.</p>}
                </>
              ) : <p>Esta orden aún no tiene presupuesto.</p>}
              {selected.availableForPickup && (
                <p className="tf-alert tf-alertSuccess">
                  {selected.order.status === "REJECTED"
                    ? "Equipo disponible para retiro sin reparar."
                    : "Equipo disponible para retiro."}
                </p>
              )}
              {selected.canDecideBudget && (
                <div className="tf-actions">
                  <button className="tf-button tf-buttonPrimary" type="button" onClick={() => setDecision(true)} disabled={submitting || loading || Boolean(loadError)}>
                    Aprobar presupuesto
                  </button>
                  <button className="tf-button" type="button" onClick={() => setDecision(false)} disabled={submitting || loading || Boolean(loadError)}>
                    Rechazar presupuesto
                  </button>
                </div>
              )}
              {submitting && <p role="status">Registrando decisión…</p>}
              <h3 id="tf-client-order-history-title">Historial de estados</h3>
              {tracked.history.length > 0 ? (
                <ol className="tf-clientOrderHistory" aria-labelledby="tf-client-order-history-title" role="list">
                  {tracked.history.map(({ id, status, loggedAt }) => (
                    <li key={id}>
                      <RepairOrderStatusBadge status={status} />
                      <time dateTime={loggedAt}>{formatOrderDateTime(loggedAt)}</time>
                    </li>
                  ))}
                </ol>
              ) : <p className="tf-device">Esta orden aún no tiene cambios de estado registrados.</p>}
            </div>
          )}
        </section>
      </div>
      <ConfirmDialog
        open={decision !== null}
        message={decision === true
          ? "¿Está seguro de que desea aprobar este presupuesto?"
          : "¿Está seguro de que desea rechazar este presupuesto?"}
        confirmLabel={decision === true ? "Sí, aprobar" : "Sí, rechazar"}
        onCancel={() => setDecision(null)}
        onConfirm={confirmDecision}
      />
    </DashboardLayout>
  );
}
