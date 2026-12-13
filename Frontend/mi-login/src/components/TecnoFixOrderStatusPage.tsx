import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../Api/client";
import { getOrderLogs, getStatusOrders, updateOrderStatus } from "../Api/orderStatus";
import type { OrderLogEntry, OrderStatusUpdate, StatusOrder } from "../Api/orderStatus";
import type { RepairOrderStatus } from "../Api/repairOrders";
import TecnoFixOrderStatus from "./TecnoFixOrderStatus";

interface TecnoFixOrderStatusPageProps {
  userName: string;
  onNavigate: (section: string) => void;
  onLogout: () => void;
  onSessionExpired: (message: string) => void;
}

// ORD-004: conecta la actualización de estado con el backend (sesión por cookie).
export default function TecnoFixOrderStatusPage({ userName, onNavigate, onLogout, onSessionExpired }: TecnoFixOrderStatusPageProps) {
  const [orders, setOrders] = useState<StatusOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<StatusOrder | null>(null);
  const [logs, setLogs] = useState<OrderLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OrderStatusUpdate | null>(null);

  // Devuelve el mensaje a mostrar, o null si la sesión expiró y ya se volvió al login.
  const toMessage = useCallback((err: unknown): string | null => {
    if (err instanceof ApiError && err.status === 401) {
      onSessionExpired("Su sesión expiró. Inicie sesión nuevamente.");
      return null;
    }
    if (err instanceof ApiError && err.status === 403) return "No tiene permisos para realizar esta acción.";
    return err instanceof Error ? err.message : "No se pudo conectar con el servidor";
  }, [onSessionExpired]);

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const nextOrders = await getStatusOrders();
      setOrders(nextOrders);
      // Tras un cambio, la orden seleccionada trae sus nuevas transiciones permitidas.
      setSelectedOrder((current) =>
        current ? nextOrders.find((order) => order.orderId === current.orderId) ?? null : null
      );
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setOrdersLoading(false);
    }
  }, [toMessage]);

  const loadLogs = useCallback(async (orderId: number) => {
    setLogsLoading(true);
    setLogs([]);
    try {
      setLogs(await getOrderLogs(orderId));
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setLogsLoading(false);
    }
  }, [toMessage]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleRefresh = () => {
    setError(null);
    setResult(null);
    void loadOrders();
  };

  const handleSelectOrder = (order: StatusOrder) => {
    if (submitting) return;
    setError(null);
    setResult(null);
    setSelectedOrder(order);
    void loadLogs(order.orderId);
  };

  const handleSubmit = async (orderId: number, status: RepairOrderStatus, comment: string) => {
    setSubmitting(true);
    setError(null);
    setResult(null);
    try {
      setResult(await updateOrderStatus(orderId, status, comment));
      await Promise.all([loadOrders(), loadLogs(orderId)]);
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <TecnoFixOrderStatus
      userName={userName}
      orders={orders}
      selectedOrder={selectedOrder}
      logs={logs}
      loadingOrders={ordersLoading}
      loadingLogs={logsLoading}
      submitting={submitting}
      error={error}
      result={result}
      onRefresh={handleRefresh}
      onSelectOrder={handleSelectOrder}
      onSubmit={handleSubmit}
      onNavigate={onNavigate}
      onLogout={onLogout}
    />
  );
}
