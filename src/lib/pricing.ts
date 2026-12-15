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
  // Έτοιμο, ήδη υπολογισμένο ποσό έκπτωσης σε ευρώ (όχι ποσοστό) — ο
  // υπολογισμός ποσοστό/σταθερό ποσό ΚΑΙ η επαλήθευση του ίδιου του κωδικού
  // (λήξη, min_spend, max_uses) γίνονται στο coupons.store.ts, server-side.
  // Εδώ μόνο εφαρμόζεται, clamped ώστε να μην ξεπερνά ποτέ το υποσύνολο ή να
  // γίνεται αρνητικό — ακόμα κι αν φτάσει εδώ ένα λάθος/χειραγωγημένο ποσό.
  discount: number = 0,
) {
  const subtotal = subtotalOf(lines);
  // Η δωρεάν αποστολή κρίνεται πάνω στο ΠΡΑΓΜΑΤΙΚΟ υποσύνολο καλαθιού, πριν
  // την έκπτωση — ένας κωδικός έκπτωσης δεν πρέπει να αφαιρεί αναδρομικά
  // δωρεάν αποστολή που είχε ήδη κερδηθεί με βάση τα πραγματικά προϊόντα.
  const shipping = shippingCost(shippingMethod, subtotal);
  const safeDiscount = Math.max(0, Math.min(round(discount), subtotal));
  const total = round(subtotal - safeDiscount + shipping);
  // Το +0.01 ΔΕΝ είναι τυχαίο: η δωρεάν αποστολή απαιτεί subtotal > threshold
  // (αυστηρή ανισότητα, ίδια με του shippingCost). Στα ακριβώς
  // FREE_SHIPPING_THRESHOLD€ η αποστολή ΔΕΝ είναι ακόμα δωρεάν, άρα πρέπει να
  // δείξουμε "απομένουν 0.01€" και όχι "0€" (που θα υπονοούσε ότι ήδη
  // κερδήθηκε η δωρεάν αποστολή). Αν η σύγκριση αλλάξει ποτέ σε >=, αυτό το
  // +0.01 πρέπει να αφαιρεθεί μαζί της.
  const remainingForFree =
    subtotal > FREE_SHIPPING_THRESHOLD ? 0 : round(FREE_SHIPPING_THRESHOLD - subtotal + 0.01);
  return { subtotal, shipping, discount: safeDiscount, total, remainingForFree };
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}

export function formatPrice(n: number): string {
  return n.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}
