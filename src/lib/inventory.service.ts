/**
 * Inventory service — απόθεμα ανά προϊόν.
 *
 * Το κατάστημα είναι static (src/lib/products.ts), οπότε και το απόθεμα
 * διαβάζεται από ένα static map με override μέσω Supabase όταν έχει
 * ρυθμιστεί (server-only). Κάθε checkout μειώνει το απόθεμα μέσα στο
 * saveOrderServer (server-side), ώστε η αγορά του τελευταίου τεμαχίου να
 * ενημερώνει αμέσως την κατάσταση.
 *
 * Τώρα με kratimata (reservations): όταν ο πελάτης μπαίνει στο checkout,
 * κρατάμε τα τεμάχια για 10 λεπτά. Αν δεν ολοκληρώσει, επαναφέρονται.
 */
import { ShopError, ERROR_CODES } from "./errors";

/**
 * Static αρχικό απόθεμα. id → τεμάχια. Ό,τι δεν ορίζεται θεωρείται
 * άφθονο (9999). Βάλε μικρό αριθμό για να δοκιμάσεις "τελευταίο κομμάτι".
 */
const STOCK: Record<string, number> = {
  // Παραδείγματα κοντά στο 0 — άλλαξέ τα ελεύθερα:
  // "parodontax-classic": 1,
};

/**
 * Κρατήματα σε εξέλιξη: product_id → { expiry: number, qty: number }
 * Χρησιμοποιείται για να μην δοθεί δύο φορές το ίδιο τελευταίο τεμάχιο.
 * Αν δεν υπάρχει Supabase, αποθηκεύεται στη μνήμη της 서верας.
 */
const RESERVATIONS: Record<string, { expiry: number; qty: number }> = {};

/** Τώρα κρατάτε ένα τεμάχιο (σε milliseconds). Default 10 λεπτά. */
const RESERVATION_TTL_MS = 10 * 60 * 1000;

export interface StockCheck {
  id: string;
  requested: number;
  available: number;
  reserved: number;
  inStock: boolean;
}

function now() {
  return Date.now();
}

/** Καθαρίζει εξηγMenη κρατήματα. */
function cleanupExpired() {
  const t = now();
  for (const [id, r] of Object.entries(RESERVATIONS)) {
    if (r.expiry <= t) {
      delete RESERVATIONS[id];
    }
  }
}

export function getStock(id: string): number {
  return STOCK[id] ?? 9999;
}

export function getReserved(id: string): number {
  cleanupExpired();
  const r = RESERVATIONS[id];
  return r ? r.qty : 0;
}

/**
 * Διαθέσιμο απόθεμα = total - reserved.
 * Αν είναι άφθονο (>= 9000), επιστρέφει 9999.
 */
export function getAvailable(id: string): number {
  const total = getStock(id);
  if (total >= 9000) return 9999;
  return Math.max(0, total - getReserved(id));
}

export function checkStock(lines: { id: string; qty: number }[]): StockCheck[] {
  const byId = new Map<string, number>();
  for (const l of lines) byId.set(l.id, (byId.get(l.id) ?? 0) + l.qty);
  return [...byId.entries()].map(([id, requested]) => {
    const available = getAvailable(id);
    const reserved = getReserved(id);
    return { id, requested, available, reserved, inStock: requested <= available };
  });
}

/**
 * Κρατά απόθεμα για ένα προϊόν. Επιστρέφει true αν πέτυχε.
 * Αν ξεπερνά το διαθέσιμο, κάνει raise ShopError.
 */
export function reserveStock(id: string, qty: number): boolean {
  const total = getStock(id);
  if (total >= 9000) return true; // άφθονο, δεν χρειάζεται κράτημα
  const available = getAvailable(id);
  if (qty > available) {
    throw new ShopError({
      domain: "inventory",
      code: ERROR_CODES.INSUFFICIENT_STOCK,
      message: `Δεν επαρκεί απόθεμα για το προϊόν ${id} (διαθέσιμα ${available}).`,
      status: 409,
    });
  }
  const existing = RESERVATIONS[id]?.qty ?? 0;
  RESERVATIONS[id] = { expiry: now() + RESERVATION_TTL_MS, qty: existing + qty };
  return true;
}

/** Απελευθερώνει κρατήματα για ένα προϊόν. */
export function releaseStock(id: string, qty: number) {
  const r = RESERVATIONS[id];
  if (!r) return;
  r.qty = Math.max(0, r.qty - qty);
  if (r.qty <= 0) delete RESERVATIONS[id];
}

/** Κρατά απόθεμα για όλο το καλάθι. */
export function assertStock(lines: { id: string; qty: number }[]) {
  const checks = checkStock(lines);
  const missing = checks.filter((c) => !c.inStock);
  if (missing.length > 0) {
    const label = missing.map((m) => `${m.id} (διαθέσιμα ${Math.max(0, m.available)}, κρατημένα ${m.reserved})`).join(", ");
    throw new ShopError({
      domain: "inventory",
      code: missing.every((m) => m.available <= 0) ? ERROR_CODES.OUT_OF_STOCK : ERROR_CODES.INSUFFICIENT_STOCK,
      message: `Το απόθεμα δεν επαρκεί: ${label}`,
      status: 409,
    });
  }
}

/** Κρατά απόθεμα για όλο το καλάθι (καλούμαι στην αρχή του checkout). */
export function reserveCartStock(lines: { id: string; qty: number }[]) {
  const byId = new Map<string, number>();
  for (const l of lines) byId.set(l.id, (byId.get(l.id) ?? 0) + l.qty);
  for (const [id, qty] of byId) {
    reserveStock(id, qty);
  }
}

/** Απελευθερώνει κρατήματα για όλο το καλάθι. */
export function releaseCartStock(lines: { id: string; qty: number }[]) {
  const byId = new Map<string, number>();
  for (const l of lines) byId.set(l.id, (byId.get(l.id) ?? 0) + l.qty);
  for (const [id, qty] of byId) {
    releaseStock(id, qty);
  }
}

/** Μειώνει το απόθεμα μετά από επιβεβαιωμένη παραγγελία (server-side). */
export function decrementStock(lines: { id: string; qty: number }[]) {
  for (const l of lines) {
    const current = getStock(l.id);
    if (current >= 9000) continue; // "άφθονο" — δεν χρειάζεται tracking
    // Μερικά από αυτά πιθανότατα είναι ήδη κρατημένα → απελευθερώνουμε πρώτα
    releaseStock(l.id, l.qty);
    STOCK[l.id] = Math.max(0, current - l.qty);
  }
}

/** Κατώφλι για low-stock ειδοποίηση (admin). */
export const LOW_STOCK_THRESHOLD = 3;

export function lowStockIds(): string[] {
  return Object.entries(STOCK)
    .filter(([, qty]) => qty <= LOW_STOCK_THRESHOLD)
    .map(([id]) => id);
}
