import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getProduct } from "./products";
import { computeTotals } from "./pricing";
import type { ShippingMethod } from "./shipping";
import { paypal } from "./paypal.server";
import { resolveCoupon } from "./coupons.store";
import { resolveVariant } from "./variants.store";
import { enforceRateLimit } from "./rate-limit.server";

const cartSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        qty: z.number().int().min(1).max(99),
        variantId: z.string().uuid().optional(),
      }),
    )
    .min(1)
    .max(100),
  shippingMethod: z.enum(["standard", "express"]).default("standard"),
  /** Προαιρετικός κωδικός έκπτωσης — πρέπει να εφαρμοστεί ΚΑΙ εδώ, ώστε το
   * ποσό που εγκρίνει ο πελάτης στο PayPal να ταιριάζει με αυτό που θα
   * περιμένει το saveOrderServer στο capture (αλλιώς η πληρωμή απορρίπτεται
   * ως amount mismatch). */
  couponCode: z.string().trim().min(1).max(50).optional(),
});

/** Prices come from the catalogue on the server, never from the browser. */
export const createPaypalOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => cartSchema.parse(d))
  .handler(async ({ data }) => {
    // Αποτρέπει card-testing / άσκοπο φορτίο στο PayPal API από επαναλαμβανόμενα
    // αιτήματα δημιουργίας παραγγελίας από το ίδιο IP.
    enforceRateLimit("paypal/create-order", { max: 12, windowMs: 60_000 });
    const lines = await Promise.all(
      data.items.map(async (i) => {
        const p = getProduct(i.id);
        if (!p) throw new Error("Unknown product");
        if (i.variantId) {
          const variant = await resolveVariant(p.id, i.variantId);
          return { price: variant.price ?? p.price, qty: i.qty };
        }
        return { price: p.price, qty: i.qty };
      }),
    );
    const rawSubtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
    const resolvedCoupon = data.couponCode
      ? await resolveCoupon(data.couponCode, rawSubtotal)
      : null;
    const totals = computeTotals(
      lines,
      "paypal",
      data.shippingMethod as ShippingMethod,
      resolvedCoupon?.discount ?? 0,
    );
    const order = await paypal<{ id: string }>("/v2/checkout/orders", {
      method: "POST",
      headers: { "PayPal-Request-Id": crypto.randomUUID() },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [
          {
            description: "Παραγγελία SERVERA",
            amount: { currency_code: "EUR", value: totals.total.toFixed(2) },
          },
        ],
        application_context: {
          brand_name: "SERVERA",
          shipping_preference: "NO_SHIPPING",
          locale: "el-GR",
        },
      }),
    });
    return { orderId: order.id };
  });
