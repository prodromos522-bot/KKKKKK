/**
 * Payment service — provider-agnostic.
 *
 * Το UI και το checkout δεν μιλούν ποτέ απευθείας σε PayPal· καλούν το
 * `paymentService` με το όνομα του provider. Σήμερα υπάρχει μόνο ο PayPal
 * provider, αλλά αύριο μπορείς να προσθέσεις Stripe/Viva/Klarna γράφοντας
 * απλώς άλλον provider που υλοποιεί το PaymentProvider interface.
 */
import { computeTotals, type PaymentMethod } from "./pricing";
import { getProduct } from "./products";
import { ShopError, ERROR_CODES } from "./errors";
import { logShopError } from "./error-log.store";
import { paypal } from "./paypal.server";

export interface CartLine {
  id: string;
  qty: number;
}

export interface PaymentQuote {
  method: PaymentMethod;
  /** Ποσό σε EUR που πρέπει να χρεωθεί — υπολογίζεται ΠΑΝΤΑ server-side. */
  amount: number;
  currency: "EUR";
}

export interface PaymentChargeResult {
  ok: boolean;
  /** Provider transaction/capture id — αποθηκεύεται στην παραγγελία. */
  transactionId?: string;
  amount?: number;
  currency?: string;
  /** Raw provider error (log only). */
  error?: unknown;
}

export interface PaymentProvider {
  readonly id: string;
  /** Τρόποι πληρωμής που καλύπτει ο provider (card, paypal, …). */
  readonly methods: readonly PaymentMethod[];
  /** Δημιουργεί ένα payment intent/order στον provider. */
  createPayment(args: {
    lines: CartLine[];
    method: PaymentMethod;
  }): Promise<{ intentId: string; amount: number }>;
  /** Ολοκληρώνει/καταχωρεί την πληρωμή (capture). */
  capturePayment(args: { intentId: string; expectedAmount?: number }): Promise<PaymentChargeResult>;
  /** Επιστροφή χρημάτων για ήδη captured πληρωμή. */
  refundPayment(args: { captureId: string; amount: number }): Promise<PaymentChargeResult>;
}

/** Υπολογίζει το σωστό ποσό από τον κατάλογο — ποτέ από τον browser. */
export function quoteFromCatalogue(lines: CartLine[], method: PaymentMethod): PaymentQuote {
  const resolved = lines.map((l) => {
    const p = getProduct(l.id);
    if (!p) {
      throw new ShopError({
        domain: "inventory",
        code: ERROR_CODES.UNKNOWN_PRODUCT,
        message: "Ένα από τα προϊόντα δεν υπάρχει πλέον.",
        status: 400,
      });
    }
    return { price: p.price, qty: l.qty };
  });
  const totals = computeTotals(resolved, method);
  return { method, amount: totals.total, currency: "EUR" };
}

