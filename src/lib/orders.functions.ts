import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getProduct } from "./products";
import { newOrderNumber } from "./orders";
import { computeTotals, type PaymentMethod } from "./pricing";
import { getSupabaseAdmin } from "./supabase.server";
import { paymentService } from "./payment.service";
import {
  assertStockDb,
  decrementStockDb,
  lowStockIdsDb,
  LOW_STOCK_THRESHOLD,
} from "./inventory.store";
import { ShopError, ERROR_CODES, requireAdminPassword } from "./errors";
import { logShopError } from "./error-log.store";
import { resolveCoupon, incrementCouponUsage } from "./coupons.store";
import { resolveVariant, assertVariantStock, decrementVariantStock } from "./variants.store";
import { enforceRateLimit } from "./rate-limit.server";
import {
  assertTransition,
  ORDER_STATUSES,
  STATUS_AFTER_PAYMENT,
  STATUS_INITIAL,
  type OrderStatus,
} from "./order-status";
import type { ShippingMethod } from "./shipping";
import { sendNotification, type NotificationKind } from "./notification.service";

const PAYMENT_METHODS = ["card", "paypal", "bank"] as const;

const orderInput = z.object({
  name: z.string().min(1).max(200),
  email: z.string().email().max(200),
  phone: z
    .string()
    .min(7)
    .max(20)
    .regex(/^[0-9+()\-\s]{7,20}$/, "Μη έγκυρος αριθμός τηλεφώνου."),
  address: z.string().min(1).max(500),
  payment: z.enum(PAYMENT_METHODS),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        qty: z.number().int().min(1).max(99),
        /** Προαιρετική παραλλαγή (π.χ. "50 ml") — επαληθεύεται ΠΑΝΤΑ ξανά server-side. */
        variantId: z.string().uuid().optional(),
      }),
    )
    .min(1)
    .max(100),
  /** PayPal order id — ο server εκτελεί το capture αφού αποθηκεύσει pending order. */
  paymentIntentId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
  /** Μέθοδος αποστολής (standard | express) */
  shippingMethod: z.enum(["standard", "express"]).default("standard") as z.ZodType<
    ShippingMethod | undefined
  >,
  /** Supabase auth user id — μόνο αν ο πελάτης ήταν συνδεδεμένος. Guest checkout = χωρίς αυτό. */
  userId: z.string().uuid().optional(),
  /** Κωδικός έκπτωσης (προαιρετικός) — επαληθεύεται ΠΑΝΤΑ ξανά εδώ, server-side. */
  couponCode: z.string().trim().min(1).max(50).optional(),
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
    // Αποτρέπει επαναλαμβανόμενη καταχώρηση παραγγελιών/πληρωμών από το ίδιο IP
    // σε σύντομο διάστημα (π.χ. card testing, bug σε client retry loop).
    enforceRateLimit("orders/save", { max: 12, windowMs: 60_000 });
    const items = await Promise.all(
      data.items.map(async (i) => {
        const p = getProduct(i.id);
        if (!p) {
          throw new ShopError({
            domain: "inventory",
            code: ERROR_CODES.UNKNOWN_PRODUCT,
            message: "Ένα προϊόν στο καλάθι δεν υπάρχει.",
            status: 400,
          });
        }
        // Παραλλαγή (προαιρετική) — η τιμή/το όνομα προκύπτουν ΠΑΝΤΑ από τη
        // βάση, ποτέ από ό,τι έστειλε ο browser.
        if (i.variantId) {
          const variant = await resolveVariant(p.id, i.variantId);
          return {
            id: p.id,
            brand: p.brand,
            name: variant.name ? `${p.name} (${variant.name})` : p.name,
            qty: i.qty,
            price: variant.price ?? p.price,
            variantId: variant.id as string | undefined,
            variantSku: variant.sku as string | undefined,
          };
        }
        return {
          id: p.id,
          brand: p.brand,
          name: p.name,
          qty: i.qty,
          price: p.price,
          variantId: undefined as string | undefined,
          variantSku: undefined as string | undefined,
        };
      }),
    );

    // 1. Απόθεμα — απορρίπτει πριν φτάσει σε πληρωμή. Οι γραμμές με
    // παραλλαγή ελέγχονται ξεχωριστά (το δικό τους stock column), οι
    // υπόλοιπες μέσω του κυρίως inventory table.
    const plainItems = items.filter((i) => !i.variantId);
    const variantItems = items.filter((i) => Boolean(i.variantId));
    await assertStockDb(plainItems);
    await assertVariantStock(
      variantItems.map((i) => ({ variantId: i.variantId as string, qty: i.qty })),
    );

    // 1β. Κωδικός έκπτωσης (προαιρετικός) — επαληθεύεται ξανά εδώ πάνω στο
    // πραγματικό subtotal από τον κατάλογο. Αν δεν είναι πλέον έγκυρος (π.χ.
    // έληξε ή εξαντλήθηκε ανάμεσα στο "Εφαρμογή" του πελάτη και την
    // ολοκλήρωση), η παραγγελία απορρίπτεται καθαρά αντί να προχωρήσει
    // σιωπηλά με λάθος ποσό.
    const rawSubtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
    const resolvedCoupon = data.couponCode
      ? await resolveCoupon(data.couponCode, rawSubtotal)
      : null;

    // 2. Χρήμα — πάντα από τον κατάλογο, ποτέ από τον browser.
    const totals = computeTotals(
      items.map((i) => ({ price: i.price, qty: i.qty })),
      data.payment as PaymentMethod,
      data.shippingMethod,
      resolvedCoupon?.discount ?? 0,
    );

    // Αποθηκεύουμε πρώτα την παραγγελία ως pending, πριν από οποιαδήποτε χρέωση.
    const online = data.payment === "card" || data.payment === "paypal";
    if (online && !data.paymentIntentId) {
      throw new ShopError({
        domain: "payment",
        code: ERROR_CODES.PAYMENT_PROVIDER_FAILED,
        message: "Δεν υπάρχει έγκυρη συνεδρία πληρωμής.",
        status: 402,
      });
    }
    const supabase = getSupabaseAdmin();
    // Ο αριθμός παραγγελίας παράγεται ΠΑΝΤΑ εδώ, ποτέ δεν εμπιστευόμαστε έναν
    // αριθμό που θα έστελνε ο browser (θα μπορούσε να προβλέψει/συγκρουστεί
    // επίτηδες με αριθμό άλλης παραγγελίας). Σε σπάνια σύγκρουση μοναδικότητας
    // (23505) ξαναδοκιμάζουμε με νέο τυχαίο αριθμό.
    let orderNumber = newOrderNumber();
    let insertError: { code?: string; message?: string } | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { error } = await supabase.from("orders").insert({
        number: orderNumber,
        name: data.name,
        email: data.email,
        phone: data.phone,
        address: data.address,
        payment: data.payment,
        shipping_method: data.shippingMethod,
        total: totals.total,
        items,
        paypal_capture_id: null,
        status: STATUS_INITIAL,
        user_id: data.userId ?? null,
        coupon_code: resolvedCoupon?.code ?? null,
        discount: totals.discount,
      });
      if (!error) {
        insertError = null;
        break;
      }
      insertError = error;
      if (error.code === "23505") {
        orderNumber = newOrderNumber();
        continue;
      }
      break;
    }
    if (insertError) {
      logShopError(insertError, { stage: "saveOrderServer.insertPending", number: orderNumber });
      throw new ShopError({
        domain: "order",
        code: ERROR_CODES.ORDER_SAVE_FAILED,
        message: "Δεν ήταν δυνατή η αρχική αποθήκευση της παραγγελίας.",
        status: 500,
        cause: insertError,
      });
    }

    // Η παραγγελία καταχωρήθηκε με την έκπτωση — μετράμε τη χρήση του
    // κωδικού τώρα (best-effort, δεν μπλοκάρει/ακυρώνει την παραγγελία αν
    // αποτύχει το logging-only RPC call).
    if (resolvedCoupon) {
      await incrementCouponUsage(resolvedCoupon.code);
    }

    let captureId: string | null = null;
    let status: OrderStatus = STATUS_INITIAL;
    if (online) {
      // Γράφουμε payment attempt ΠΡΙΝ το capture. Αν η σύνδεση χαθεί στη
      // διάρκεια της χρέωσης, το PayPal order id μένει διαθέσιμο για συμφωνία.
      const { error: attemptError } = await supabase.from("payments").insert({
        order_number: orderNumber,
        provider: "paypal",
        provider_intent_id: data.paymentIntentId,
        amount: totals.total,
        currency: "EUR",
        status: "created",
      });
      if (attemptError) {
        logShopError(attemptError, {
          stage: "saveOrderServer.paymentAttempt",
          number: orderNumber,
        });
        throw new ShopError({
          domain: "payment",
          code: ERROR_CODES.PAYMENT_PROVIDER_FAILED,
          message: "Δεν ήταν δυνατή η ασφαλής καταγραφή της πληρωμής. Δεν έγινε χρέωση.",
          status: 500,
          cause: attemptError,
        });
      }

      const result = await paymentService.capturePayment(
        data.payment as PaymentMethod,
        data.paymentIntentId!,
        totals.total,
      );
      if (!result.ok || !result.transactionId) {
        logShopError(result.error ?? new Error("PayPal capture not verified"), {
          stage: "saveOrderServer.capture",
          number: orderNumber,
          paymentIntentId: data.paymentIntentId,
        });
        throw new ShopError({
          domain: "payment",
          code: ERROR_CODES.PAYMENT_PROVIDER_FAILED,
          message: "Η πληρωμή δεν επιβεβαιώθηκε. Η παραγγελία παραμένει σε εκκρεμότητα για έλεγχο.",
          status: 402,
        });
      }
      // Ξεχωριστός, πιο συγκεκριμένος έλεγχος: ο provider επιβεβαίωσε την
      // πληρωμή, αλλά το ποσό/νόμισμα που χρεώθηκε δεν ταιριάζει με αυτό που
      // περιμέναμε — ύποπτο σενάριο (π.χ. χειραγώγηση αιτήματος) που αξίζει
      // δικό του, ξεχωριστό alert από μια απλή αποτυχία του provider.
      if (
        Math.round((result.amount ?? 0) * 100) !== Math.round(totals.total * 100) ||
        result.currency !== "EUR"
      ) {
        logShopError(
          new Error(
            `Captured amount/currency mismatch: expected ${totals.total} EUR, got ${result.amount} ${result.currency}`,
          ),
          {
            stage: "saveOrderServer.capture",
            number: orderNumber,
            paymentIntentId: data.paymentIntentId,
          },
        );
        throw new ShopError({
          domain: "payment",
          code: ERROR_CODES.PAYMENT_AMOUNT_MISMATCH,
          message: "Η πληρωμή δεν επιβεβαιώθηκε. Η παραγγελία παραμένει σε εκκρεμότητα για έλεγχο.",
          status: 402,
        });
      }
      captureId = result.transactionId;

      const { error: paymentUpdateError } = await supabase
        .from("payments")
        .update({ provider_capture_id: captureId, status: "captured" })
        .eq("order_number", orderNumber)
        .eq("provider_intent_id", data.paymentIntentId);
      if (paymentUpdateError) {
        logShopError(paymentUpdateError, {
          stage: "saveOrderServer.paymentRecord",
          number: orderNumber,
          captureId,
        });
      }

      const { error: paidUpdateError } = await supabase
        .from("orders")
        .update({ status: STATUS_AFTER_PAYMENT, paypal_capture_id: captureId })
        .eq("number", orderNumber);
      if (paidUpdateError) {
        logShopError(paidUpdateError, {
          stage: "saveOrderServer.markPaid",
          number: orderNumber,
          captureId,
        });
        throw new ShopError({
          domain: "order",
          code: ERROR_CODES.ORDER_SAVE_FAILED,
          message:
            "Η πληρωμή ολοκληρώθηκε και καταγράφηκε, αλλά η ενημέρωση της παραγγελίας εκκρεμεί. Επικοινωνήστε με την υποστήριξη.",
          status: 500,
          cause: paidUpdateError,
        });
      }
      status = STATUS_AFTER_PAYMENT;

      try {
        await sendNotification("payment-confirmation", data.email, {
          orderNumber: orderNumber,
          amount: totals.total,
          transactionId: captureId,
        });
      } catch (err) {
        logShopError(err, { stage: "saveOrderServer.paymentConfirmation", number: orderNumber });
      }
    }

    // 4. Μείωση αποθέματος μόνο μετά επιτυχημένη καταχώρηση.
    await decrementStockDb(plainItems);
    await decrementVariantStock(
      variantItems.map((i) => ({ variantId: i.variantId as string, qty: i.qty })),
    );

    // 5. Low-stock ειδοποίηση admin (email μέσω notification service).
    // Σε try/catch: η παραγγελία έχει ήδη αποθηκευτεί και πληρωθεί επιτυχώς —
    // μια αποτυχία αποστολής ειδοποίησης δεν πρέπει να πετάξει σφάλμα στον
    // πελάτη.
    try {
      for (const id of await lowStockIdsDb()) {
        await sendNotification("low-stock", "admin", {
          productId: id,
          threshold: LOW_STOCK_THRESHOLD,
          orderNumber: orderNumber,
        });
      }
    } catch (err) {
      logShopError(err, { stage: "saveOrderServer.lowStockNotification", number: orderNumber });
    }

    // 6. Email επιβεβαίωσης παραγγελίας στον πελάτη. Αν αποτύχει, η
    // παραγγελία έχει ήδη αποθηκευτεί — απλώς το καταγράφουμε.
    try {
      await sendNotification("order-confirmation", data.email, {
        orderNumber: orderNumber,
        total: totals.total,
        items: items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })),
        shippingMethod: data.shippingMethod,
        payment: data.payment,
      });
    } catch (err) {
      logShopError(err, { stage: "saveOrderServer.orderConfirmation", number: orderNumber });
    }

    return { ok: true as const, status, captureId: captureId ?? null, number: orderNumber };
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
        /** Προαιρετικά — συμπληρώνονται από το admin όταν η κατάσταση γίνεται "shipped". */
        trackingNumber: z.string().max(100).optional(),
        carrier: z.string().max(100).optional(),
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
      .select("status, payment, paypal_capture_id, total, email")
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
    // Ίδια κατάσταση με πριν (π.χ. διόρθωση tracking/carrier μετά από ήδη
    // "shipped") δεν είναι lifecycle μετάβαση — επιτρέπεται πάντα.
    const isNewTransition = current.status !== data.status;
    if (isNewTransition) {
      assertTransition(current.status as OrderStatus, data.status);
    }

    // Πραγματική επιστροφή χρημάτων μέσω PayPal — πριν, το "refunded" ήταν
    // απλώς αλλαγή κειμένου στο status, χωρίς να κινείται ποτέ πραγματικό
    // χρήμα. Μόνο για online πληρωμές (card/paypal — και τα δύο δρομολογούνται
    // μέσω PayPal, βλ. payment.service.ts) με πραγματικό capture id. Η
    // τραπεζική κατάθεση (bank) είναι offline — η επιστροφή γίνεται χειροκίνητα
    // από τον ιδιοκτήτη, οπότε απλώς ενημερώνουμε το status.
    if (isNewTransition && data.status === "refunded") {
      const online = current.payment === "card" || current.payment === "paypal";
      if (online && current.paypal_capture_id) {
        const result = await paymentService.refundPayment(
          current.payment as PaymentMethod,
          current.paypal_capture_id,
          Number(current.total),
        );
        if (!result.ok) {
          logShopError(new Error("PayPal refund failed"), {
            stage: "updateOrderStatus.refund",
            number: data.number,
            providerError: result.error,
          });
          throw new ShopError({
            domain: "payment",
            code: ERROR_CODES.PAYMENT_PROVIDER_FAILED,
            message:
              "Η επιστροφή χρημάτων απέτυχε στο PayPal. Η κατάσταση της παραγγελίας ΔΕΝ άλλαξε.",
            status: 502,
          });
        }
      }
    }

    const update: Record<string, unknown> = { status: data.status };
    if (data.trackingNumber !== undefined) update["tracking_number"] = data.trackingNumber;
    if (data.carrier !== undefined) update["carrier"] = data.carrier;

    const { error } = await supabase.from("orders").update(update).eq("number", data.number);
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

    // Email ενημέρωσης αποστολής αν η κατάσταση είναι shipped. Επαναχρησιμοποιεί
    // το ήδη υπάρχον `supabase` instance αντί να δημιουργεί ένα δεύτερο, και
    // τυλίγεται σε try/catch ώστε μια αποτυχία ειδοποίησης να μην σπάσει την
    // ήδη επιτυχημένη ενημέρωση κατάστασης.
    if (data.status === "shipped") {
      try {
        const { data: order } = await supabase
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
      } catch (err) {
        logShopError(err, { stage: "updateOrderStatus.shippingNotification", number: data.number });
      }
    }

    // Email επιβεβαίωσης επιστροφής χρημάτων στον πελάτη.
    if (isNewTransition && data.status === "refunded") {
      try {
        await sendNotification("refund-confirmation", current.email, {
          orderNumber: data.number,
          amount: Number(current.total),
        });
      } catch (err) {
        logShopError(err, { stage: "updateOrderStatus.refundConfirmation", number: data.number });
      }
    }

    return { ok: true as const };
  });

