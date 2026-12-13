import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "./supabase.server";
import { getProduct, products, type Product } from "./products";
import { ShopError, ERROR_CODES, requireAdminPassword, userFacingMessage } from "./errors";
import { checkStockDb, reserveCartStockDb, releaseCartStockDb } from "./inventory.store";

const cartLines = z
  .array(z.object({ id: z.string().min(1).max(100), qty: z.number().int().min(1).max(99) }))
  .min(1)
  .max(100);

interface InventoryRow {
  product_id: string;
  sku: string | null;
  stock: number;
  reserved: number;
  low_stock_threshold: number;
}

export interface InventoryItem extends Product {
  stock: number;
  reserved: number;
  available: number;
  sku: string | null;
  low_stock_threshold: number;
}

/** Λήψη όλου του καταλόγου με τρέχον απόθεμα από Supabase. */
export const listInventory = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);

    const supabase = getSupabaseAdmin();
    const { data: rows, error } = await supabase
      .from("inventory")
      .select("*")
      .order("product_id", { ascending: true });

    if (error) {
      throw new ShopError({
        domain: "inventory",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η φόρτωση του αποθέματος.",
        status: 500,
        cause: error,
      });
    }

    // Ξεκινάμε από τον κατάλογο (όχι μόνο από τις υπάρχουσες γραμμές του πίνακα
    // inventory) ώστε προϊόντα που δεν έχουν ακόμα γραμμή στο Supabase να
    // εμφανίζονται κι αυτά στο admin inventory — αλλιώς δεν θα μπορούσε ποτέ
    // να οριστεί το αρχικό τους stock. Default: stock 0, reserved 0.
    const rowsByProductId = new Map<string, InventoryRow>(
      (rows ?? []).map((row: InventoryRow) => [row.product_id, row]),
    );

    const inventory: InventoryItem[] = products.map((product) => {
      const row = rowsByProductId.get(product.id);
      const stock = row ? Number(row.stock) : 0;
      const reserved = row ? Number(row.reserved) : 0;
      return {
        ...product,
        stock,
        reserved,
        available: Math.max(0, stock - reserved),
        sku: row?.sku ?? null,
        low_stock_threshold: row ? Number(row.low_stock_threshold) : 3,
      };
    });

    return inventory;
  });

/** Ενημέρωση αποθέματος για ένα προϊόν. */
export const updateInventoryStock = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        password: z.string().min(1).max(200),
        productId: z.string().min(1).max(100),
        stock: z.number().int().min(0),
        reserved: z.number().int().min(0).optional(),
        lowStockThreshold: z.number().int().min(0).optional(),
        sku: z.string().max(100).optional().nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    requireAdminPassword(data.password);

    const product = getProduct(data.productId);
    if (!product) {
      throw new ShopError({
        domain: "inventory",
        code: ERROR_CODES.UNKNOWN_PRODUCT,
        message: "Το προϊόν δεν υπάρχει στον κατάλογο.",
        status: 404,
      });
    }

    const supabase = getSupabaseAdmin();
    // Αν δεν δόθηκε ρητά reserved, κρατάμε την υπάρχουσα τιμή (merge) αντί να
    // τη μηδενίζουμε — μια απλή αλλαγή stock από το admin δεν πρέπει να χάνει
    // τα ήδη κρατημένα τεμάχια πελατών στο checkout.
    let reserved = data.reserved;
    if (reserved === undefined) {
      const { data: existing } = await supabase
        .from("inventory")
        .select("reserved")
        .eq("product_id", data.productId)
        .maybeSingle();
      reserved = existing ? Number(existing.reserved) : 0;
    }
    const { error } = await supabase.from("inventory").upsert(
      {
        product_id: data.productId,
        sku: data.sku ?? null,
        stock: data.stock,
        reserved,
        low_stock_threshold: data.lowStockThreshold ?? 3,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "product_id" },
    );

    if (error) {
      throw new ShopError({
        domain: "inventory",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η ενημέρωση του αποθέματος.",
        status: 500,
        cause: error,
      });
    }

    return { ok: true };
  });

/**
 * Έλεγχος διαθεσιμότητας καλαθιού (δημόσιο endpoint, χωρίς login) —
 * αντικαθιστά το προηγούμενο client-side `assertStock` από
 * `inventory.service.ts`, που έτρεχε μέσα στο browser tab του επισκέπτη και
 * άρα δεν είχε κανένα πραγματικό νόημα (μηδενιζόταν σε κάθε reload και δεν
 * ήταν συγχρονισμένο με κανέναν άλλο πελάτη ή με το admin panel).
 */
export const checkCartStock = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ items: cartLines }).parse(d))
  .handler(async ({ data }) => {
    const checks = await checkStockDb(data.items);
    return { checks, ok: checks.every((c) => c.inStock) };
  });

/** Κράτημα αποθέματος όταν ο πελάτης μπαίνει στο checkout (10 λεπτά TTL δεν τηρείται ακόμα server-side — βλ. σημείωση παρακάτω). */
export const reserveCart = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ items: cartLines }).parse(d))
  .handler(async ({ data }) => {
    try {
      await reserveCartStockDb(data.items);
      return { ok: true as const };
    } catch (err: unknown) {
      return { ok: false as const, message: userFacingMessage(err) };
    }
  });

/** Απελευθέρωση κρατήματος (όταν ο πελάτης φεύγει από το checkout χωρίς να ολοκληρώσει). */
export const releaseCart = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ items: cartLines }).parse(d))
  .handler(async ({ data }) => {
    await releaseCartStockDb(data.items);
    return { ok: true as const };
  });
