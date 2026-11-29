import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getProduct } from "./products";
import { computeTotals, type PaymentMethod } from "./pricing";
import { getSupabaseAdmin } from "./supabase.server";
import { paymentService } from "./payment.service";
import { assertStock, decrementStock, lowStockIds, LOW_STOCK_THRESHOLD } from "./inventory.service";
import { ShopError, ERROR_CODES, logShopError, requireAdminPassword } from "./errors";
import { assertTransition, ORDER_STATUSES, STATUS_AFTER_PAYMENT, STATUS_INITIAL, type OrderStatus } from "./order-status";
import type { ShippingMethod } from "./shipping";
import { sendNotification, type NotificationKind } from "./notification.service";

const PAYMENT_METHODS = [
  "card",
  "paypal",
  "applepay",
  "googlepay",
  "klarna",
  "iris",
  "bank",
] as const;

const orderInput = z.object({
  number: z.string().min(1).max(20),
  name: z.string().min(1).max(200),
  email: z.string().email().max(200),
  phone: z.string().min(1).max(50),
  address: z.string().min(1).max(500),
  payment: z.enum(PAYMENT_METHODS),
  items: z
    .array(z.object({ id: z.string().min(1).max(100), qty: z.number().int().min(1).max(99) }))
    .min(1)
    .max(100),
  /** PayPal intent/order id — η πληρωμή γίνεται captured ξεχωριστά, εδώ. */
  paymentIntentId: z.string().max(64).optional(),
  /** Παρουσιάζεται μόνο όταν η πληρωμή ήδη captured (PayPal). */
  captureId: z.string().max(64).optional(),
  /** Μέθοδος αποστολής (standard | express) */
  shippingMethod: z.enum(["standard", "express"]).default("standard") as z.ZodType<ShippingMethod | undefined>,
});

/**
 * Κεντρική αποθήκευση παραγγελίας. Υπολογίζει τα σύνολα από τον κατάλογο,
 * ελέγχει απόθεμα, capture-άρει την πληρωμή (αν είναι online) και γράφει
 * το status του lifecycle. Μειώνει το απόθεμα ΜΟΝΟ μετά από επιτυχημένη
 * καταχώρηση — αγορά τελευταίου τεμαχίου ενημερώνει άμεσα το stock.
 */
export const saveOrderServer = createServerFn({ method: "POST" })
  .inputValidator((d) => orderInput.parse(d))
  .handler(async ({ data }) => {
    const items = data.items.map((i) => {
      const p = getProduct(i.id);
      if (!p) {
        throw new ShopError({
          domain: "inventory",
          code: ERROR_CODES.UNKNOWN_PRODUCT,
          message: "Ένα προϊόν στο καλάθι δεν υπάρχει.",
          status: 400,
        });
      }
      return { id: p.id, brand: p.brand, name: p.name, qty: i.qty, price: p.price };
    });

    // 1. Απόθεμα — απορρίπτει πριν φτάσει σε πληρωμή.
    assertStock(items);

    // 2. Χρήμα — πάντα από τον κατάλογο, ποτέ από τον browser.
    const totals = computeTotals(
      items.map((i) => ({ price: i.price, qty: i.qty })),
      data.payment as PaymentMethod,
      data.shippingMethod,
    );

    // 3. Πληρωμή — online methods capture εδώ, server-side.
    let captureId = data.captureId;
    const online = data.payment === "card" || data.payment === "paypal";
    if (online && data.paymentIntentId && !captureId) {
      const result = await paymentService.capturePayment(data.payment as PaymentMethod, data.paymentIntentId);
      if (!result.ok || !result.transactionId) {
        throw new ShopError({
          domain: "payment",
          code: ERROR_CODES.PAYMENT_PROVIDER_FAILED,
          message: "Η πληρωμή δεν ολοκληρώθηκε. Δεν έγινε χρέωση.",
          status: 402,
        });
      }
      captureId = result.transactionId;
      // Email επιβεβαίωσης πληρωμής στον πελάτη. Συνεχίζουμε ακόμα κι αν
      // αποτύχει — η χρέωση έγινε ήδη, δεν πρέπει να χαθεί η παραγγελία.
      try {
        await sendNotification("payment-confirmation", data.email, {
          orderNumber: data.number,
          amount: result.amount ?? totals.total,
          transactionId: captureId,
        });
      } catch (err) {
        logShopError(err, { stage: "saveOrderServer.paymentConfirmation", number: data.number });
      }
    }

    const status: OrderStatus = online ? STATUS_AFTER_PAYMENT : STATUS_INITIAL;

    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("orders").insert({
      number: data.number,
      name: data.name,
      email: data.email,
      phone: data.phone,
      address: data.address,
      payment: data.payment,
      shipping_method: data.shippingMethod,
      total: totals.total,
      items,
      paypal_capture_id: captureId ?? null,
      status,
    });
    if (error) {
      logShopError(error, { stage: "saveOrderServer.insert", number: data.number });
      throw new ShopError({
        domain: "order",
        code: ERROR_CODES.ORDER_SAVE_FAILED,
        message: "Δεν ήταν δυνατή η αποθήκευση της παραγγελίας.",
        status: 500,
        cause: error,
      });
    }

    // 4. Μείωση αποθέματος μόνο μετά επιτυχημένη καταχώρηση.
    decrementStock(items);

    // 5. Low-stock ειδοποίηση admin (email μέσω notification service).
    for (const id of lowStockIds()) {
      await sendNotification("low-stock", "admin", {
        productId: id,
        threshold: LOW_STOCK_THRESHOLD,
        orderNumber: data.number,
      });
    }

    // 6. Email επιβεβαίωσης παραγγελίας στον πελάτη. Αν αποτύχει, η
    // παραγγελία έχει ήδη αποθηκευτεί — απλώς το καταγράφουμε.
    try {
      await sendNotification("order-confirmation", data.email, {
        orderNumber: data.number,
        total: totals.total,
        items: items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })),
        shippingMethod: data.shippingMethod,
        payment: data.payment,
      });
    } catch (err) {
      logShopError(err, { stage: "saveOrderServer.orderConfirmation", number: data.number });
    }

    return { ok: true as const, status, captureId: captureId ?? null };
  });

