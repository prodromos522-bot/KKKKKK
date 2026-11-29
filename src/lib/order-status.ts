/**
 * Order lifecycle — σαφείς καταστάσεις παραγγελίας.
 *
 * pending → paid → processing → shipped → delivered
 *                ↘ cancelled          refunded
 *
 * Οι server functions ενημερώνουν το status βάσει του τι έγινε (πληρωμή,
 * αποστολή, επιστροφή) και η admin σελίδα αλλάζει το status χειροκίνητα.
 */
import { ShopError, ERROR_CODES } from "./errors";

export const ORDER_STATUSES = [
  "pending",
  "paid",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Σε εκκρεμότητα",
  paid: "Πληρώθηκε",
  processing: "Σε επεξεργασία",
  shipped: "Απεστάλη",
  delivered: "Παραδόθηκε",
  cancelled: "Ακυρώθηκε",
  refunded: "Επιστροφή χρημάτων",
};

/** Ποια μεταβάσεις επιτρέπονται από κάθε κατάσταση. */
const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["paid", "cancelled"],
  paid: ["processing", "refunded", "cancelled"],
  processing: ["shipped", "refunded", "cancelled"],
  shipped: ["delivered", "refunded"],
  delivered: ["refunded"],
  cancelled: [],
  refunded: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: OrderStatus, to: OrderStatus) {
  if (!canTransition(from, to)) {
    throw new ShopError({
      domain: "order",
      code: ERROR_CODES.ORDER_INVALID_STATE,
      message: `Δεν επιτρέπεται μετάβαση από "${STATUS_LABELS[from]}" σε "${STATUS_LABELS[to]}".`,
      status: 409,
    });
  }
}

/** Η κατάσταση που αποδίδεται με το ηλεκτρονικό payment capture. */
export const STATUS_AFTER_PAYMENT: OrderStatus = "paid";

/** Η αρχική κατάσταση (π.χ. αντικαταβολή/τραπεζική: πληρωμή εκκρεμεί). */
export const STATUS_INITIAL: OrderStatus = "pending";

/** Έγκυρη κατάσταση από string (admin input). */
export function parseStatus(value: unknown): OrderStatus {
  if (typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value)) {
    return value as OrderStatus;
  }
  throw new ShopError({
    domain: "order",
    code: ERROR_CODES.ORDER_INVALID_STATE,
    message: "Άγνωστη κατάσταση παραγγελίας.",
    status: 400,
  });
}
