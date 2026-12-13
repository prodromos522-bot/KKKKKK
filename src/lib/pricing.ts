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
  // Δεν υπάρχουν σήμερα χρεώσεις ανά μέθοδο πληρωμής (π.χ. προμήθεια κάρτας).
  // Το όρισμα μένει στο signature σκόπιμα, ώστε τα call sites να μην αλλάξουν
  // όταν προστεθούν τέτοιες χρεώσεις στο μέλλον — δεν προσθέτουμε τυχαία ποσά τώρα.
  payment: PaymentMethod = "card",
  shippingMethod: ShippingMethod = "standard",
) {
  const subtotal = subtotalOf(lines);
  const shipping = shippingCost(shippingMethod, subtotal);
  const total = round(subtotal + shipping);
  // Το +0.01 ΔΕΝ είναι τυχαίο: η δωρεάν αποστολή απαιτεί subtotal > threshold
  // (αυστηρή ανισότητα, ίδια με του shippingCost). Στα ακριβώς
  // FREE_SHIPPING_THRESHOLD€ η αποστολή ΔΕΝ είναι ακόμα δωρεάν, άρα πρέπει να
  // δείξουμε "απομένουν 0.01€" και όχι "0€" (που θα υπονοούσε ότι ήδη
  // κερδήθηκε η δωρεάν αποστολή). Αν η σύγκριση αλλάξει ποτέ σε >=, αυτό το
  // +0.01 πρέπει να αφαιρεθεί μαζί της.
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
