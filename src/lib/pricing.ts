import { shippingCost, FREE_SHIPPING_THRESHOLD, type ShippingMethod } from "./shipping";

export type PaymentMethod =
  "card" | "paypal" | "applepay" | "googlepay" | "klarna" | "iris" | "bank";

export interface Line {
  price: number;
  qty: number;
}

export function subtotalOf(lines: Line[]): number {
  return round(lines.reduce((sum, l) => sum + l.price * l.qty, 0));
}

export function computeTotals(
  lines: Line[],
  payment: PaymentMethod = "card",
  shippingMethod: ShippingMethod = "standard",
) {
  const subtotal = subtotalOf(lines);
  const shipping = shippingCost(shippingMethod, subtotal);
  const total = round(subtotal + shipping);
  const remainingForFree =
    subtotal > FREE_SHIPPING_THRESHOLD ? 0 : round(FREE_SHIPPING_THRESHOLD - subtotal + 0.01);
  return { subtotal, shipping, total, remainingForFree };
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}

export function formatPrice(n: number): string {
  return n.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}
