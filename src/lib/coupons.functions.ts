import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getProduct } from "./products";
import { subtotalOf } from "./pricing";
import { resolveCoupon } from "./coupons.store";
import { resolveVariant } from "./variants.store";
import { enforceRateLimit } from "./rate-limit.server";
import { getSupabaseAdmin } from "./supabase.server";
import { ShopError, ERROR_CODES, requireAdminPassword } from "./errors";
import { logShopError } from "./error-log.store";

const cartLines = z
  .array(
    z.object({
      id: z.string().min(1).max(100),
      qty: z.number().int().min(1).max(99),
      variantId: z.string().uuid().optional(),
    }),
  )
  .min(1)
  .max(100);

/**
 * Δημόσιο endpoint — ο πελάτης το καλεί στο checkout όταν πατάει "Εφαρμογή"
 * στο πεδίο κωδικού έκπτωσης, για να δει αμέσως αν ισχύει και πόσο
 * εκπτώνει. Το subtotal υπολογίζεται ΠΑΝΤΑ από τον κατάλογο (ποτέ από τον
 * browser) — ίδια λογική με saveOrderServer/createPaypalOrder.
 */
export const validateCoupon = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ code: z.string().min(1).max(50), items: cartLines }).parse(d))
  .handler(async ({ data }) => {
    // Αποτρέπει brute-force δοκιμή πολλών κωδικών έκπτωσης από το ίδιο IP.
    enforceRateLimit("coupons/validate", { max: 20, windowMs: 60_000 });
    const lines = await Promise.all(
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
        if (i.variantId) {
          const variant = await resolveVariant(p.id, i.variantId);
          return { price: variant.price ?? p.price, qty: i.qty };
        }
        return { price: p.price, qty: i.qty };
      }),
    );
    const subtotal = subtotalOf(lines);
    const resolved = await resolveCoupon(data.code, subtotal);
    return {
      ok: true as const,
      code: resolved.code,
      type: resolved.type,
      discount: resolved.discount,
    };
  });

/** Admin: δημιουργία νέου κωδικού έκπτωσης. */
export const createCoupon = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        password: z.string().min(1).max(200),
        code: z.string().min(2).max(50),
        type: z.enum(["percent", "fixed"]),
        value: z.number().positive().max(100000),
        minSpend: z.number().min(0).max(100000).default(0),
        expiresAt: z.string().datetime().optional(),
        maxUses: z.number().int().positive().max(1_000_000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);
    if (data.type === "percent" && data.value > 100) {
      throw new ShopError({
        domain: "order",
        code: ERROR_CODES.VALIDATION_FAILED,
        message: "Η ποσοστιαία έκπτωση δεν μπορεί να ξεπερνά το 100%.",
        status: 400,
      });
    }
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("coupons").insert({
      code: data.code.trim().toUpperCase(),
      type: data.type,
      value: data.value,
      min_spend: data.minSpend,
      expires_at: data.expiresAt ?? null,
      max_uses: data.maxUses ?? null,
    });
    if (error) {
      logShopError(error, { stage: "createCoupon", code: data.code });
      throw new ShopError({
        domain: "order",
        code: ERROR_CODES.VALIDATION_FAILED,
        message:
          error.code === "23505"
            ? "Υπάρχει ήδη κωδικός με αυτό το όνομα."
            : "Δεν ήταν δυνατή η δημιουργία του κωδικού.",
        status: error.code === "23505" ? 409 : 500,
        cause: error,
      });
    }
    return { ok: true as const };
  });

/** Admin: λίστα όλων των κωδικών έκπτωσης. */
export const listCoupons = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);
    const supabase = getSupabaseAdmin();
    const { data: coupons, error } = await supabase
      .from("coupons")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      logShopError(error, { stage: "listCoupons" });
      throw new ShopError({
        domain: "order",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η φόρτωση των κωδικών έκπτωσης.",
        status: 500,
        cause: error,
      });
    }
    return coupons ?? [];
  });

/** Admin: ενεργοποίηση/απενεργοποίηση κωδικού. */
export const setCouponActive = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        password: z.string().min(1).max(200),
        code: z.string().min(1).max(50),
        active: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from("coupons")
      .update({ active: data.active })
      .ilike("code", data.code);
    if (error) {
      logShopError(error, { stage: "setCouponActive", code: data.code });
      throw new ShopError({
        domain: "order",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η ενημέρωση του κωδικού.",
        status: 500,
        cause: error,
      });
    }
    return { ok: true as const };
  });
