/**
 * Πραγματικό, server-side απόθεμα — backed από τον πίνακα Supabase
 * `inventory` (ο ίδιος πίνακας που ήδη διαβάζει/γράφει το admin panel μέσω
 * `inventory.functions.ts`).
 *
 * Πριν, το "απόθεμα" ζούσε σε απλά JS objects μέσα στο `inventory.service.ts`:
 * - Όταν καλούνταν από το checkout.tsx (browser), ήταν τελείως τοπικό στο
 *   tab του κάθε επισκέπτη — μηδενικό πραγματικό νόημα, μηδενιζόταν σε κάθε
 *   reload.
 * - Όταν καλούνταν server-side (μέσα στο saveOrderServer), ζούσε στη μνήμη
 *   της τρέχουσας Node διεργασίας — χανόταν σε κάθε restart/deploy, και δεν
 *   ήταν καν ο ΙΔΙΟΣ πίνακας με αυτόν που έβλεπε/επεξεργαζόταν το admin.
 *
 * Αυτό το module είναι η μία πηγή αλήθειας και για τα δύο: το ίδιο
 * `inventory` table που φαίνεται στο /admin.
 *
 * ΠΡΟΣΟΧΗ (τίμια σημείωση περιορισμού): τα reserve/release/decrement εδώ
 * κάνουν read-then-write (όχι atomic SQL increment), άρα σε ακραία
 * ταυτόχρονη κίνηση (πολλοί πελάτες, ίδιο προϊόν, ίδιο δευτερόλεπτο) υπάρχει
 * μικρό περιθώριο race condition. Είναι όμως ήδη ουσιωδώς καλύτερο από πριν
 * (persistent, κοινό για όλους, συνδεδεμένο με το πραγματικό admin view).
 * Για πλήρη ατομικότητα θα χρειαζόταν ένα Postgres function/RPC με
 * `UPDATE ... SET reserved = reserved + $1` — πιθανό επόμενο βήμα.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "./supabase.server";
import { ShopError, ERROR_CODES } from "./errors";
import { logShopError } from "./error-log.store";

/**
 * Γυρνάει τον Supabase client, ή null αν δεν είναι ρυθμισμένος ακόμα
 * (λείπουν SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY). Το `getSupabaseAdmin()`
 * πετάει exception σε αυτή την περίπτωση — fail-open εδώ ώστε το
 * checkout/admin να συνεχίζουν να δουλεύουν (χωρίς stock tracking) πριν
 * ρυθμιστεί η Supabase, ίδια φιλοσοφία με το υπόλοιπο project (βλ. AGENTS.md).
 */
function tryGetSupabase(): SupabaseClient | null {
  try {
    return getSupabaseAdmin();
  } catch (err) {
    logShopError(err, { stage: "inventory.store.tryGetSupabase" });
    return null;
  }
}

export interface StockCheck {
  id: string;
  requested: number;
  available: number;
  reserved: number;
  inStock: boolean;
}

interface Row {
  stock: number;
  reserved: number;
  lowStockThreshold: number;
}

/** Προϊόντα χωρίς γραμμή στο `inventory` table θεωρούνται άφθονα (9999) — ίδια σύμβαση με πριν. */
const UNLIMITED: Row = { stock: 9999, reserved: 0, lowStockThreshold: 3 };

export const LOW_STOCK_THRESHOLD = 3;

/** Ίδιο TTL με το παλιό in-memory μοντέλο: ένα κράτημα "λήγει" μετά από 10 λεπτά. */
const RESERVATION_TTL_MS = 10 * 60 * 1000;

function byIds(lines: { id: string; qty: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.id, (m.get(l.id) ?? 0) + l.qty);
  return m;
}

async function fetchRows(ids: string[]): Promise<Record<string, Row>> {
  const map: Record<string, Row> = {};
  for (const id of ids) map[id] = { ...UNLIMITED };
  if (ids.length === 0) return map;

  const supabase = tryGetSupabase();
  if (!supabase) return map; // Supabase μη ρυθμισμένο — fail-open σε "άφθονο"
  const { data, error } = await supabase
    .from("inventory")
    .select("product_id, stock, reserved, low_stock_threshold, reserved_at")
    .in("product_id", ids);
  if (error) {
    // Supabase μη διαθέσιμο/σφάλμα δικτύου: fail-open σε "άφθονο" ώστε να μη
    // μπλοκάρεται ολόκληρο το checkout — ίδια φιλοσοφία με το υπόλοιπο project
    // (βλ. AGENTS.md: η Supabase εγγραφή παραγγελίας είναι non-blocking).
    logShopError(error, { stage: "inventory.store.fetchRows" });
    return map;
  }
  const now = Date.now();
  for (const row of data ?? []) {
    let reserved = Number(row.reserved);
    // Ληγμένο κράτημα (TTL) — δεν το εμπιστευόμαστε πια σαν "κρατημένο".
    // Προσεγγιστικό μοντέλο (ίδιο με το παλιό in-memory): ένα combined
    // reserved+reserved_at ανά προϊόν, όχι ανά μεμονωμένη κράτηση.
    const reservedAt = row.reserved_at ? new Date(row.reserved_at as string).getTime() : 0;
    if (reserved > 0 && now - reservedAt > RESERVATION_TTL_MS) {
      reserved = 0;
    }
    map[row.product_id as string] = {
      stock: Number(row.stock),
      reserved,
      lowStockThreshold: Number(row.low_stock_threshold),
    };
  }
  return map;
}

