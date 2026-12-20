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
import { ShopError, toShopError, ERROR_CODES, type ErrorDomain } from "./errors";
import { getSupabaseAdmin } from "./supabase.server";
import type { SupabaseClient } from "@supabase/supabase-js";

// Κωδικοί σφάλματος που θεωρούνται αρκετά κρίσιμοι ώστε να ειδοποιείται ο
// admin με email (πληρωμές που αποτυγχάνουν στον provider ή δεν ταιριάζουν σε
// ποσό, παραγγελίες που δεν αποθηκεύονται) — όχι κάθε σφάλμα (π.χ. ένα απλό
// "άγνωστο προϊόν" από λάθος URL δεν χρειάζεται alert).
const CRITICAL_ALERT_CODES = new Set<string>([
  ERROR_CODES.PAYMENT_PROVIDER_FAILED,
  ERROR_CODES.PAYMENT_AMOUNT_MISMATCH,
  ERROR_CODES.ORDER_SAVE_FAILED,
]);

// Cooldown ανά κωδικό ώστε μία παρατεταμένη βλάβη (π.χ. το PayPal είναι down
// για ώρες) να μην στείλει εκατοντάδες emails — ένα alert κάθε 5 λεπτά ανά
// κωδικό είναι αρκετό για να ειδοποιηθεί κανείς χωρίς spam.
const ALERT_COOLDOWN_MS = 5 * 60_000;
const lastAlertSentAt = new Map<string, number>();

function shouldSendAlert(code: string): boolean {
  const now = Date.now();
  const last = lastAlertSentAt.get(code) ?? 0;
  if (now - last < ALERT_COOLDOWN_MS) return false;
  lastAlertSentAt.set(code, now);
  return true;
}

// Μικρά, lazy env-var getters — ΙΔΙΟ μοτίβο με το notification.service.ts.
// Σκόπιμα ΔΕΝ εισάγουμε τη δική του sendEmail εδώ: το notification.service.ts
// ήδη εισάγει logShopError από ΑΥΤΟ το αρχείο, άρα ένα import προς τα πίσω θα
// δημιουργούσε κυκλικό import (error-log.store -> notification.service ->
// error-log.store). Μικρό, αυτόνομο αντίγραφο αντί για διαμοιρασμό — ίδια
// λογική με το requireOwner στο addresses.ts/gdpr.functions.ts νωρίτερα.
function getResendApiKey(): string | undefined {
  return process.env["RESEND_API_KEY"];
}
function getResendFromEmail(): string {
  return process.env["RESEND_FROM_EMAIL"] || "onboarding@resend.dev";
}
function getAdminEmail(): string {
  return process.env["ADMIN_EMAIL"] || getResendFromEmail();
}
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function sendCriticalAlertEmail(e: ShopError, context?: Record<string, unknown>) {
  const apiKey = getResendApiKey();
  if (!apiKey) return; // χωρίς Resend ρυθμισμένο, μένει μόνο το console.error
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `SERVERA <${getResendFromEmail()}>`,
        to: [getAdminEmail()],
        subject: `Κρίσιμο σφάλμα καταστήματος — ${e.domain}/${e.code}`,
        html: `<div style="font-family:sans-serif;color:#111827;">
          <h2>Κρίσιμο σφάλμα στο κατάστημα</h2>
          <p><strong>Domain/κωδικός:</strong> ${escapeHtml(e.domain)}/${escapeHtml(e.code)}</p>
          <p><strong>Μήνυμα:</strong> ${escapeHtml(e.message)}</p>
          ${
            context
              ? `<pre style="white-space:pre-wrap;background:#f3f4f6;padding:8px;border-radius:4px;">${escapeHtml(JSON.stringify(context))}</pre>`
              : ""
          }
          <p style="color:#6b7280;font-size:12px;">${escapeHtml(new Date().toISOString())}</p>
        </div>`,
      }),
    });
    if (!res.ok) {
      console.error("[error-log.store] το Resend απάντησε με σφάλμα για admin alert:", res.status);
    }
  } catch (err) {
    // Ποτέ μην πετάξεις exception εδώ — είμαστε ήδη μέσα σε error-handling path.
    console.error("[error-log.store] αποτυχία αποστολής admin alert email:", err);
  }
}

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
  if (CRITICAL_ALERT_CODES.has(e.code) && shouldSendAlert(e.code)) {
    void sendCriticalAlertEmail(e, context);
  }
}
