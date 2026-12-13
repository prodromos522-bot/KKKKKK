/**
 * Κεντρικό σύστημα ειδοποιήσεων (Email / SMS / In-app).
 *
 * Γράφει κάθε ειδοποίηση στον πίνακα `notifications` της Supabase
 * (service-role key, server-only) και καλεί έναν optional email provider.
 * Θέλετε πραγματικά email; ενσωματώστε Resend / SendGrid / SMTP στη
 * συνάρτηση `sendEmail` παρακάτω.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "./supabase.server";
import { ShopError, ERROR_CODES, requireAdminPassword } from "./errors";
import { logShopError } from "./error-log.store";

export type NotificationKind =
  | "order-confirmation"
  | "payment-confirmation"
  | "shipping-update"
  | "password-reset"
  | "low-stock"
  | "contact-message"
  | "refund-confirmation"
  | "admin";

export interface NotificationInput {
  kind: NotificationKind;
  recipient: string; // email ή 'admin'
  payload: Record<string, unknown>;
}

// Lazy getters αντί για top-level process.env access — σε Cloudflare Workers
// χωρίς nodejs_compat το top-level process.env[...] μπορεί να crashάρει το
// module loading πριν προλάβει να τρέξει οτιδήποτε άλλο.
function getResendApiKey(): string | undefined {
  return process.env["RESEND_API_KEY"];
}
function getResendFromEmail(): string {
  return process.env["RESEND_FROM_EMAIL"] || "onboarding@resend.dev";
}
// Πραγματικό email του καταστήματος για ειδοποιήσεις "admin" (low-stock, νέο
// μήνυμα επικοινωνίας, κλπ). Πριν, το recipient="admin" περνούσε ως κυριολεκτικό
// string στο Resend "to" — ποτέ δεν θα έφτανε πουθενά. Fallback στο ίδιο FROM
// email όταν δεν έχει οριστεί ξεχωριστό ADMIN_EMAIL.
function getAdminEmail(): string {
  return process.env["ADMIN_EMAIL"] || getResendFromEmail();
}

/** HTML-escape για κάθε δυναμική τιμή που μπαίνει σε rendered email, ώστε
 * πεδία που ελέγχει ο πελάτης (όνομα, μήνυμα επικοινωνίας κλπ) να μην μπορούν
 * να κάνουν inject HTML/script στο email. */
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderEmail(
  kind: NotificationKind,
  payload: Record<string, unknown>,
): { subject: string; html: string } {
  const baseStyles =
    "font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; color:#111827; line-height:1.5;";
  const button =
    "display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:6px;font-weight:600;margin-top:16px;";

  switch (kind) {
    case "order-confirmation": {
      const items = (
        Array.isArray(payload.items)
          ? payload.items
          : ([] as Array<{ name: string; qty: number; price: number }>)
      )
        .map(
          (i) =>
            `<li>${escapeHtml(i.qty)}× ${escapeHtml(i.name)} — ${escapeHtml(Number(i.price).toFixed(2))} €</li>`,
        )
        .join("");
      return {
        subject: "Επιβεβαίωση παραγγελίας — SERVERA",
        html: `<div style="${baseStyles}">
          <h1>Ευχαριστούμε για την παραγγελία σας!</h1>
          <p>Αριθμός παραγγελίας: <strong>${escapeHtml(payload.orderNumber)}</strong></p>
          <p>Σύνολο: <strong>${escapeHtml(Number(payload.total).toFixed(2))} €</strong></p>
          <ul>${items}</ul>
          <p>Θα σας ενημερώσουμε για την αποστολή.</p>
        </div>`,
      };
    }
    case "payment-confirmation": {
      return {
        subject: "Επιβεβαίωση πληρωμής — SERVERA",
        html: `<div style="${baseStyles}">
          <h1>Η πληρωμή σας ολοκληρώθηκε!</h1>
          <p>Αριθμός παραγγελίας: <strong>${escapeHtml(payload.orderNumber)}</strong></p>
          <p>Ποσό: <strong>${escapeHtml(Number(payload.amount).toFixed(2))} €</strong></p>
          <p>Τρανζακτία: <strong>${escapeHtml(payload.transactionId)}</strong></p>
        </div>`,
      };
    }
    case "shipping-update": {
      return {
        subject: "Αποστολή παραγγελίας — SERVERA",
        html: `<div style="${baseStyles}">
          <h1>Η παραγγελία σας αποστέλθηκε!</h1>
          <p>Αριθμός παραγγελίας: <strong>${escapeHtml(payload.orderNumber)}</strong></p>
          <p>Φορέα μεταφοράς: <strong>${escapeHtml(payload.carrier ?? "—")}</strong></p>
          <p>Αριθμός αποστολή: <strong>${escapeHtml(payload.trackingNumber ?? "—")}</strong></p>
        </div>`,
      };
    }
    case "password-reset": {
      return {
        subject: "Επαναφορά κωδικού — SERVERA",
        html: `<div style="${baseStyles}">
          <h1>Επαναφορά κωδικού πρόσβασης</h1>
          <p>Θα λάβατε ξεχωριστό σύνδεσμο για να ορίσετε νέο κωδικό.</p>
        </div>`,
      };
    }
    case "low-stock": {
      return {
        subject: "⚠️ Χαμηλό απόθεμα — SERVERA",
        html: `<div style="${baseStyles}">
          <h1>Ειδοποίηση χαμηλού αποθέματος</h1>
          <p>Προϊόν: <strong>${escapeHtml(payload.productId)}</strong></p>
          <p>Καθέκτο: <strong>${escapeHtml(payload.threshold)}</strong></p>
          <p>Παραγγελία: <strong>${escapeHtml(payload.orderNumber)}</strong></p>
        </div>`,
      };
    }
    case "refund-confirmation": {
      return {
        subject: "Επιστροφή χρημάτων — SERVERA",
        html: `<div style="${baseStyles}">
          <h1>Η παραγγελία σας επιστράφηκε</h1>
          <p>Αριθμός παραγγελίας: <strong>${escapeHtml(payload["orderNumber"])}</strong></p>
          <p>Ποσό επιστροφής: <strong>${escapeHtml(Number(payload["amount"]).toFixed(2))} €</strong></p>
          <p>Αν η πληρωμή ήταν online, το ποσό θα εμφανιστεί στον λογαριασμό σας εντός λίγων ημερών.</p>
        </div>`,
      };
    }
    case "contact-message": {
      return {
        subject: `Νέο μήνυμα επικοινωνίας — SERVERA${payload["subject"] ? ` (${escapeHtml(payload["subject"])})` : ""}`,
        html: `<div style="${baseStyles}">
          <h1>Νέο μήνυμα από τη φόρμα επικοινωνίας</h1>
          <p>Όνομα: <strong>${escapeHtml(payload["name"])}</strong></p>
          <p>Email: <strong>${escapeHtml(payload["email"])}</strong></p>
          ${payload["subject"] ? `<p>Θέμα: <strong>${escapeHtml(payload["subject"])}</strong></p>` : ""}
          <p>Μήνυμα:</p>
          <p style="white-space:pre-wrap;border-left:3px solid #e5e7eb;padding-left:12px;">${escapeHtml(payload["message"])}</p>
        </div>`,
      };
    }
    case "admin": {
      return {
        subject: "ΑΔΜΙΝ ειδοποίηση — SERVERA",
        html: `<div style="${baseStyles}"><h1>ΑΔΜΙΝ ειδοποίηση</h1><p>${escapeHtml(JSON.stringify(payload))}</p></div>`,
      };
    }
    default: {
      return {
        subject: "SERVERA ειδοποίηση",
        html: `<div style="${baseStyles}"><p>${escapeHtml(JSON.stringify(payload))}</p></div>`,
      };
    }
  }
}

