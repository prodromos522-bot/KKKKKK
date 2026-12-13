/**
 * Κεντρική διαχείριση σφαλμάτων για όλο το κατάστημα.
 *
 * Κάθε σφάλμα που αναφέρουμε στον χρήστη (πληρωμή, αποστολή, αποθέματα,
 * παραγγελίες, API) γίνεται ShopError: κουβαλάει domain, έναν σταθερό
 * machine-readable κωδικό, human-readable ελληνικό μήνυμα και προαιρετικό
 * HTTP status. Οι server functions το ρίχνουν, τα UI components εμφανίζουν
 * το `message` του — έτσι όλα τα ρεύματα σφαλμάτων έχουν μία γλώσσα.
 */

export type ErrorDomain = "payment" | "shipping" | "inventory" | "order" | "auth" | "api";

export interface ShopErrorOptions {
  domain: ErrorDomain;
  code: string;
  message: string;
  /** HTTP status για server functions (default 500· 402 πληρωμή, 409 απόθεμα κλπ). */
  status?: number;
  /** Το πραγματικό cause (π.χ. το PayPal/Supabase error) — log only, never shown. */
  cause?: unknown;
}

export class ShopError extends Error {
  readonly domain: ErrorDomain;
  readonly code: string;
  readonly status: number;

  constructor(options: ShopErrorOptions) {
    super(options.message);
    this.name = "ShopError";
    this.domain = options.domain;
    this.code = options.code;
    this.status = options.status ?? 500;
    if (options.cause !== undefined) this.cause = options.cause;
  }

  /** Ελληνικό μήνυμα φιλικό προς τον πελάτη (χωρίς internals). */
  get userMessage(): string {
    return this.message;
  }
}

/** Σφάλματα που επιτρέπουμε να φτάσουν στον browser έχουν ήδη περαστεί από εδώ. */
export function toShopError(err: unknown, fallback: ShopErrorOptions): ShopError {
  if (err instanceof ShopError) return err;
  const cause = err instanceof Error ? err : String(err);
  return new ShopError({
    ...fallback,
    message: fallback.message,
    cause,
  });
}

/**
 * Μοτίβα από ακατέργαστα/τεχνικά σφάλματα (δικτύου, parsing, runtime bugs) —
 * ποτέ δεν τα δείχνουμε ωμά στον χρήστη, ακόμα κι αν περάσουν από εδώ.
 */
const UNSAFE_MESSAGE_PATTERNS = [
  /fetch/i,
  /network/i,
  /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND/,
  /unexpected token/i,
  /is not a function/i,
  /cannot read propert/i,
  /undefined is not/i,
];

/** Ελέγχει αν το σφάλμα είναι "safe to show" στον χρήστη. */
export function userFacingMessage(err: unknown): string {
  if (err instanceof ShopError) return err.userMessage;
  // ΣΗΜΑΝΤΙΚΗ ΣΗΜΕΙΩΣΗ: όταν ένα ShopError περνάει μέσα από μια server
  // function (TanStack Start RPC πάνω από το δίκτυο), ο client το
  // ανακατασκευάζει σαν απλό `Error` — το `.message` επιβιώνει αναλλοίωτο,
  // αλλά ΟΧΙ η ίδια η κλάση `ShopError` (επαληθεύτηκε με live δοκιμή: η
  // απάντηση του server περιέχει μόνο το πεδίο `message`, τίποτα άλλο).
  // Άρα το `err instanceof ShopError` παραπάνω είναι ΠΑΝΤΑ false για κάθε
  // σφάλμα που ήρθε από server function — χωρίς αυτό το fallback, όλα τα
  // συγκεκριμένα, χρήσιμα ελληνικά μηνύματα (πληρωμή, απόθεμα, παραγγελία,
  // auth, admin κλπ) ποτέ δεν έφταναν στον χρήστη, που έβλεπε πάντα το γενικό
  // μήνυμα. Εδώ εμπιστευόμαστε το `.message` οποιουδήποτε Error, εκτός αν
  // μοιάζει με ακατέργαστο τεχνικό σφάλμα (βλ. UNSAFE_MESSAGE_PATTERNS).
  if (
    err instanceof Error &&
    err.message &&
    !UNSAFE_MESSAGE_PATTERNS.some((p) => p.test(err.message))
  ) {
    return err.message;
  }
  // Ποτέ μην εκθέτεις internals (stack, provider responses).
  return "Κάτι πήγε στραβά. Δοκίμασε ξανά σε λίγο.";
}

/** Log με ενιαία μορφή, ώστε τα logs να ομαδοποιούνται ανά domain/κωδικό. */
export function logShopError(err: unknown, context?: Record<string, unknown>) {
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
}

