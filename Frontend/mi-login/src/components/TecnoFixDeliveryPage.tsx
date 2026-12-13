import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../Api/client";
import { getOrdersForDelivery, registerOrderDelivery } from "../Api/repairOrders";
import type { DeliveryOrder, RegisterDeliveryRequest } from "../Api/repairOrders";
import type { DashboardRole } from "./TecnoFixDashboard";
import TecnoFixDelivery from "./TecnoFixDelivery";

interface TecnoFixDeliveryPageProps {
  userName: string;
  role: DashboardRole;
  onNavigate: (section: string) => void;
  onLogout: () => void;
  onSessionExpired: (message: string) => void;
}

// Coordinación entre la vista de entregas y la API
export default function TecnoFixDeliveryPage({
  userName,
  role,
  onNavigate,
  onLogout,
  onSessionExpired,
}: TecnoFixDeliveryPageProps) {
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<DeliveryOrder | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const toMessage = useCallback((err: unknown): string | null => {
    if (err instanceof ApiError && err.status === 401) {
      onSessionExpired("Su sesión expiró. Inicie sesión nuevamente.");
      return null;
    }
    if (err instanceof ApiError && err.status === 403) {
      return "No tiene permisos para realizar esta acción.";
    }
    return err instanceof Error ? err.message : "No se pudo conectar con el servidor";
  }, [onSessionExpired]);

  const loadOrders = useCallback(async () => {
    setLoadingOrders(true);
    setError(null);
    try {
      const nextOrders = await getOrdersForDelivery();
      setOrders(nextOrders);
      setSelectedOrder((current) =>
        current ? nextOrders.find((order) => order.orderId === current.orderId) ?? null : null
      );
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setLoadingOrders(false);
    }
  }, [toMessage]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleSelectOrder = (order: DeliveryOrder) => {
    if (submitting) return;
    setError(null);
    setSuccessMessage(null);
    if (order.status !== "READY_FOR_PICKUP" && order.status !== "REJECTED" && order.status !== "DELIVERED") {
      setSelectedOrder(null);
      setError("El equipo aún no está listo para retiro");
      return;
    }
    setSelectedOrder(order);
  };

  const handleRegisterDelivery = async (orderId: number, values: RegisterDeliveryRequest) => {
    setSubmitting(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const result = await registerOrderDelivery(orderId, values);
      setSuccessMessage(result.message);
      setOrders((prev) =>
        prev.map((item) =>
          item.orderId === orderId
            ? {
                ...item,
                status: result.status,
                pickupName: result.pickupName,
                deliveryNotes: result.deliveryNotes,
                deliveredAt: result.deliveredAt,
              }
            : item
        )
      );
      setSelectedOrder(null);
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <TecnoFixDelivery
      userName={userName}
      role={role}
      orders={orders}
      selectedOrder={selectedOrder}
      loadingOrders={loadingOrders}
      submitting={submitting}
      error={error}
      successMessage={successMessage}
      onRefresh={loadOrders}
      onSelectOrder={handleSelectOrder}
      onSubmit={handleRegisterDelivery}
      onCancelSelection={() => {
        setSelectedOrder(null);
        setError(null);
      }}
      onLogout={onLogout}
      onNavigate={onNavigate}
    />
  );
}
