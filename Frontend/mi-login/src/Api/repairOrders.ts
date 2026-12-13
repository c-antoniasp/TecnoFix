import { apiFetch } from "./client";

export interface OrderClient {
  id: string;
  name: string;
  email: string;
  rut: string | null;
}

export interface RegisterRepairOrderRequest {
  clientId: string;
  equipmentTypeId: string;
  brandModel: string;
  serialNumber?: string;
  faultDescription: string;
  accessories?: string;
}

export interface RegisterRepairOrderResponse {
  orderNumber: number;
  status: string;
  receivedAt: string;
  message: string;
}

export interface DeliveryOrder {
  orderId: number;
  orderNumber: number;
  clientName: string;
  clientRut: string | null;
  equipmentType: string;
  brandModel: string;
  serialNumber: string | null;
  accessories: string | null;
  status: string;
  totalCost: number;
  receivedAt: string;
  deliveredAt: string | null;
  pickupName: string | null;
  deliveryNotes: string | null;
}

export interface RegisterDeliveryRequest {
  pickupName: string;
  deliveryNotes?: string;
}

export interface RegisterDeliveryResponse {
  orderNumber: number;
  status: string;
  pickupName: string;
  deliveryNotes: string | null;
  deliveredAt: string;
  message: string;
}

// Clientes que se pueden seleccionar al registrar una orden (ORD-001).
export function getOrderClients(): Promise<OrderClient[]> {
  return apiFetch<OrderClient[]>("/repair-orders/clients");
}

export function registerRepairOrder(request: RegisterRepairOrderRequest): Promise<RegisterRepairOrderResponse> {
  return apiFetch<RegisterRepairOrderResponse>("/repair-orders", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

// Llamadas a la API para entregas de equipos
export function getOrdersForDelivery(): Promise<DeliveryOrder[]> {
  return apiFetch<DeliveryOrder[]>("/repair-orders/deliveries");
}

export function registerOrderDelivery(
  orderId: number,
  request: RegisterDeliveryRequest
): Promise<RegisterDeliveryResponse> {
  return apiFetch<RegisterDeliveryResponse>(`/repair-orders/${orderId}/delivery`, {
    method: "POST",
    body: JSON.stringify(request),
  });
}