/** Αποστολή email μέσω Resend REST API (χωρίς νέο npm package — απλά fetch). */
async function sendEmail(
  kind: NotificationKind,
  recipient: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const resendApiKey = getResendApiKey();
  if (!resendApiKey) {
    logShopError(new Error("RESEND_API_KEY not configured"), { stage: "sendEmail.missing-key" });
    console.log(`[notification/email] ${kind} → ${recipient} (Resend not configured)`, payload);
    return;
  }

  const { subject, html } = renderEmail(kind, payload);
  // Το "admin" δεν είναι έγκυρη email διεύθυνση — μετατρέπεται στο πραγματικό
  // ADMIN_EMAIL πριν σταλεί στο Resend.
  const to = recipient === "admin" ? getAdminEmail() : recipient;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `SERVERA <${getResendFromEmail()}>`,
        to: [to],
        subject,
        html,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      logShopError(new Error(`Resend API failed [${res.status}]: ${body}`), {
        stage: "sendEmail.resend",
      });
      return;
    }

    console.log(`[notification/email] ${kind} → ${to} sent via Resend`);
  } catch (err: unknown) {
    logShopError(err, { stage: "sendEmail.fetch" });
  }
}

/** Επεξεργασία ειδοποίησης: αποθήκευση στη Supabase + αποστολή email. */
async function processNotification(
  kind: NotificationKind,
  recipient: string,
  payload: Record<string, unknown>,
) {
  const supabase = getSupabaseAdmin();
  const { data: inserted, error } = await supabase
    .from("notifications")
    .insert({
      kind,
      recipient,
      payload,
      sent: false,
    })
    .select("id")
    .single();
  if (error) {
    logShopError(error, { stage: "processNotification.insert" });
    throw new ShopError({
      domain: "api",
      code: ERROR_CODES.UNKNOWN,
      message: "Δεν ήταν δυνατή η αποθήκευση της ειδοποίησης.",
      status: 500,
      cause: error,
    });
  }

  try {
    await sendEmail(kind, recipient, payload);
    // Update by the specific notification's own id (not a filtered chain
    // matched by recipient+kind) ώστε να μην ενημερώνονται λάθος/πολλαπλές
    // εγγραφές όταν υπάρχουν πολλές ειδοποιήσεις ίδιου recipient+kind.
    if (inserted?.id !== undefined) {
      await supabase.from("notifications").update({ sent: true }).eq("id", inserted.id);
    }
  } catch (emailErr) {
    logShopError(emailErr, { stage: "processNotification.email", kind });
    // Οχι critical — η ειδοποίηση είναι ήδη στη βάση
  }
}

/** Δημόσια συνάρτηση για χρήση από άλλα server functions (χωρίς HTTP wrapper). */
export async function sendNotification(
  kind: NotificationKind,
  recipient: string,
  payload: Record<string, unknown>,
) {
  await processNotification(kind, recipient, payload);
}

/** Αποστολή ειδοποίησης από client (μέσω server function). */
export const createNotification = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        password: z.string().min(1).max(200),
        kind: z.enum([
          "order-confirmation",
          "payment-confirmation",
          "shipping-update",
          "password-reset",
          "low-stock",
          "admin",
        ]),
        recipient: z.string().min(1).max(200),
        payload: z.record(z.unknown()).default({}),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);
    await processNotification(data.kind, data.recipient, data.payload);
    return { ok: true };
  });

/** Φορτώνει μη-αποστελμένες ειδοποιήσεις για admin (π.χ. low-stock alerts). */
export const listUnsentNotifications = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);
    const supabase = getSupabaseAdmin();
    const { data: notifications, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("sent", false)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      logShopError(error, { stage: "listUnsentNotifications" });
      throw new ShopError({
        domain: "api",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η φόρτωση των ειδοποιήσεων.",
        status: 500,
        cause: error,
      });
    }
    return notifications ?? [];
  });
