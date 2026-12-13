import { useEffect, useMemo, useState } from "react";
import type { FC, FormEvent } from "react";
import { CircleHelp, PackageCheck, Search } from "lucide-react";
import type { DeliveryOrder, RegisterDeliveryRequest } from "../Api/repairOrders";
import { requiredFieldMessage } from "../utils/validation";
import ConfirmDialog from "./ConfirmDialog";
import { DashboardLayout } from "./TecnoFixDashboard";
import type { DashboardRole } from "./TecnoFixDashboard";
import "./TecnoFixDelivery.css";

interface TecnoFixDeliveryProps {
  userName: string;
  role: DashboardRole;
  orders: DeliveryOrder[];
  selectedOrder: DeliveryOrder | null;
  loadingOrders: boolean;
  submitting: boolean;
  error: string | null;
  successMessage: string | null;
  onRefresh: () => void;
  onSelectOrder: (order: DeliveryOrder) => void;
  onSubmit: (orderId: number, values: RegisterDeliveryRequest) => void;
  onCancelSelection: () => void;
  onLogout: () => void;
  onNavigate: (section: string) => void;
}

type FilterMode = "ready" | "all";

const STATUS_META: Record<string, { label: string; bg: string; text: string; dot: string }> = {
  RECEIVED: { label: "Recibida", bg: "#E2E8F0", text: "#334155", dot: "#64748B" },
  IN_DIAGNOSIS: { label: "En diagnóstico", bg: "#FEF3C7", text: "#92400E", dot: "#F59E0B" },
  QUOTED: { label: "Presupuestada", bg: "#DBEAFE", text: "#1D4ED8", dot: "#3B82F6" },
  IN_REPAIR: { label: "En reparación", bg: "#EDE9FE", text: "#6D28D9", dot: "#8B5CF6" },
  READY_FOR_PICKUP: { label: "Lista para retiro", bg: "#D1FAE5", text: "#065F46", dot: "#10B981" },
  DELIVERED: { label: "Entregada", bg: "#DCFCE7", text: "#166534", dot: "#22C55E" },
  REJECTED: { label: "Rechazada", bg: "#FEE2E2", text: "#991B1B", dot: "#EF4444" },
};

const HELP = {
  filter: "Muestre solo órdenes en estado «Lista para retiro» o «Rechazada», o vea todas las órdenes del sistema.",
  pickupName: "Nombre completo de la persona que retira el equipo físicamente.",
  deliveryNotes: "Opcional. Anote detalles relevantes al momento de la entrega, como accesorios devueltos o estado físico.",
} as const;

const MONEY_FORMATTER = new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
  maximumFractionDigits: 0,
});

const isDeliverableStatus = (status: string): boolean =>
  status === "READY_FOR_PICKUP" || status === "REJECTED";

