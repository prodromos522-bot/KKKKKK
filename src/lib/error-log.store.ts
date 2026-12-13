/**
 * Durable error logging πάνω από το `logShopError` του errors.ts.
 *
 * Το errors.ts ΔΕΝ μπορεί να πάρει απευθείας import από supabase.server: το
 * errors.ts εισάγεται απευθείας από client route components (π.χ. το
 * admin.tsx εισάγει `userFacingMessage` από εκεί), άρα ένα import
 * supabase.server εκεί θα έσπαγε το client build — ακριβώς το ίδιο πρόβλημα
 * που διορθώθηκε δύο φορές νωρίτερα σε αυτό το project για το
 * contact.tsx/notification.service.ts (βλ. contact.functions.ts).
 *
 * Λύση: ένα ξεχωριστό, απομονωμένο module εδώ, που εισάγεται ΜΟΝΟ από
 * αρχεία server-only (π.χ. orders.functions.ts, notification.service.ts) —
 * ποτέ απευθείας από route components. Αυτό εξάγει ένα `logShopError` με
 * το ΙΔΙΟ όνομα/signature με του errors.ts, ώστε τα call sites να αλλάζουν
 * μόνο το import path τους (από "./errors" σε "./error-log.store"), χωρίς
 * καμία αλλαγή στο σώμα τους.
 *
 * Fail-open όπως και το inventory.store.ts: αν η Supabase δεν είναι
 * ρυθμισμένη ή η εγγραφή αποτύχει, δεν πετάμε exception — μόνο console.error.
 */
import { ShopError, toShopError, type ErrorDomain } from "./errors";
import { getSupabaseAdmin } from "./supabase.server";
import type { SupabaseClient } from "@supabase/supabase-js";

function tryGetSupabase(): SupabaseClient | null {
  try {
    return getSupabaseAdmin();
  } catch {
    // Η Supabase δεν είναι ρυθμισμένη — fail-open, το logging συνεχίζει μόνο με console.
    return null;
  }
}

function persistErrorLog(e: ShopError, context?: Record<string, unknown>): void {
  const supabase = tryGetSupabase();
  if (!supabase) return;

  void supabase
    .from("error_logs")
    .insert({
      domain: e.domain as ErrorDomain,
      code: e.code,
      message: e.message,
      context: context ?? null,
    })
    .then(({ error }: { error: { message: string } | null }) => {
      if (error) {
        console.error(
          "[error-log.store] αποτυχία αποθήκευσης error log στη Supabase:",
          error.message,
        );
      }
    });
}

/**
 * Ίδιο API με το errors.ts#logShopError — log στο console (ίδια μορφή) ΚΑΙ
 * best-effort, μη-μπλοκαριστική αποθήκευση στη Supabase (πίνακας
 * `error_logs`), για αναζήτηση/alerting αργότερα χωρίς να χρειάζεται να
 * σκαλίζει κανείς τα server logs.
 */
export function logShopError(err: unknown, context?: Record<string, unknown>): void {
  const e =
    err instanceof ShopError
      ? err
      : toShopError(err, { domain: "api", code: "unknown", message: "unknown" });
  console.error(
    `[${e.domain}/${e.code}]`,
    e.message,
    context ?? "",
    e instanceof ShopError ? e.cause : e,
  );
  persistErrorLog(e, context);
}
