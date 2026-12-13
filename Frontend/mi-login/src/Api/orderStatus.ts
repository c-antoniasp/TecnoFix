import { apiFetch } from "./client";
import type { RepairOrderStatus } from "./repairOrders";

// ORD-004: actualizar el estado de las órdenes (solo técnicos).
export interface StatusOrder {
  orderId: number;
  orderNumber: number;
  clientId: string;
  clientName: string;
  equipmentType: string;
  brandModel: string;
  status: RepairOrderStatus;
  receivedAt: string;
  allowedNextStatuses: RepairOrderStatus[];
}

export interface OrderLogEntry {
  logId: string;
  orderId: number;
  userId: string;
  responsibleName: string;
  status: RepairOrderStatus;
  comment: string | null;
  createdAt: string;
}

export interface OrderStatusUpdate {
  message: string;
  status: RepairOrderStatus;
  clientNotified: boolean;
  notificationChannel: string | null;
  notificationDetail: string | null;
  pdfFileName: string | null;
}

export function getStatusOrders(): Promise<StatusOrder[]> {
  return apiFetch<StatusOrder[]>("/technician/orders");
}

export function getOrderLogs(orderId: number): Promise<OrderLogEntry[]> {
  return apiFetch<OrderLogEntry[]>(`/technician/orders/${orderId}/logs`);
}

export function updateOrderStatus(orderId: number, status: RepairOrderStatus, comment: string): Promise<OrderStatusUpdate> {
  return apiFetch<OrderStatusUpdate>(`/technician/orders/${orderId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, comment }),
  });
}
