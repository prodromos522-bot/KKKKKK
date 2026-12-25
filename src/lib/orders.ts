import type { PaymentMethod } from "./pricing";
import type { ShippingMethod } from "./shipping";

const KEY = "servera-orders-v1";

export interface Order {
  number: string;
  date: string;
  name: string;
  email: string;
  phone?: string;
  address: string;
  payment: PaymentMethod;
  shippingMethod?: ShippingMethod;
  total: number;
  items: { id: string; brand: string; name: string; qty: number; price: number }[];
  /** PayPal capture id, present only when the order was paid online. */
  paypalCaptureId?: string;
  /** Order lifecycle status — defaults to pending for older stored orders. */
  status?: string;
  /** Tracking number, once the order ships. */
  trackingNumber?: string;
}

export function loadOrders(): Order[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveOrder(order: Order) {
  localStorage.setItem(KEY, JSON.stringify([order, ...loadOrders()]));
}

export function newOrderNumber() {
  // Timestamp slice μόνο μπορεί να συγκρουστεί σε ταυτόχρονες παραγγελίες
  // (ο πίνακας orders έχει unique constraint στο number) — προσθέτουμε random
  // suffix ώστε δύο παραγγελίες την ίδια στιγμή να μην πάρουν ποτέ τον ίδιο
  // αριθμό.
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return "SV" + Date.now().toString().slice(-8) + random;
}
