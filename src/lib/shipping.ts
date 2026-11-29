/**
 * Shipping service — μέθοδοι αποστολής και υπολογισμός κόστους.
 * Κανένα κόστος δεν γίνεται αποδεκτό από το browser: υπολογίζεται εδώ (server-side logic)
 * και χρησιμοποιείται από το pricing.ts / checkout.
 */
export type ShippingMethod = "standard" | "express";

export interface ShippingOption {
  id: ShippingMethod;
  label: string;
  note: string;
  cost: number;
}

export const FREE_SHIPPING_THRESHOLD = 65;

export const SHIPPING_OPTIONS: ShippingOption[] = [
  {
    id: "standard",
    label: "Τυπική Αποστολή",
    note: "3-5 εργάσιμες ημέρες",
    cost: 3.9,
  },
  {
    id: "express",
    label: "Εκφραστική Αποστολή",
    note: "1-2 εργάσιμες ημέρες",
    cost: 7.9,
  },
];

export function shippingCost(method: ShippingMethod, subtotal: number): number {
  if (subtotal <= 0) return 0;
  const option = SHIPPING_OPTIONS.find((o) => o.id === method);
  const cost = option?.cost ?? 0;
  if (subtotal > FREE_SHIPPING_THRESHOLD) return 0;
  return Math.round(cost * 100) / 100;
}

export function getShippingOption(id: string): ShippingOption | undefined {
  return SHIPPING_OPTIONS.find((o) => o.id === id);
}