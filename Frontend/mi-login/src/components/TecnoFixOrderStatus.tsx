import { useEffect, useMemo, useState } from "react";
import type { FC, FormEvent } from "react";
import type { OrderLogEntry, OrderStatusUpdate, StatusOrder } from "../Api/orderStatus";
import type { RepairOrderStatus } from "../Api/repairOrders";
import ConfirmDialog from "./ConfirmDialog";
import { DashboardLayout, RepairOrderStatusBadge } from "./TecnoFixDashboard";
import "./TecnoFixDiagnosis.css";
import "./TecnoFixOrderStatus.css";

type PendingUpdate = {
  order: StatusOrder;
  status: RepairOrderStatus;
  comment: string;
};

interface TecnoFixOrderStatusProps {
  userName: string;
  orders: StatusOrder[];
  selectedOrder: StatusOrder | null;
  logs: OrderLogEntry[];
  loadingOrders: boolean;
  loadingLogs: boolean;
  submitting: boolean;
  error: string | null;
  result: OrderStatusUpdate | null;
  onRefresh: () => void;
  onSelectOrder: (order: StatusOrder) => void;
  onSubmit: (orderId: number, status: RepairOrderStatus, comment: string) => void;
  onNavigate: (section: string) => void;
  onLogout: () => void;
}

const STATUS_LABELS: Record<RepairOrderStatus, string> = {
  RECEIVED: "Recibida",
  IN_DIAGNOSIS: "En diagnóstico",
  QUOTED: "Presupuestada",
  IN_REPAIR: "En reparación",
  READY_FOR_PICKUP: "Lista para retiro",
  DELIVERED: "Entregada",
  REJECTED: "Rechazada",
};

const statusLabel = (status: RepairOrderStatus): string => STATUS_LABELS[status] ?? status;

// Explica por qué una orden no tiene transiciones aquí: cada una tiene su propio flujo.
const lockedReason = (status: RepairOrderStatus): string => {
  switch (status) {
    case "DELIVERED":
      return "La orden ya fue entregada y no puede modificarse.";
    case "READY_FOR_PICKUP":
    case "REJECTED":
      return "La entrega del equipo se registra en «Entregas».";
    case "QUOTED":
      return "La aprobación o el rechazo del presupuesto los realiza el cliente.";
    default:
      return "El diagnóstico y el presupuesto se registran en «Diagnóstico».";
  }
};

const formatDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("es-CL", { day: "2-digit", month: "short", year: "numeric" });
};