/**
 * Read-only listing of orders for the admin page. Server-only (service-role
 * key), and gated by the ADMIN_PASSWORD env variable — the password is checked
 * here on the server, never trusted from the browser.
 */
const ORDERS_PAGE_SIZE = 50;

/**
 * Σελιδοποιημένη λίστα παραγγελιών για το admin. Πριν, το `.limit(200)` ήταν
 * σκληρό όριο χωρίς καμία σελιδοποίηση — μετά τις πρώτες 200 παραγγελίες οι
 * παλιότερες απλώς δεν εμφανίζονταν ποτέ ξανά. Τώρα δέχεται `page` (0-based)
 * και επιστρέφει επίσης `total` + `hasMore` ώστε το UI να δείχνει "Περισσότερα".
 */
export const listOrders = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({ password: z.string().min(1).max(200), page: z.number().int().min(0).default(0) })
      .parse(d),
  )
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);
    const supabase = getSupabaseAdmin();
    const from = data.page * ORDERS_PAGE_SIZE;
    const to = from + ORDERS_PAGE_SIZE - 1;
    const {
      data: orders,
      error,
      count,
    } = await supabase
      .from("orders")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);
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
    const total = count ?? 0;
    return {
      orders: orders ?? [],
      page: data.page,
      pageSize: ORDERS_PAGE_SIZE,
      total,
      hasMore: from + (orders?.length ?? 0) < total,
    };
  });

