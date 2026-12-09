import { useEffect, useMemo, useState } from "react";
import type { FC, FormEvent } from "react";
import TecnoFixGear from "./TecnoFixGear";
import ConfirmDialog from "./ConfirmDialog";
// @ts-ignore
import "./TecnoFixDashboard.css";
// @ts-ignore
import "./TecnoFixDiagnosis.css";
// @ts-ignore
import "./TecnoFixOrderStatus.css";

export type OrderStatusName =
  | "RECEIVED"
  | "IN_DIAGNOSIS"
  | "QUOTED"
  | "IN_REPAIR"
  | "READY_FOR_PICKUP"
  | "DELIVERED"
  | "REJECTED";

export interface StatusOrder {
  orderId: number;
  orderNumber: number;
  clientId: number;
  clientName: string;
  equipmentType: string;
  brandModel: string;
  status: OrderStatusName;
  receivedAt: string;
  allowedNextStatuses: string[];
}

export interface OrderLog {
  logId: number;
  orderId: number;
  userId: number;
  responsibleName: string;
  status: string;
  comment: string | null;
  createdAt: string;
}

export interface StatusNotification {
  clientNotified: boolean;
  channel?: string | null;
  detail?: string | null;
  pdfFileName?: string | null;
}

type PendingUpdate = {
  order: StatusOrder;
  status: string;
  comment: string;
};

interface TecnoFixOrderStatusProps {
  userName?: string;
  orders: StatusOrder[];
  selectedOrder: StatusOrder | null;
  logs: OrderLog[];
  loadingOrders: boolean;
  loadingLogs: boolean;
  submitting: boolean;
  error: string | null;
  successMessage: string | null;
  notification: StatusNotification | null;
  onRefresh: () => void;
  onSelectOrder: (order: StatusOrder) => void;
  onSubmit: (orderId: number, status: string, comment: string) => void;
  onLogout: () => void;
  onNavigateToDiagnosis: () => void;
}

const STATUS_META: Record<
  string,
  { label: string; bg: string; text: string; dot: string }
> = {
  RECEIVED: { label: "Recibida", bg: "#E2E8F0", text: "#334155", dot: "#64748B" },
  IN_DIAGNOSIS: { label: "En diagnóstico", bg: "#FEF3C7", text: "#92400E", dot: "#F59E0B" },
  QUOTED: { label: "Presupuestada", bg: "#DBEAFE", text: "#1D4ED8", dot: "#3B82F6" },
  IN_REPAIR: { label: "En reparación", bg: "#EDE9FE", text: "#6D28D9", dot: "#8B5CF6" },
  READY_FOR_PICKUP: { label: "Lista para retiro", bg: "#D1FAE5", text: "#065F46", dot: "#10B981" },
  DELIVERED: { label: "Entregada", bg: "#DCFCE7", text: "#166534", dot: "#22C55E" },
  REJECTED: { label: "Rechazada", bg: "#FEE2E2", text: "#991B1B", dot: "#EF4444" },
};

const statusLabel = (status: string): string =>
  STATUS_META[status]?.label ?? status;

const formatDate = (value: string): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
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

const StatusBadge: FC<{ status: string }> = ({ status }) => {
  const meta = STATUS_META[status] ?? STATUS_META.RECEIVED;

  return (
    <span className="tf-status" style={{ background: meta.bg, color: meta.text }}>
      <span className="tf-statusDot" style={{ background: meta.dot }} />
      {meta.label}
    </span>
  );
};

const UserIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width={18}
    height={18}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="8" r={4} />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </svg>
);