// Σταθεροί κωδικοί — όποιος κώδικας γράφεται νέος μπαίνει κι εδώ.
export const ERROR_CODES = {
  // payment
  PAYMENT_NOT_CONFIGURED: "payment/not-configured",
  PAYMENT_PROVIDER_FAILED: "payment/provider-failed",
  PAYMENT_AMOUNT_MISMATCH: "payment/amount-mismatch",
  // inventory
  OUT_OF_STOCK: "inventory/out-of-stock",
  INSUFFICIENT_STOCK: "inventory/insufficient-stock",
  UNKNOWN_PRODUCT: "inventory/unknown-product",
  // order
  ORDER_NOT_FOUND: "order/not-found",
  ORDER_SAVE_FAILED: "order/save-failed",
  ORDER_INVALID_STATE: "order/invalid-state",
  // shipping
  INVALID_ADDRESS: "shipping/invalid-address",
  UNSUPPORTED_METHOD: "shipping/unsupported-method",
  // auth
  AUTH_REQUIRED: "auth/required",
  AUTH_INVALID_CREDENTIALS: "auth/invalid-credentials",
  AUTH_EMAIL_TAKEN: "auth/email-taken",
  AUTH_WEAK_PASSWORD: "auth/weak-password",
  // api
  UNAUTHORIZED: "api/unauthorized",
  VALIDATION_FAILED: "api/validation-failed",
  UNKNOWN: "api/unknown",
  RATE_LIMITED: "api/rate-limited",
} as const;

/**
 * Βασικό rate-limiting/lockout για τον κωδικό admin, σε μνήμη της τρέχουσας
 * Node διεργασίας. Πριν, δεν υπήρχε κανένα όριο προσπαθειών — ένα script θα
 * μπορούσε να δοκιμάσει απεριόριστους κωδικούς. ΤΙΜΙΑ ΣΗΜΕΙΩΣΗ ΠΕΡΙΟΡΙΣΜΟΥ:
 * αυτό είναι ένα global (όχι per-IP) lockout — απλούστερο από ιδανικό
 * per-requester rate limiting, αλλά πραγματική βελτίωση σε σχέση με
 * απεριόριστες προσπάθειες, και δεν χρειάζεται νέα υποδομή (session store,
 * IP tracking) για να δουλέψει. Μηδενίζεται σε κάθε restart του server.
 */
const ADMIN_AUTH_STATE = { failCount: 0, lockUntil: 0 };
const ADMIN_MAX_ATTEMPTS = 5;
const ADMIN_BASE_LOCK_MS = 30_000; // 30 δευτερόλεπτα μετά την 5η αποτυχία
const ADMIN_MAX_LOCK_MS = 15 * 60_000; // ανώτατο όριο: 15 λεπτά

/** Επαλήθευση κωδικού admin για server functions. Ο κωδικός ελέγχεται ΠΑΝΤΑ server-side. */
export function requireAdminPassword(password: string) {
  const now = Date.now();
  if (ADMIN_AUTH_STATE.lockUntil > now) {
    const waitSec = Math.ceil((ADMIN_AUTH_STATE.lockUntil - now) / 1000);
    throw new ShopError({
      domain: "api",
      code: ERROR_CODES.RATE_LIMITED,
      message: `Πάρα πολλές αποτυχημένες προσπάθειες σύνδεσης. Δοκιμάστε ξανά σε ${waitSec} δευτερόλεπτα.`,
      status: 429,
    });
  }

  const expected = process.env["ADMIN_PASSWORD"];
  const ok = Boolean(expected) && password === expected;
  if (!ok) {
    ADMIN_AUTH_STATE.failCount += 1;
    console.warn(
      `[auth/admin] αποτυχημένη προσπάθεια σύνδεσης admin (#${ADMIN_AUTH_STATE.failCount}) στις ${new Date(now).toISOString()}`,
    );
    if (ADMIN_AUTH_STATE.failCount >= ADMIN_MAX_ATTEMPTS) {
      const extra = ADMIN_AUTH_STATE.failCount - ADMIN_MAX_ATTEMPTS;
      const lockMs = Math.min(ADMIN_MAX_LOCK_MS, ADMIN_BASE_LOCK_MS * 2 ** extra);
      ADMIN_AUTH_STATE.lockUntil = now + lockMs;
    }
    throw new ShopError({
      domain: "api",
      code: ERROR_CODES.UNAUTHORIZED,
      message: "Unauthorized",
      status: 401,
    });
  }

  // Επιτυχημένη σύνδεση — μηδενισμός μετρητή.
  ADMIN_AUTH_STATE.failCount = 0;
  ADMIN_AUTH_STATE.lockUntil = 0;
  console.log(`[auth/admin] επιτυχής σύνδεση admin στις ${new Date(now).toISOString()}`);
}