/**
 * Οι παραγγελίες ΤΟΥ συνδεδεμένου πελάτη — για τη σελίδα "Οι παραγγελίες μου".
 * Φιλτράρει αυστηρά by user_id ώστε κανένας πελάτης να μη βλέπει παραγγελίες
 * άλλου (δεν υπάρχει password/admin gate εδώ γιατί ο ίδιος ο userId είναι το
 * scope — προέρχεται από το δικό του Supabase session στον browser).
 */
export const listMyOrders = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ accessToken: z.string().min(1), userId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data }) => {
    const supabase = getSupabaseAdmin();
    // Επαληθεύουμε ότι το accessToken ανήκει πράγματι στον userId που ζητήθηκε
    // — χωρίς αυτό, οποιοσδήποτε γνώριζε το UUID ενός πελάτη μπορούσε να
    // διαβάσει τις παραγγελίες του (ίδιο IDOR pattern με το addresses.ts).
    const { data: authData, error: authError } = await supabase.auth.getUser(data.accessToken);
    if (authError || !authData?.user || authData.user.id !== data.userId) {
      throw new ShopError({
        domain: "auth",
        code: ERROR_CODES.UNAUTHORIZED,
        message: "Unauthorized",
        status: 401,
      });
    }
    const { data: orders, error } = await supabase
      .from("orders")
      .select("*")
      .eq("user_id", data.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      logShopError(error, { stage: "listMyOrders" });
      return [];
    }
    return orders ?? [];
  });