const TecnoFixOrderStatus: FC<TecnoFixOrderStatusProps> = ({
  userName,
  orders,
  selectedOrder,
  logs,
  loadingOrders,
  loadingLogs,
  submitting,
  error,
  successMessage,
  notification,
  onRefresh,
  onSelectOrder,
  onSubmit,
  onLogout,
  onNavigateToDiagnosis,
}) => {
  const [search, setSearch] = useState<string>("");
  const [targetStatus, setTargetStatus] = useState<string>("");
  const [comment, setComment] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingUpdate | null>(null);
  const [logsExpanded, setLogsExpanded] = useState<boolean>(false);

  const displayName = userName?.trim() || "Técnico";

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

    return orders.filter((order) => {
      const text = [
        order.orderNumber,
        order.clientName,
        order.equipmentType,
        order.brandModel,
        statusLabel(order.status),
      ]
        .join(" ")
        .toLowerCase();

      return text.includes(query);
    });
  }, [orders, search]);

  const inWorkshopCount = orders.filter((order) =>
    ["RECEIVED", "IN_DIAGNOSIS", "IN_REPAIR"].includes(order.status)
  ).length;
  const readyCount = orders.filter(
    (order) => order.status === "READY_FOR_PICKUP"
  ).length;
  const deliveredCount = orders.filter(
    (order) => order.status === "DELIVERED"
  ).length;

  const summaryCards = [
    {
      label: "Órdenes",
      value: orders.length,
      hint: "en el taller",
      icon: "🧾",
    },
    {
      label: "En proceso",
      value: inWorkshopCount,
      hint: "recibidas o en reparación",
      icon: "🛠️",
    },
    {
      label: "Listas para retiro",
      value: readyCount,
      hint: "cliente notificado",
      icon: "📬",
    },
    {
      label: "Entregadas",
      value: deliveredCount,
      hint: "órdenes cerradas",
      icon: "✅",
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
    setPending({
      order: selectedOrder,
      status: targetStatus,
      comment: comment.trim(),
    });
  };

  const handleConfirm = (): void => {
    if (!pending) return;

    const update = pending;
    setPending(null);
    onSubmit(update.order.orderId, update.status, update.comment);
  };

  return (
    <div className="tf-dashboard tf-orderStatus">
      {pending && (
        <ConfirmDialog
          title="Confirmar actualización de estado"
          message={
            <>
              ¿Confirmas cambiar la orden{" "}
              <strong>#{pending.order.orderNumber}</strong> de{" "}
              <strong>{statusLabel(pending.order.status)}</strong> a{" "}
              <strong>{statusLabel(pending.status)}</strong>?
              {pending.status === "READY_FOR_PICKUP" && (
                <>
                  {" "}
                  Se enviará al cliente un correo con la bitácora del equipo en
                  PDF.
                </>
              )}
            </>
          }
          confirmLabel="Sí, actualizar estado"
          onConfirm={handleConfirm}
          onCancel={() => setPending(null)}
        />
      )}

      <div className="tf-shell">
        <aside className="tf-sidebar">
          <div className="tf-brand">
            <div className="tf-brandIcon" aria-hidden="true">
              <TecnoFixGear size={26} color="#082F49" />
            </div>
            <div>
              <div className="tf-brandTitle">TecnoFix</div>
              <div className="tf-brandText">Gestión de reparaciones</div>
            </div>
          </div>

          <nav
            className="tf-navGroup"
            aria-label="Navegación del panel de órdenes"
          >
            <div className="tf-navLabel">Menú</div>
            <button
              className="tf-navButton"
              type="button"
              onClick={onNavigateToDiagnosis}
              disabled={submitting}
              title="Volver al panel de diagnóstico"
            >
              <span className="tf-navIcon" aria-hidden="true">🩺</span>
              Diagnóstico
            </button>
            <button
              className="tf-navButton is-active"
              type="button"
              aria-current="page"
            >
              <span className="tf-navIcon" aria-hidden="true">📋</span>
              Actualizar estado
            </button>
            <button
              className="tf-navButton"
              type="button"
              onClick={onRefresh}
              disabled={loadingOrders || submitting}
              title="Volver a cargar las órdenes"
            >
              <span className="tf-navIcon" aria-hidden="true">↻</span>
              Actualizar
            </button>
          </nav>

          <div className="tf-sidebarFooter">
            <div className="tf-footerIcon" aria-hidden="true">
              <UserIcon />
            </div>
            <div className="tf-footerIdentity">
              <strong>{displayName}</strong>
              <span>Técnico</span>
            </div>
            <div className="tf-footerActions">
              <button
                className="tf-button tf-buttonSmall"
                type="button"
                onClick={onLogout}
                title="Cerrar sesión"
              >
                Cerrar sesión
              </button>
            </div>
          </div>
        </aside>

        <main className="tf-page">
          <div className="tf-canvas">
            <section className="tf-topbar">
              <label className="tf-search">
                <span aria-hidden="true">🔍</span>
                <input
                  type="search"
                  aria-label="Buscar órdenes por número, cliente o estado"
                  placeholder="Buscar por orden, cliente o estado"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>

              <div className="tf-userBox">
                <div className="tf-avatar">{displayName.charAt(0).toUpperCase()}</div>
                <div>
                  <div className="tf-userName">{displayName}</div>
                  <div className="tf-userRole">Técnico</div>
                </div>
              </div>
            </section>

            <section className="tf-hero">
              <div>
                <h1 className="tf-title">Actualizar estado de la orden</h1>
                <p className="tf-subtitle">
                  Avanza el estado de las órdenes de reparación y registra el
                  comentario del avance. Cada cambio queda en la bitácora.
                </p>
              </div>
              <button
                className="tf-button tf-buttonPrimary"
                type="button"
                onClick={onRefresh}
                disabled={loadingOrders || submitting}
              >
                {loadingOrders ? "Actualizando..." : "Actualizar"}
              </button>
            </section>

            <section
              className="tf-cardGrid"
              aria-label="Resumen de órdenes del taller"
            >
              {summaryCards.map((card, index) => (
                <article
                  className={`tf-card ${index === 0 ? "is-featured" : ""}`}
                  key={card.label}
                >
                  <div className="tf-cardTop">
                    <span className="tf-cardLabel">{card.label}</span>
                    <span className="tf-cardIcon" aria-hidden="true">{card.icon}</span>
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

            {successMessage && (
              <div className="tf-alert tf-alertSuccess" role="status">
                <strong>{successMessage}</strong>
                {notification && (
                  <div className="tf-notice">
                    <span>
                      {notification.clientNotified
                        ? "Cliente notificado."
                        : "Aviso guardado para envío."}
                      {notification.channel === "OUTBOX"
                        ? " El SMTP no está configurado."
                        : ""}
                    </span>
                    {notification.detail && <span>{notification.detail}</span>}
                    {notification.pdfFileName && (
                      <span>PDF: {notification.pdfFileName}</span>
                    )}
                  </div>
                )}
              </div>
            )}

            <section className="tf-orderStatusGrid">
              <article className="tf-panel">
                <header className="tf-panelHeader">
                  <div>
                    <h2>Órdenes del taller</h2>
                    <p>
                      Selecciona una orden para actualizar su estado y revisar su
                      bitácora.
                    </p>
                  </div>
                  <span
                    className="tf-count"
                    aria-label={`${orders.length} órdenes`}
                  >
                    {orders.length}
                  </span>
                </header>

                <div className="tf-tableWrap">
                  {loadingOrders ? (
                    <div className="tf-empty">
                      <span className="tf-spinner" aria-hidden="true" />
                      Cargando órdenes...
                    </div>
                  ) : filteredOrders.length === 0 ? (
                    <div className="tf-empty">
                      {orders.length === 0
                        ? "No hay órdenes registradas."
                        : "No se encontraron órdenes con ese criterio."}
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
                          const isSelected =
                            selectedOrder?.orderId === order.orderId;
                          const hasTransitions =
                            order.allowedNextStatuses.length > 0;

                          return (
                            <tr
                              key={order.orderId}
                              className={isSelected ? "is-selected" : ""}
                            >
                              <td>
                                <span className="tf-orderId">
                                  #{order.orderNumber}
                                </span>
                                <div className="tf-device">
                                  {formatDate(order.receivedAt)}
                                </div>
                              </td>
                              <td className="tf-cellClient" title={order.clientName}>
                                {order.clientName || "—"}
                              </td>
                              <td className="tf-cellEquipment">
                                <strong>{order.equipmentType}</strong>
                                <div className="tf-device">{order.brandModel}</div>
                              </td>
                              <td>
                                <StatusBadge status={order.status} />
                              </td>
                              <td>
                                <button
                                  className="tf-button tf-buttonGhost tf-buttonSmall"
                                  type="button"
                                  onClick={() => onSelectOrder(order)}
                                  disabled={submitting || isSelected}
                                  title={
                                    hasTransitions
                                      ? "Actualizar el estado de la orden"
                                      : "Ver la bitácora de la orden"
                                  }
                                >
                                  {isSelected
                                    ? "Seleccionada"
                                    : hasTransitions
                                      ? "Actualizar"
                                      : "Ver bitácora"}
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
                          <span className="tf-formEyebrow">
                            Orden #{selectedOrder.orderNumber}
                          </span>
                          <h2>Actualizar estado</h2>
                          <p>
                            {selectedOrder.clientName || "Cliente"} ·{" "}
                            {selectedOrder.equipmentType}{" "}
                            {selectedOrder.brandModel}
                          </p>
                        </div>
                        <StatusBadge status={selectedOrder.status} />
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
                                setTargetStatus(event.target.value);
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
                              Comentario del avance{" "}
                              <span aria-hidden="true">*</span>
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
                            <button
                              className="tf-button tf-buttonPrimary"
                              type="submit"
                              disabled={submitting}
                            >
                              {submitting
                                ? "Actualizando..."
                                : "Actualizar estado"}
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="tf-statusLocked">
                          <strong>Sin transiciones disponibles</strong>
                          <p>
                            {selectedOrder.status === "DELIVERED"
                              ? "La orden ya fue entregada y no puede modificarse."
                              : "La aprobación o el rechazo del presupuesto los realiza el cliente."}
                          </p>
                        </div>
                      )}
                    </form>
                  ) : (
                    <div className="tf-formEmpty">
                      <div className="tf-formEmptyIcon" aria-hidden="true">📋</div>
                      <h2>Selecciona una orden</h2>
                      <p>
                        Elige una orden del listado para actualizar su estado y
                        revisar los eventos registrados en su bitácora.
                      </p>
                    </div>
                  )}
                </article>

                {logsExpanded && (
                  <div
                    className="tf-logsOverlay"
                    onMouseDown={() => setLogsExpanded(false)}
                    aria-hidden="true"
                  />
                )}

                <article
                  className={`tf-panel tf-logsPanel${logsExpanded ? " is-expanded" : ""}`}
                  aria-label="Bitácora de la orden"
                >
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
                        <span
                          className="tf-count"
                          aria-label={`${logs.length} eventos en la bitácora`}
                        >
                          {logs.length}
                        </span>
                        <button
                          className="tf-button tf-buttonGhost tf-buttonSmall"
                          type="button"
                          onClick={() => setLogsExpanded((expanded) => !expanded)}
                          aria-expanded={logsExpanded}
                          aria-label={
                            logsExpanded
                              ? "Reducir la bitácora"
                              : "Ampliar la bitácora"
                          }
                        >
                          {logsExpanded ? "Reducir" : "Ampliar"}
                        </button>
                      </div>
                    )}
                  </header>

                  <div className="tf-logsBody">
                    {!selectedOrder ? (
                      <div className="tf-empty">
                        Aún no hay una orden seleccionada.
                      </div>
                    ) : loadingLogs ? (
                      <div className="tf-empty">
                        <span className="tf-spinner" aria-hidden="true" />
                        Cargando bitácora...
                      </div>
                    ) : logs.length === 0 ? (
                      <div className="tf-empty">
                        Esta orden no tiene eventos registrados.
                      </div>
                    ) : (
                      <ol className="tf-logList">
                        {logs.map((log) => (
                          <li className="tf-logItem" key={log.logId}>
                            <span
                              className="tf-logDot"
                              style={{
                                background:
                                  STATUS_META[log.status]?.dot ?? "#94A3B8",
                              }}
                              aria-hidden="true"
                            />
                            <div className="tf-logBody">
                              <div className="tf-logTop">
                                <StatusBadge status={log.status} />
                                <time dateTime={log.createdAt}>
                                  {formatDateTime(log.createdAt)}
                                </time>
                              </div>
                              <p className="tf-logComment">
                                {log.comment || "Sin comentario registrado."}
                              </p>
                              <span className="tf-logAuthor">
                                Responsable: {log.responsibleName}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </article>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
};

export default TecnoFixOrderStatus;
