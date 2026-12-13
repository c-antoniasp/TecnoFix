import { apiDownload, apiFetch } from "./client";
import type { RepairOrderStatus } from "./repairOrders";

// Estadísticas de órdenes (ADM-002). Ambas rutas exigen rol ADMIN.
export interface StatusCount {
  status: RepairOrderStatus;
  label: string;
  count: number;
}

export interface TechnicianCount {
  technicianId: string | null;
  technicianName: string;
  count: number;
}

export interface OrderStatistics {
  startDate: string;
  endDate: string;
  totalOrders: number;
  ordersByStatus: StatusCount[];
  ordersByTechnician: TechnicianCount[];
  approvedBudgets: number;
  rejectedBudgets: number;
  deliveredOrders: number;
  averageAttentionDays: number | null;
  totalBilled: number;
}

// Fechas en formato yyyy-MM-dd, tal como las entrega <input type="date">.
function rangeQuery(startDate: string, endDate: string): string {
  return new URLSearchParams({ startDate, endDate }).toString();
}

export function getOrderStatistics(startDate: string, endDate: string, signal?: AbortSignal): Promise<OrderStatistics> {
  return apiFetch<OrderStatistics>(`/statistics/orders?${rangeQuery(startDate, endDate)}`, { signal });
}

export async function downloadOrderStatisticsPdf(startDate: string, endDate: string): Promise<void> {
  const { blob, fileName } = await apiDownload(`/statistics/orders/pdf?${rangeQuery(startDate, endDate)}`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName ?? `estadisticas_${startDate}_${endDate}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