/** Υλοποίηση μέσω PayPal REST (υπάρχουσα λογική, τώρα πίσω από το interface). */
const paypalProvider: PaymentProvider = {
  id: "paypal",
  methods: ["card", "paypal"],

  async createPayment({ lines, method }) {
    const quote = quoteFromCatalogue(lines, method);
    if (method !== "paypal" && method !== "card") {
      throw new ShopError({
        domain: "payment",
        code: ERROR_CODES.PAYMENT_NOT_CONFIGURED,
        message: "Ο τρόπος πληρωμής δεν υποστηρίζεται.",
        status: 400,
      });
    }
    try {
      const order = await paypal<{ id: string }>("/v2/checkout/orders", {
        method: "POST",
        headers: { "PayPal-Request-Id": crypto.randomUUID() },
        body: JSON.stringify({
          intent: "CAPTURE",
          purchase_units: [
            {
              description: "Παραγγελία SERVERA",
              amount: { currency_code: "EUR", value: quote.amount.toFixed(2) },
            },
          ],
          application_context: {
            brand_name: "SERVERA",
            shipping_preference: "NO_SHIPPING",
            locale: "el-GR",
          },
        }),
      });
      return { intentId: order.id, amount: quote.amount };
    } catch (err: unknown) {
      logShopError(err, { provider: "paypal", stage: "createPayment" });
      throw new ShopError({
        domain: "payment",
        code: ERROR_CODES.PAYMENT_PROVIDER_FAILED,
        message: "Δεν ήταν δυνατή η έναρξη της πληρωμής. Δοκίμασε ξανά.",
        status: 502,
        cause: err,
      });
    }
  },

  async capturePayment({ intentId, expectedAmount }) {
    try {
      const approved = await paypal<{
        status: string;
        purchase_units?: { amount?: { value: string; currency_code: string } }[];
      }>(`/v2/checkout/orders/${intentId}`);
      const approvedAmount = Number(approved.purchase_units?.[0]?.amount?.value);
      if (
        approved.status !== "APPROVED" ||
        approved.purchase_units?.[0]?.amount?.currency_code !== "EUR" ||
        (expectedAmount !== undefined &&
          Math.round(approvedAmount * 100) !== Math.round(expectedAmount * 100))
      ) {
        return {
          ok: false,
          error: "PayPal order is not approved or the amount does not match the server quote.",
        };
      }
      const res = await paypal<{
        status: string;
        purchase_units?: {
          payments?: {
            captures?: {
              id: string;
              status: string;
              amount: { value: string; currency_code: string };
            }[];
          };
        }[];
      }>(`/v2/checkout/orders/${intentId}/capture`, {
        method: "POST",
        headers: { "PayPal-Request-Id": `capture-${intentId}` },
      });
      const capture = res.purchase_units?.[0]?.payments?.captures?.[0];
      if (res.status !== "COMPLETED" || !capture || capture.status !== "COMPLETED") {
        return { ok: false, error: `status=${res.status} capture=${capture?.status ?? "none"}` };
      }
      return {
        ok: true,
        transactionId: capture.id,
        amount: Number(capture.amount.value),
        currency: capture.amount.currency_code,
      };
    } catch (err: unknown) {
      logShopError(err, { provider: "paypal", stage: "capturePayment" });
      return { ok: false, error: err };
    }
  },

  async refundPayment({ captureId, amount }) {
    try {
      const res = await paypal<{ id: string; status: string }>(
        `/v2/payments/captures/${captureId}/refund`,
        {
          method: "POST",
          headers: { "PayPal-Request-Id": `refund-${captureId}` },
          body: JSON.stringify({ amount: { currency_code: "EUR", value: amount.toFixed(2) } }),
        },
      );
      // PayPal refund status: COMPLETED | PENDING — και τα δύο σημαίνουν ότι
      // το αίτημα επιστροφής έγινε δεκτό (PENDING συνήθως για τράπεζες που
      // αργούν λίγες ημέρες να το ολοκληρώσουν).
      if (res.status !== "COMPLETED" && res.status !== "PENDING") {
        return { ok: false, error: `refund status=${res.status}` };
      }
      return { ok: true, transactionId: res.id, amount };
    } catch (err: unknown) {
      logShopError(err, { provider: "paypal", stage: "refundPayment" });
      return { ok: false, error: err };
    }
  },
};

const providers: Record<string, PaymentProvider> = { paypal: paypalProvider };

export function getProviderForMethod(method: PaymentMethod): PaymentProvider | undefined {
  return Object.values(providers).find((p) => p.methods.includes(method));
}

/** Δημόσιο API που χρησιμοποιούν οι server functions. */
export const paymentService = {
  quote: quoteFromCatalogue,
  async createPayment(lines: CartLine[], method: PaymentMethod) {
    const provider = getProviderForMethod(method);
    if (!provider) {
      throw new ShopError({
        domain: "payment",
        code: ERROR_CODES.PAYMENT_NOT_CONFIGURED,
        message: "Ο τρόπος πληρωμής δεν είναι διαθέσιμος ακόμα.",
        status: 400,
      });
    }
    return provider.createPayment({ lines, method });
  },
  async capturePayment(method: PaymentMethod, intentId: string, expectedAmount?: number) {
    const provider = getProviderForMethod(method);
    if (!provider) {
      throw new ShopError({
        domain: "payment",
        code: ERROR_CODES.PAYMENT_NOT_CONFIGURED,
        message: "Ο τρόπος πληρωμής δεν είναι διαθέσιμος.",
        status: 400,
      });
    }
    return provider.capturePayment({ intentId, expectedAmount });
  },
  async refundPayment(method: PaymentMethod, captureId: string, amount: number) {
    const provider = getProviderForMethod(method);
    if (!provider) {
      throw new ShopError({
        domain: "payment",
        code: ERROR_CODES.PAYMENT_NOT_CONFIGURED,
        message: "Ο τρόπος πληρωμής δεν είναι διαθέσιμος.",
        status: 400,
      });
    }
    return provider.refundPayment({ captureId, amount });
  },
};