function available(row: Row): number {
  if (row.stock >= 9000) return 9999;
  return Math.max(0, row.stock - row.reserved);
}

/** Effective (TTL-aware) reserved count straight from the DB row — 0 if the reservation expired. */
function effectiveReserved(reserved: number, reservedAt: string | null): number {
  if (reserved <= 0) return 0;
  const reservedAtMs = reservedAt ? new Date(reservedAt).getTime() : 0;
  return Date.now() - reservedAtMs > RESERVATION_TTL_MS ? 0 : reserved;
}

export async function checkStockDb(lines: { id: string; qty: number }[]): Promise<StockCheck[]> {
  const qtyById = byIds(lines);
  const rows = await fetchRows([...qtyById.keys()]);
  return [...qtyById.entries()].map(([id, requested]) => {
    const row = rows[id] ?? UNLIMITED;
    const avail = available(row);
    return { id, requested, available: avail, reserved: row.reserved, inStock: requested <= avail };
  });
}

export async function assertStockDb(lines: { id: string; qty: number }[]) {
  const checks = await checkStockDb(lines);
  const missing = checks.filter((c) => !c.inStock);
  if (missing.length > 0) {
    const label = missing
      .map((m) => `${m.id} (διαθέσιμα ${Math.max(0, m.available)}, κρατημένα ${m.reserved})`)
      .join(", ");
    throw new ShopError({
      domain: "inventory",
      code: missing.every((m) => m.available <= 0)
        ? ERROR_CODES.OUT_OF_STOCK
        : ERROR_CODES.INSUFFICIENT_STOCK,
      message: `Το απόθεμα δεν επαρκεί: ${label}`,
      status: 409,
    });
  }
}

/** Κράτημα αποθέματος (reserved += qty) για όσα προϊόντα έχουν γραμμή στο inventory table. */
export async function reserveCartStockDb(lines: { id: string; qty: number }[]) {
  const qtyById = byIds(lines);
  await assertStockDb(lines);
  const supabase = tryGetSupabase();
  if (!supabase) return; // Supabase μη ρυθμισμένο — τίποτα να κρατηθεί
  for (const [id, qty] of qtyById) {
    const { data: row } = await supabase
      .from("inventory")
      .select("reserved, reserved_at")
      .eq("product_id", id)
      .maybeSingle();
    if (!row) continue; // άφθονο προϊόν, τίποτα να κρατηθεί
    const current = effectiveReserved(Number(row.reserved), row.reserved_at as string | null);
    const { error } = await supabase
      .from("inventory")
      .update({ reserved: current + qty, reserved_at: new Date().toISOString() })
      .eq("product_id", id);
    if (error) logShopError(error, { stage: "reserveCartStockDb", id });
  }
}

/** Απελευθέρωση κρατήματος (reserved -= qty, ποτέ κάτω από 0). */
export async function releaseCartStockDb(lines: { id: string; qty: number }[]) {
  const qtyById = byIds(lines);
  const supabase = tryGetSupabase();
  if (!supabase) return;
  for (const [id, qty] of qtyById) {
    const { data: row } = await supabase
      .from("inventory")
      .select("reserved, reserved_at")
      .eq("product_id", id)
      .maybeSingle();
    if (!row) continue;
    const current = effectiveReserved(Number(row.reserved), row.reserved_at as string | null);
    const { error } = await supabase
      .from("inventory")
      .update({ reserved: Math.max(0, current - qty) })
      .eq("product_id", id);
    if (error) logShopError(error, { stage: "releaseCartStockDb", id });
  }
}

/**
 * Μετά από επιβεβαιωμένη παραγγελία: μειώνει το stock και απελευθερώνει το
 * αντίστοιχο reserved (ήταν ήδη κρατημένο από το reserveCartStockDb στο
 * checkout).
 */
export async function decrementStockDb(lines: { id: string; qty: number }[]) {
  const qtyById = byIds(lines);
  const supabase = tryGetSupabase();
  if (!supabase) return;
  for (const [id, qty] of qtyById) {
    const { data: row } = await supabase
      .from("inventory")
      .select("stock, reserved, reserved_at")
      .eq("product_id", id)
      .maybeSingle();
    if (!row) continue; // άφθονο προϊόν — δεν χρειάζεται tracking
    const current = effectiveReserved(Number(row.reserved), row.reserved_at as string | null);
    const { error } = await supabase
      .from("inventory")
      .update({
        stock: Math.max(0, Number(row.stock) - qty),
        reserved: Math.max(0, current - qty),
        updated_at: new Date().toISOString(),
      })
      .eq("product_id", id);
    if (error) logShopError(error, { stage: "decrementStockDb", id });
  }
}

/** Ids με χαμηλό απόθεμα (για low-stock ειδοποίηση admin). */
export async function lowStockIdsDb(): Promise<string[]> {
  const supabase = tryGetSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("inventory")
    .select("product_id, stock, low_stock_threshold");
  if (error || !data) {
    if (error) logShopError(error, { stage: "lowStockIdsDb" });
    return [];
  }
  return data
    .filter((row) => Number(row.stock) <= Number(row.low_stock_threshold))
    .map((row) => row.product_id as string);
}
