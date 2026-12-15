/**
 * Server-side επαλήθευση/εφαρμογή εκπτωτικών κωδικών (coupons), backed από
 * τον πίνακα Supabase `coupons` (βλ. supabase/schema.sql).
 *
 * ΣΗΜΑΝΤΙΚΟ: ο κωδικός επαληθεύεται ΠΑΝΤΑ εδώ, server-side, ποτέ δεν
 * εμπιστευόμαστε ένα ήδη υπολογισμένο discount από τον browser — ακριβώς η
 * ίδια φιλοσοφία με τις τιμές προϊόντων (βλ. AGENTS.md).
 */
import { getSupabaseAdmin } from "./supabase.server";
import { ShopError, ERROR_CODES } from "./errors";
import { logShopError } from "./error-log.store";

export interface ResolvedCoupon {
  code: string;
  type: "percent" | "fixed";
  value: number;
  /** Έτοιμο ποσό έκπτωσης σε ευρώ, ήδη υπολογισμένο πάνω στο δοσμένο subtotal. */
  discount: number;
}

interface CouponRow {
  code: string;
  type: "percent" | "fixed";
  value: number;
  min_spend: number;
  expires_at: string | null;
  max_uses: number | null;
  used_count: number;
  active: boolean;
}

function computeDiscount(row: Pick<CouponRow, "type" | "value">, subtotal: number): number {
  if (row.type === "percent") return Math.round(subtotal * (row.value / 100) * 100) / 100;
  return Math.round(row.value * 100) / 100;
}

/**
 * Βρίσκει και επαληθεύει έναν κωδικό έκπτωσης για το δοσμένο subtotal.
 * Πετάει ShopError (400) με φιλικό μήνυμα αν ο κωδικός δεν υπάρχει, δεν
 * είναι ενεργός, έχει λήξει, έχει εξαντλήσει τις χρήσεις του, ή το subtotal
 * δεν φτάνει το ελάχιστο όριο αγοράς.
 */
export async function resolveCoupon(code: string, subtotal: number): Promise<ResolvedCoupon> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) {
    throw new ShopError({
      domain: "order",
      code: ERROR_CODES.VALIDATION_FAILED,
      message: "Εισάγετε έναν κωδικό έκπτωσης.",
      status: 400,
    });
  }

  const supabase = getSupabaseAdmin();
  const { data: row, error } = await supabase
    .from("coupons")
    .select("code, type, value, min_spend, expires_at, max_uses, used_count, active")
    .ilike("code", normalized)
    .maybeSingle<CouponRow>();

  if (error) {
    logShopError(error, { stage: "resolveCoupon.select", code: normalized });
    throw new ShopError({
      domain: "order",
      code: ERROR_CODES.UNKNOWN,
      message: "Δεν ήταν δυνατός ο έλεγχος του κωδικού έκπτωσης. Δοκιμάστε ξανά.",
      status: 500,
      cause: error,
    });
  }

  const invalid = () =>
    new ShopError({
      domain: "order",
      code: ERROR_CODES.VALIDATION_FAILED,
      message: "Ο κωδικός έκπτωσης δεν είναι έγκυρος.",
      status: 400,
    });

  if (!row || !row.active) throw invalid();
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    throw new ShopError({
      domain: "order",
      code: ERROR_CODES.VALIDATION_FAILED,
      message: "Ο κωδικός έκπτωσης έχει λήξει.",
      status: 400,
    });
  }
  if (row.max_uses !== null && row.used_count >= row.max_uses) {
    throw new ShopError({
      domain: "order",
      code: ERROR_CODES.VALIDATION_FAILED,
      message: "Ο κωδικός έκπτωσης έχει εξαντλήσει τον αριθμό χρήσεών του.",
      status: 400,
    });
  }
  if (subtotal < row.min_spend) {
    throw new ShopError({
      domain: "order",
      code: ERROR_CODES.VALIDATION_FAILED,
      message: `Ο κωδικός ισχύει για παραγγελίες άνω των ${row.min_spend.toFixed(2)} €.`,
      status: 400,
    });
  }

  return {
    code: row.code,
    type: row.type,
    value: row.value,
    discount: computeDiscount(row, subtotal),
  };
}

/**
 * Atomic προσαύξηση χρήσης κωδικού μέσω Postgres function (βλ.
 * increment_coupon_usage στο schema.sql) — αποφεύγει read-then-write race
 * condition γύρω από το max_uses. Best-effort/fail-open: μια αποτυχία εδώ
 * καταγράφεται αλλά ΔΕΝ ακυρώνει την ήδη ολοκληρωμένη παραγγελία — ο
 * πελάτης έχει ήδη πάρει την έκπτωση, το μόνο ρίσκο είναι ο μετρητής χρήσης
 * να μείνει ελαφρώς πίσω σε ακραία περίπτωση αποτυχίας του RPC.
 */
export async function incrementCouponUsage(code: string): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.rpc("increment_coupon_usage", { p_code: code });
    if (error) {
      logShopError(error, { stage: "incrementCouponUsage", code });
    }
  } catch (err) {
    logShopError(err, { stage: "incrementCouponUsage", code });
  }
}