const formatDateTime = (value: string | null): string => {
  if (!value) return "—";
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

// Vista para listar órdenes y registrar entrega de equipos
const TecnoFixDelivery: FC<TecnoFixDeliveryProps> = ({
  userName,
  role,
  orders,
  selectedOrder,
  loadingOrders,
  submitting,
  error,
  successMessage,
  onRefresh,
  onSelectOrder,
  onSubmit,
  onCancelSelection,
  onLogout,
  onNavigate,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("ready");
  const [pickupName, setPickupName] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [invalidPickupName, setInvalidPickupName] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const selectedOrderId = selectedOrder?.orderId ?? null;

  useEffect(() => {
    setPickupName("");
    setDeliveryNotes("");
    setValidationError(null);
    setInvalidPickupName(false);
    setShowConfirm(false);
  }, [selectedOrderId]);

  const readyCount = useMemo(
    () => orders.filter((order) => order.status === "READY_FOR_PICKUP").length,
    [orders]
  );
  const rejectedCount = useMemo(
    () => orders.filter((order) => order.status === "REJECTED").length,
    [orders]
  );
  const deliveredCount = useMemo(
    () => orders.filter((order) => order.status === "DELIVERED").length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return orders.filter((order) => {
      if (filterMode === "ready" && !isDeliverableStatus(order.status)) {
        return false;
      }
      if (!query) return true;
      return [
        String(order.orderNumber),
        order.clientName,
        order.clientRut ?? "",
        order.equipmentType,
        order.brandModel,
      ].some((field) => field.toLowerCase().includes(query));
    });
  }, [orders, filterMode, searchTerm]);

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedOrder) return;

    setValidationError(null);
    setInvalidPickupName(false);

    if (!isDeliverableStatus(selectedOrder.status)) {
      setValidationError("El equipo aún no está listo para retiro");
      return;
    }

    if (!pickupName.trim()) {
      setInvalidPickupName(true);
      setValidationError(requiredFieldMessage("Nombre de quien retira el equipo"));
      return;
    }

    setShowConfirm(true);
  };

  const handleConfirm = () => {
    if (!selectedOrder) return;
    setShowConfirm(false);
    onSubmit(selectedOrder.orderId, {
      pickupName: pickupName.trim(),
      deliveryNotes: deliveryNotes.trim() || undefined,
    });
  };

  const activeError = validationError ?? error;

  const renderTooltip = (text: string) => (
    <span className="tf-deliveryHelp" tabIndex={0} aria-label={text} data-tooltip={text}>
      <CircleHelp size={15} aria-hidden="true" />
    </span>
  );

  return (
    <DashboardLayout
      active="Entregas"
      role={role}
      userName={userName}
      onNavigate={onNavigate}
      onLogout={onLogout}
      navigationDisabled={submitting}
      className="tf-delivery"
    >
      <ConfirmDialog
        open={showConfirm}
        message={
          selectedOrder ? (
            <>
              ¿Está seguro de registrar la entrega de la orden <strong>#{selectedOrder.orderNumber}</strong> a{" "}
              <strong>{pickupName.trim()}</strong>?
            </>
          ) : null
        }
        confirmLabel="Sí, registrar entrega"
        onConfirm={handleConfirm}
        onCancel={() => setShowConfirm(false)}
      />

      <header className="tf-topbar">
        <label className="tf-search" aria-label="Buscar orden para entrega">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Buscar por orden, cliente, RUT o equipo"
            disabled={loadingOrders || submitting}
          />
        </label>

        <div className="tf-userBox">
          <div className="tf-avatar">{userName.charAt(0).toUpperCase()}</div>
          <div>
            <div className="tf-userName">{userName}</div>
            <div className="tf-userRole">{role}</div>
          </div>
        </div>
      </header>

      <section className="tf-hero">
        <div>
          <h1 className="tf-title">Entrega de equipos</h1>
          <p className="tf-subtitle">
            Seleccione una orden en estado «Lista para retiro» o «Rechazada» para registrar su entrega al cliente.
          </p>
        </div>

        <div className="tf-deliveryControls">
          <div className="tf-deliveryFilter">
            <select
              className="tf-input"
              aria-label="Filtrar órdenes para entrega"
              value={filterMode}
              onChange={(event) => setFilterMode(event.target.value as FilterMode)}
              disabled={loadingOrders || submitting}
            >
              <option value="ready">Listas para retiro y rechazadas</option>
              <option value="all">Todas las órdenes</option>
            </select>
            {renderTooltip(HELP.filter)}
          </div>

          <button
            type="button"
            className="tf-button"
            onClick={onRefresh}
            disabled={loadingOrders || submitting}
          >
            {loadingOrders ? "Cargando..." : "Actualizar"}
          </button>
        </div>
      </section>

      <section className="tf-cardGrid" aria-label="Resumen de entregas">
        <article className="tf-card is-featured">
          <div className="tf-cardTop">
            <span className="tf-cardLabel">Listas para retiro</span>
            <span className="tf-cardIcon" aria-hidden="true">
              <PackageCheck size={14} />
            </span>
          </div>
          <strong className="tf-cardValue">{readyCount}</strong>
          <span className="tf-cardHint">Disponibles para entrega</span>
        </article>

        <article className="tf-card">
          <div className="tf-cardTop">
            <span className="tf-cardLabel">Rechazadas por retirar</span>
            <span className="tf-cardIcon" aria-hidden="true">!</span>
          </div>
          <strong className="tf-cardValue">{rejectedCount}</strong>
          <span className="tf-cardHint">Retiro sin reparar</span>
        </article>

        <article className="tf-card">
          <div className="tf-cardTop">
            <span className="tf-cardLabel">Entregadas</span>
            <span className="tf-cardIcon" aria-hidden="true">▣</span>
          </div>
          <strong className="tf-cardValue">{deliveredCount}</strong>
          <span className="tf-cardHint">Historial completado</span>
        </article>
      </section>

      {activeError && (
        <div className="tf-deliveryAlert tf-deliveryAlertError" role="alert">
          {activeError}
        </div>
      )}

      {successMessage && (
        <div className="tf-deliveryAlert tf-deliveryAlertSuccess" role="status">
          {successMessage}
        </div>
      )}

      <div className="tf-deliveryGrid">
        <section className="tf-panel" aria-label="Listado de órdenes">
          <div className="tf-panelHeader">
            <div>
              <h2>Órdenes</h2>
              <p>
                {filterMode === "ready"
                  ? "Órdenes habilitadas para registrar entrega."
                  : "Todas las órdenes registradas en el sistema."}
              </p>
            </div>
            <span className="tf-deliveryCount">{filteredOrders.length}</span>
          </div>

          <div className="tf-tableWrap">
            {loadingOrders ? (
              <div className="tf-empty">Cargando órdenes...</div>
            ) : filteredOrders.length === 0 ? (
              <div className="tf-empty">No hay órdenes que coincidan con el filtro seleccionado.</div>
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
                    const deliverable = isDeliverableStatus(order.status);
                    return (
                      <tr key={order.orderId} className={isSelected ? "is-selected" : undefined}>
                        <td>
                          <span className="tf-orderId">#{order.orderNumber}</span>
                          <div className="tf-device">{formatDateTime(order.receivedAt)}</div>
                        </td>
                        <td className="tf-cellWrap">
                          <strong>{order.clientName}</strong>
                          {order.clientRut && <div className="tf-device">RUT {order.clientRut}</div>}
                        </td>
                        <td className="tf-cellWrap">
                          <strong>{order.equipmentType}</strong>
                          <div className="tf-device">{order.brandModel}</div>
                        </td>
                        <td>
                          <StatusBadge status={order.status} />
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`tf-button tf-buttonSmall ${
                              isSelected ? "tf-buttonPrimary" : deliverable ? "tf-buttonGhost" : ""
                            }`}
                            onClick={() => onSelectOrder(order)}
                            disabled={submitting}
                          >
                            {order.status === "DELIVERED"
                              ? "Ver detalle"
                              : isSelected
                                ? "Seleccionada"
                                : "Registrar entrega"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section className="tf-panel tf-deliveryFormPanel" aria-label="Formulario de entrega">
          {!selectedOrder ? (
            <div className="tf-deliveryEmpty">
              <div className="tf-deliveryEmptyIcon">
                <PackageCheck size={26} aria-hidden="true" />
              </div>
              <h2>Seleccione una orden</h2>
              <p>
                Haga clic en «Registrar entrega» en una orden con estado «Lista para retiro» o «Rechazada» para completar
                los datos de entrega.
              </p>
            </div>
          ) : selectedOrder.status === "DELIVERED" ? (
            <div className="tf-deliveryForm">
              <div className="tf-deliveryFormHeader">
                <div>
                  <span className="tf-deliveryEyebrow">Orden #{selectedOrder.orderNumber}</span>
                  <h2>Entrega registrada</h2>
                </div>
                <StatusBadge status={selectedOrder.status} />
              </div>

              <div className="tf-deliverySummary">
                <div>
                  <span>Cliente</span>
                  <strong>{selectedOrder.clientName}</strong>
                </div>
                <div>
                  <span>Equipo</span>
                  <strong>
                    {selectedOrder.equipmentType} — {selectedOrder.brandModel}
                  </strong>
                </div>
                <div>
                  <span>Retirado por</span>
                  <strong>{selectedOrder.pickupName || "—"}</strong>
                </div>
                <div>
                  <span>Fecha y hora de entrega</span>
                  <strong>{formatDateTime(selectedOrder.deliveredAt)}</strong>
                </div>
                <div className="tf-deliverySummaryWide">
                  <span>Observaciones</span>
                  <strong>{selectedOrder.deliveryNotes || "Sin observaciones"}</strong>
                </div>
              </div>

              <div className="tf-deliveryActions">
                <button type="button" className="tf-button" onClick={onCancelSelection}>
                  Cerrar
                </button>
              </div>
            </div>
          ) : (
            <form className="tf-deliveryForm" onSubmit={handleFormSubmit} noValidate>
              <div className="tf-deliveryFormHeader">
                <div>
                  <span className="tf-deliveryEyebrow">Orden #{selectedOrder.orderNumber}</span>
                  <h2>Registrar entrega</h2>
                  <p>Al confirmar, la orden pasará a estado «Entregada».</p>
                </div>
                <StatusBadge status={selectedOrder.status} />
              </div>

              <div className="tf-deliverySummary">
                <div>
                  <span>Cliente</span>
                  <strong>{selectedOrder.clientName}</strong>
                </div>
                <div>
                  <span>Equipo</span>
                  <strong>
                    {selectedOrder.equipmentType} — {selectedOrder.brandModel}
                  </strong>
                </div>
                <div>
                  <span>Accesorios</span>
                  <strong>{selectedOrder.accessories || "Ninguno"}</strong>
                </div>
                <div>
                  <span>Total presupuesto</span>
                  <strong>
                    {selectedOrder.status === "REJECTED"
                      ? "Presupuesto rechazado"
                      : MONEY_FORMATTER.format(selectedOrder.totalCost)}
                  </strong>
                </div>
              </div>

              <div className="tf-deliveryField">
                <div className="tf-deliveryLabelRow">
                  <label htmlFor="delivery-pickupName">
                    Nombre de quien retira el equipo <span className="tf-deliveryRequired">*</span>
                  </label>
                  {renderTooltip(HELP.pickupName)}
                </div>
                <input
                  id="delivery-pickupName"
                  className="tf-input"
                  type="text"
                  value={pickupName}
                  onChange={(event) => {
                    setPickupName(event.target.value);
                    if (invalidPickupName) setInvalidPickupName(false);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="Ej.: María González"
                  disabled={submitting}
                  aria-invalid={invalidPickupName}
                />
              </div>

              <div className="tf-deliveryField">
                <div className="tf-deliveryLabelRow">
                  <label htmlFor="delivery-notes">
                    Observaciones <span className="tf-deliveryOptional">(opcional)</span>
                  </label>
                  {renderTooltip(HELP.deliveryNotes)}
                </div>
                <textarea
                  id="delivery-notes"
                  className="tf-deliveryTextarea"
                  value={deliveryNotes}
                  onChange={(event) => setDeliveryNotes(event.target.value)}
                  placeholder="Ej.: Equipo entregado con cargador original"
                  disabled={submitting}
                />
              </div>

              <div className="tf-deliveryActions">
                <button
                  type="button"
                  className="tf-button"
                  onClick={onCancelSelection}
                  disabled={submitting}
                >
                  Cancelar
                </button>
                <button type="submit" className="tf-button tf-buttonPrimary" disabled={submitting}>
                  {submitting ? "Registrando entrega..." : "Registrar entrega"}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
};

export default TecnoFixDelivery;
