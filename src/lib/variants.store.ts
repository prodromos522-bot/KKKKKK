/**
 * Server-side αλήθεια για τις παραλλαγές προϊόντος (π.χ. "50 ml" / "100 ml"),
 * backed από τον πίνακα Supabase `product_variants`. Ίδια φιλοσοφία με το
 * `coupons.store.ts`/`inventory.store.ts`: ποτέ δεν εμπιστευόμαστε τιμή ή
 * απόθεμα παραλλαγής που στέλνει ο browser — πάντα ξαναδιαβάζουμε εδώ.
 *
 * ΠΡΟΣΟΧΗ (τίμια σημείωση περιορισμού): το απόθεμα παραλλαγής είναι ένα απλό
 * int column (όχι reservation/TTL σύστημα σαν το κυρίως `inventory` table).
 * Η μείωσή του γίνεται με ατομικό SQL conditional update (βλ.
 * `decrement_variant_stock` στο schema.sql) ώστε να μην πέφτει ποτέ κάτω από
 * το μηδέν σε ταυτόχρονες παραγγελίες, αλλά δεν υπάρχει "κράτηση" όσο ο
 * πελάτης βρίσκεται στο checkout (ίδιο trade-off με πριν τη δημιουργία του
 * inventory.store.ts συστήματος για τα κυρίως προϊόντα).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "./supabase.server";
import { ShopError, ERROR_CODES } from "./errors";
import { logShopError } from "./error-log.store";

export interface ResolvedVariant {
  id: string;
  productId: string;
  name: string;
  sku: string;
  price: number | null;
  stock: number;
}

function tryGetSupabase(): SupabaseClient | null {
  try {
    return getSupabaseAdmin();
  } catch (err) {
    logShopError(err, { stage: "variants.store.tryGetSupabase" });
    return null;
  }
}

/** Φέρνει μία παραλλαγή από τη βάση — ρίχνει ShopError αν δεν υπάρχει/δεν ανήκει στο προϊόν. */
export async function resolveVariant(
  productId: string,
  variantId: string,
): Promise<ResolvedVariant> {
  const supabase = tryGetSupabase();
  if (!supabase) {
    throw new ShopError({
      domain: "inventory",
      code: ERROR_CODES.UNKNOWN_PRODUCT,
      message: "Η επιλεγμένη παραλλαγή δεν είναι διαθέσιμη αυτή τη στιγμή.",
      status: 400,
    });
  }
  const { data, error } = await supabase
    .from("product_variants")
    .select("id, product_id, name, sku, price, stock")
    .eq("id", variantId)
    .eq("product_id", productId)
    .eq("active", true)
    .maybeSingle();
  if (error || !data) {
    throw new ShopError({
      domain: "inventory",
      code: ERROR_CODES.UNKNOWN_PRODUCT,
      message: "Η επιλεγμένη παραλλαγή προϊόντος δεν βρέθηκε.",
      status: 400,
    });
  }
  return {
    id: data.id,
    productId: data.product_id,
    name: data.name,
    sku: data.sku,
    price: data.price == null ? null : Number(data.price),
    stock: Number(data.stock),
  };
}

/** Ελέγχει απόθεμα για πολλές παραλλαγές μαζί — fail-open αν η Supabase δεν είναι ρυθμισμένη. */
export async function assertVariantStock(
  items: { variantId: string; qty: number }[],
): Promise<void> {
  if (!items.length) return;
  const supabase = tryGetSupabase();
  if (!supabase) return;
  const ids = items.map((i) => i.variantId);
  const { data, error } = await supabase
    .from("product_variants")
    .select("id, name, stock")
    .in("id", ids);
  if (error) {
    logShopError(error, { stage: "assertVariantStock" });
    return;
  }
  for (const item of items) {
    const row = (data ?? []).find((r) => r.id === item.variantId);
    if (!row || Number(row.stock) < item.qty) {
      throw new ShopError({
        domain: "inventory",
        code: ERROR_CODES.OUT_OF_STOCK,
        message: `Δεν υπάρχει αρκετό απόθεμα για την παραλλαγή "${row?.name ?? item.variantId}".`,
        status: 409,
      });
    }
  }
}

/** Ατομική μείωση αποθέματος μετά από επιτυχημένη παραγγελία — best-effort, fail-open. */
export async function decrementVariantStock(
  items: { variantId: string; qty: number }[],
): Promise<void> {
  const supabase = tryGetSupabase();
  if (!supabase) return;
  for (const item of items) {
    const { error } = await supabase.rpc("decrement_variant_stock", {
      p_variant_id: item.variantId,
      p_qty: item.qty,
    });
    if (error) {
      logShopError(error, { stage: "decrementVariantStock", variantId: item.variantId });
    }
  }
}
