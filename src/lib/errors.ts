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

/** Ελέγχει αν το σφάλμα είναι "safe to show" στον χρήστη. */
export function userFacingMessage(err: unknown): string {
  if (err instanceof ShopError) return err.userMessage;
  // Ποτέ μην εκθέτεις internals (stack, provider responses).
  return "Κάτι πήγε στραβά. Δοκίμασε ξανά σε λίγο.";
}

/** Log με ενιαία μορφή, ώστε τα logs να ομαδοποιούνται ανά domain/κωδικό. */
export function logShopError(err: unknown, context?: Record<string, unknown>) {
  const e = err instanceof ShopError ? err : toShopError(err, { domain: "api", code: "unknown", message: "unknown" });
  console.error(`[${e.domain}/${e.code}]`, e.message, context ?? "", e instanceof ShopError ? e.cause : e);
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
} as const;

/** Επαλήθευση κωδικού admin για server functions. Ο κωδικός ελέγχεται ΠΑΝΤΑ server-side. */
export function requireAdminPassword(password: string) {
  const expected = process.env["ADMIN_PASSWORD"];
  if (!expected || password !== expected) {
    throw new ShopError({ domain: "api", code: ERROR_CODES.UNAUTHORIZED, message: "Unauthorized", status: 401 });
  }
}