const formatDateTime = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("es-CL", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

// ORD-004: el técnico avanza el estado de una orden y revisa su bitácora.
const TecnoFixOrderStatus: FC<TecnoFixOrderStatusProps> = ({
  userName,
  orders,
  selectedOrder,
  logs,
  loadingOrders,
  loadingLogs,
  submitting,
  error,
  result,
  onRefresh,
  onSelectOrder,
  onSubmit,
  onNavigate,
  onLogout,
}) => {
  const [search, setSearch] = useState<string>("");
  const [targetStatus, setTargetStatus] = useState<RepairOrderStatus | "">("");
  const [comment, setComment] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingUpdate | null>(null);
  const [logsExpanded, setLogsExpanded] = useState<boolean>(false);

  const allowedNextStatuses = selectedOrder?.allowedNextStatuses ?? [];

  useEffect(() => {
    setTargetStatus(selectedOrder?.allowedNextStatuses?.[0] ?? "");
    setComment("");
    setFormError(null);
    setPending(null);
    setLogsExpanded(false);
  }, [selectedOrder?.orderId, selectedOrder?.status, selectedOrder?.allowedNextStatuses]);

  useEffect(() => {
    if (!logsExpanded) return;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setLogsExpanded(false);
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [logsExpanded]);

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return orders;

    return orders.filter((order) =>
      [order.orderNumber, order.clientName, order.equipmentType, order.brandModel, statusLabel(order.status)]
        .join(" ")
        .toLowerCase()
        .includes(query)
    );
  }, [orders, search]);

  const summaryCards = [
    { label: "Órdenes", value: orders.length, hint: "en el taller" },
    {
      label: "En reparación",
      value: orders.filter((order) => order.status === "IN_REPAIR").length,
      hint: "pueden pasar a lista para retiro",
    },
    {
      label: "Listas para retiro",
      value: orders.filter((order) => order.status === "READY_FOR_PICKUP").length,
      hint: "cliente notificado",
    },
    {
      label: "Entregadas",
      value: orders.filter((order) => order.status === "DELIVERED").length,
      hint: "órdenes cerradas",
    },
  ];

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!selectedOrder) return;

    if (!targetStatus) {
      setFormError("Seleccione el nuevo estado de la orden");
      return;
    }

    if (!comment.trim()) {
      setFormError("Debe ingresar un comentario del avance");
      return;
    }

    setFormError(null);
    setPending({ order: selectedOrder, status: targetStatus, comment: comment.trim() });
  };

  const handleConfirm = (): void => {
    if (!pending || submitting) return;
    const update = pending;
    setPending(null);
    onSubmit(update.order.orderId, update.status, update.comment);
  };

  return (
    <DashboardLayout
      active="Estado de órdenes"
      role="Técnico"
      userName={userName}
      onNavigate={onNavigate}
      onLogout={onLogout}
      navigationDisabled={submitting}
      className="tf-orderStatus"
    >
      <ConfirmDialog
        open={pending !== null}
        message={
          pending && (
            <>
              ¿Está seguro de cambiar la orden <strong>#{pending.order.orderNumber}</strong> de{" "}
              <strong>{statusLabel(pending.order.status)}</strong> a <strong>{statusLabel(pending.status)}</strong>?
              {pending.status === "READY_FOR_PICKUP" &&
                " Se enviará al cliente un correo con la bitácora del equipo en PDF."}
            </>
          )
        }
        confirmLabel="Sí, actualizar estado"
        onConfirm={handleConfirm}
        onCancel={() => setPending(null)}
      />

      <section className="tf-hero">
        <div>
          <h1 className="tf-title">Actualizar estado de la orden</h1>
          <p className="tf-subtitle">
            Avanza el estado de las órdenes de reparación y registra el comentario del avance. Cada cambio
            queda en la bitácora.
          </p>
        </div>
        <button
          className="tf-button tf-buttonPrimary"
          type="button"
          onClick={onRefresh}
          disabled={loadingOrders || submitting}
          title="Volver a cargar las órdenes"
        >
          {loadingOrders ? "Actualizando..." : "Actualizar"}
        </button>
      </section>

      <section className="tf-cardGrid" aria-label="Resumen de órdenes del taller">
        {summaryCards.map((card, index) => (
          <article className={`tf-card ${index === 0 ? "is-featured" : ""}`} key={card.label}>
            <div className="tf-cardTop">
              <span className="tf-cardLabel">{card.label}</span>
            </div>
            <strong className="tf-cardValue">{card.value}</strong>
            <span className="tf-cardHint">{card.hint}</span>
          </article>
        ))}
      </section>

      {error && (
        <div className="tf-alert tf-alertError" role="alert">
          {error}
        </div>
      )}

      {result && (
        <div className="tf-alert tf-alertSuccess" role="status">
          <strong>{result.message}</strong>
          {result.pdfFileName && (
            <div className="tf-notice">
              <span>{result.clientNotified ? "Cliente notificado." : "No se pudo notificar al cliente."}</span>
              {result.notificationDetail && <span>{result.notificationDetail}</span>}
              <span>PDF: {result.pdfFileName}</span>
            </div>
          )}
        </div>
      )}

      <section className="tf-orderStatusGrid">
        <article className="tf-panel">
          <header className="tf-panelHeader">
            <div>
              <h2>Órdenes del taller</h2>
              <p>Selecciona una orden para actualizar su estado y revisar su bitácora.</p>
            </div>
            <span className="tf-count" aria-label={`${orders.length} órdenes`}>
              {orders.length}
            </span>
          </header>

          <label className="tf-search tf-orderStatusSearch">
            <span aria-hidden="true">🔍</span>
            <input
              type="search"
              aria-label="Buscar órdenes por número, cliente o estado"
              placeholder="Buscar por orden, cliente o estado"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>

          <div className="tf-tableWrap">
            {loadingOrders && orders.length === 0 ? (
              <div className="tf-empty">
                <span className="tf-spinner" aria-hidden="true" />
                Cargando órdenes...
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="tf-empty">
                {orders.length === 0 ? "No hay órdenes registradas." : "No se encontraron órdenes con ese criterio."}
              </div>
            ) : (
              <table className="tf-table">
                <thead>
                  <tr>
                    <th>Orden</th>
                    <th>Cliente</th>
                    <th>Equipo</th>
                    <th>Estado</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((order) => {
                    const isSelected = selectedOrder?.orderId === order.orderId;
                    const hasTransitions = order.allowedNextStatuses.length > 0;

                    return (
                      <tr key={order.orderId} className={isSelected ? "is-selected" : ""}>
                        <td>
                          <span className="tf-orderId">#{order.orderNumber}</span>
                          <div className="tf-device">{formatDate(order.receivedAt)}</div>
                        </td>
                        <td className="tf-cellClient" title={order.clientName}>
                          {order.clientName || "—"}
                        </td>
                        <td className="tf-cellEquipment">
                          <strong>{order.equipmentType}</strong>
                          <div className="tf-device">{order.brandModel}</div>
                        </td>
                        <td>
                          <RepairOrderStatusBadge status={order.status} />
                        </td>
                        <td>
                          <button
                            className="tf-button tf-buttonGhost tf-buttonSmall"
                            type="button"
                            onClick={() => onSelectOrder(order)}
                            disabled={submitting || isSelected}
                            title={hasTransitions ? "Actualizar el estado de la orden" : "Ver la bitácora de la orden"}
                          >
                            {isSelected ? "Seleccionada" : hasTransitions ? "Actualizar" : "Ver bitácora"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </article>

        <div className="tf-statusSide">
          <article className="tf-panel">
            {selectedOrder ? (
              <form className="tf-form" onSubmit={handleSubmit} noValidate>
                <header className="tf-formHeader">
                  <div>
                    <span className="tf-formEyebrow">Orden #{selectedOrder.orderNumber}</span>
                    <h2>Actualizar estado</h2>
                    <p>
                      {selectedOrder.clientName || "Cliente"} · {selectedOrder.equipmentType} {selectedOrder.brandModel}
                    </p>
                  </div>
                  <RepairOrderStatusBadge status={selectedOrder.status} />
                </header>

                <div className="tf-orderSummary">
                  <div>
                    <span>Cliente</span>
                    <strong>{selectedOrder.clientName || "—"}</strong>
                  </div>
                  <div>
                    <span>Fecha de recepción</span>
                    <strong>{formatDate(selectedOrder.receivedAt)}</strong>
                  </div>
                </div>

                {allowedNextStatuses.length > 0 ? (
                  <>
                    <div className="tf-field">
                      <label htmlFor="targetStatus">
                        Nuevo estado <span aria-hidden="true">*</span>
                      </label>
                      <select
                        id="targetStatus"
                        className="tf-select"
                        value={targetStatus}
                        onChange={(event) => {
                          setTargetStatus(event.target.value as RepairOrderStatus);
                          setFormError(null);
                        }}
                        disabled={submitting}
                        required
                      >
                        {allowedNextStatuses.map((status) => (
                          <option key={status} value={status}>
                            {statusLabel(status)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="tf-field">
                      <label htmlFor="statusComment">
                        Comentario del avance <span aria-hidden="true">*</span>
                      </label>
                      <textarea
                        id="statusComment"
                        className="tf-textarea"
                        placeholder="Describe el avance realizado en la orden..."
                        value={comment}
                        onChange={(event) => {
                          setComment(event.target.value);
                          setFormError(null);
                        }}
                        disabled={submitting}
                        required
                      />
                    </div>

                    {formError && (
                      <div className="tf-formError" role="alert">
                        {formError}
                      </div>
                    )}

                    <div className="tf-formActions">
                      <button className="tf-button tf-buttonPrimary" type="submit" disabled={submitting}>
                        {submitting ? "Actualizando..." : "Actualizar estado"}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="tf-statusLocked">
                    <strong>Sin transiciones disponibles</strong>
                    <p>{lockedReason(selectedOrder.status)}</p>
                  </div>
                )}
              </form>
            ) : (
              <div className="tf-formEmpty">
                <div className="tf-formEmptyIcon" aria-hidden="true">📋</div>
                <h2>Selecciona una orden</h2>
                <p>Elige una orden del listado para actualizar su estado y revisar los eventos registrados en su bitácora.</p>
              </div>
            )}
          </article>

          {logsExpanded && (
            <div className="tf-logsOverlay" onMouseDown={() => setLogsExpanded(false)} aria-hidden="true" />
          )}

          <article className={`tf-panel tf-logsPanel${logsExpanded ? " is-expanded" : ""}`} aria-label="Bitácora de la orden">
            <header className="tf-panelHeader">
              <div>
                <h2>Bitácora</h2>
                <p>
                  {selectedOrder
                    ? `Eventos de la orden #${selectedOrder.orderNumber}`
                    : "Selecciona una orden para ver sus eventos."}
                </p>
              </div>
              {selectedOrder && (
                <div className="tf-logsActions">
                  <span className="tf-count" aria-label={`${logs.length} eventos en la bitácora`}>
                    {logs.length}
                  </span>
                  <button
                    className="tf-button tf-buttonGhost tf-buttonSmall"
                    type="button"
                    onClick={() => setLogsExpanded((expanded) => !expanded)}
                    aria-expanded={logsExpanded}
                    aria-label={logsExpanded ? "Reducir la bitácora" : "Ampliar la bitácora"}
                  >
                    {logsExpanded ? "Reducir" : "Ampliar"}
                  </button>
                </div>
              )}
            </header>

            <div className="tf-logsBody">
              {!selectedOrder ? (
                <div className="tf-empty">Aún no hay una orden seleccionada.</div>
              ) : loadingLogs ? (
                <div className="tf-empty">
                  <span className="tf-spinner" aria-hidden="true" />
                  Cargando bitácora...
                </div>
              ) : logs.length === 0 ? (
                <div className="tf-empty">Esta orden no tiene eventos registrados.</div>
              ) : (
                <ol className="tf-logList">
                  {logs.map((log) => (
                    <li className="tf-logItem" key={log.logId}>
                      <span className="tf-logDot" aria-hidden="true" />
                      <div className="tf-logBody">
                        <div className="tf-logTop">
                          <RepairOrderStatusBadge status={log.status} />
                          <time dateTime={log.createdAt}>{formatDateTime(log.createdAt)}</time>
                        </div>
                        <p className="tf-logComment">{log.comment || "Sin comentario registrado."}</p>
                        <span className="tf-logAuthor">Responsable: {log.responsibleName}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </article>
        </div>
      </section>
    </DashboardLayout>
  );
};

export default TecnoFixOrderStatus;