/**
 * Ενημέρωση κατάστασης παραγγελίας από την admin σελίδα (valid transitions).
 */
export const updateOrderStatus = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        password: z.string().min(1).max(200),
        number: z.string().min(1).max(20),
        status: z.enum(ORDER_STATUSES),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);
    const supabase = getSupabaseAdmin();
    // Διαβάζουμε πρώτα την τρέχουσα κατάσταση και ελέγχουμε τη μετάβαση,
    // ώστε να μην μπορούν παράνομες αλλαγές (π.χ. pending → delivered).
    const { data: current, error: fetchError } = await supabase
      .from("orders")
      .select("status")
      .eq("number", data.number)
      .single();
    if (fetchError || !current) {
      logShopError(fetchError, { stage: "updateOrderStatus.fetch", number: data.number });
      throw new ShopError({
        domain: "order",
        code: ERROR_CODES.ORDER_SAVE_FAILED,
        message: "Δεν βρέθηκε η παραγγελία.",
        status: 404,
        cause: fetchError,
      });
    }
    assertTransition(current.status as OrderStatus, data.status);
    const { error } = await supabase.from("orders").update({ status: data.status }).eq("number", data.number);
    if (error) {
      logShopError(error, { stage: "updateOrderStatus", number: data.number });
      throw new ShopError({
        domain: "order",
        code: ERROR_CODES.ORDER_SAVE_FAILED,
        message: "Δεν ήταν δυνατή η ενημέρωση της κατάστασης.",
        status: 500,
        cause: error,
      });
    }

    // Email ενημέρωσης αποστολής αν η κατάσταση είναι shipped.
    if (data.status === "shipped") {
      const supabase2 = getSupabaseAdmin();
      const { data: order } = await supabase2
        .from("orders")
        .select("email, number, tracking_number, carrier")
        .eq("number", data.number)
        .single();
      if (order) {
        await sendNotification("shipping-update", order.email, {
          orderNumber: order.number,
          trackingNumber: order.tracking_number,
          carrier: order.carrier,
        });
      }
    }

    return { ok: true as const };
  });

/**
 * Read-only listing of orders for the admin page. Server-only (service-role
 * key), and gated by the ADMIN_PASSWORD env variable — the password is checked
 * here on the server, never trusted from the browser.
 */
export const listOrders = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);
    const supabase = getSupabaseAdmin();
    const { data: orders, error } = await supabase
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) {
      logShopError(error, { stage: "listOrders" });
      throw new ShopError({
        domain: "order",
        code: ERROR_CODES.ORDER_SAVE_FAILED,
        message: "Δεν ήταν δυνατή η φόρτωση των παραγγελιών.",
        status: 500,
        cause: error,
      });
    }
    return orders ?? [];
  });
