/**
 * Address book — server-only functions (service-role key).
 * Χρησιμοποιούν Supabase πίνακα `addresses` (υπάρχει ήδη στο schema.sql).
 * Ο client καλεί τις server functions από το account.tsx.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "./supabase.server";
import { ShopError, ERROR_CODES } from "./errors";
import { logShopError } from "./error-log.store";

export interface Address {
  id: string;
  user_id: string;
  label: string | null;
  street: string;
  city: string;
  zip: string;
  is_default: boolean;
  created_at: string;
}

/**
 * Επαληθεύει ότι το δοθέν accessToken (Supabase session JWT) ανήκει πράγματι
 * στον χρήστη με id === userId, πριν επιτραπεί οποιαδήποτε ανάγνωση/εγγραφή
 * στις διευθύνσεις του — χωρίς αυτό, οποιοσδήποτε μπορούσε να διαβάσει ή να
 * τροποποιήσει τις διευθύνσεις άλλου χρήστη γνωρίζοντας απλώς το UUID του
 * (IDOR).
 */
async function requireOwner(accessToken: string, userId: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.auth.getUser(accessToken);
  if (error || !data?.user || data.user.id !== userId) {
    throw new ShopError({
      domain: "auth",
      code: ERROR_CODES.AUTH_REQUIRED,
      message: "Μη εξουσιοδοτημένη πρόσβαση.",
      status: 401,
    });
  }
}

const addressInput = z.object({
  accessToken: z.string().min(1),
  userId: z.string().uuid(),
  label: z.string().min(1).max(50).optional(),
  street: z.string().min(1).max(200),
  city: z.string().min(1).max(100),
  zip: z.string().min(1).max(20),
  isDefault: z.boolean().optional(),
});

/** Φορτώνει όλες τις διευθύνσεις ενός χρήστη. */
export const listAddresses = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ accessToken: z.string().min(1), userId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data }) => {
    await requireOwner(data.accessToken, data.userId);
    const supabase = getSupabaseAdmin();
    const { data: addresses, error } = await supabase
      .from("addresses")
      .select("*")
      .eq("user_id", data.userId)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) {
      logShopError(error, { stage: "listAddresses" });
      throw new ShopError({
        domain: "api",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η φόρτωση των διευθύνσεων.",
        status: 500,
        cause: error,
      });
    }
    return (addresses ?? []) as Address[];
  });

/** Δημιουργεί νέα διεύθυνση. Αν isDefault=true, απενεργοποιεί τις προηγούμενες. */
export const createAddress = createServerFn({ method: "POST" })
  .inputValidator((d) => addressInput.parse(d))
  .handler(async ({ data }) => {
    await requireOwner(data.accessToken, data.userId);
    const supabase = getSupabaseAdmin();
    if (data.isDefault) {
      await supabase.from("addresses").update({ is_default: false }).eq("user_id", data.userId);
    }
    // Explicit snake_case payload — ποτέ spread του raw `data` (που περιέχει
    // camelCase userId/isDefault/accessToken, στήλες που δεν υπάρχουν στον
    // πίνακα· το PostgREST θα απέρριπτε το insert).
    const { data: address, error } = await supabase
      .from("addresses")
      .insert({
        user_id: data.userId,
        label: data.label ?? null,
        street: data.street,
        city: data.city,
        zip: data.zip,
        is_default: data.isDefault ?? false,
      })
      .select()
      .single();
    if (error) {
      logShopError(error, { stage: "createAddress" });
      throw new ShopError({
        domain: "api",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η αποθήκευση της διεύθυνσης.",
        status: 500,
        cause: error,
      });
    }
    return address as Address;
  });

/** Ενημερώνει μια υφισταμένη διεύθυνση. */
export const updateAddress = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        accessToken: z.string().min(1),
        addressId: z.string().uuid(),
        userId: z.string().uuid(),
        label: z.string().min(1).max(50).optional(),
        street: z.string().min(1).max(200).optional(),
        city: z.string().min(1).max(100).optional(),
        zip: z.string().min(1).max(20).optional(),
        isDefault: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireOwner(data.accessToken, data.userId);
    const supabase = getSupabaseAdmin();
    if (data.isDefault) {
      await supabase.from("addresses").update({ is_default: false }).eq("user_id", data.userId);
    }
    // Μόνο τα πεδία που δόθηκαν πραγματικά — ποτέ undefined στο update
    // object, αλλιώς το supabase-js το σειριοποιεί ως null και σβήνει την
    // υπάρχουσα τιμή της στήλης.
    const patch: Record<string, unknown> = {};
    if (data.label !== undefined) patch["label"] = data.label;
    if (data.street !== undefined) patch["street"] = data.street;
    if (data.city !== undefined) patch["city"] = data.city;
    if (data.zip !== undefined) patch["zip"] = data.zip;
    if (data.isDefault !== undefined) patch["is_default"] = data.isDefault;

    const { data: address, error } = await supabase
      .from("addresses")
      .update(patch)
      .eq("id", data.addressId)
      .eq("user_id", data.userId)
      .select()
      .single();
    if (error) {
      logShopError(error, { stage: "updateAddress" });
      throw new ShopError({
        domain: "api",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η ενημέρωση της διεύθυνσης.",
        status: 500,
        cause: error,
      });
    }
    return address as Address;
  });

/** Διαγράφει μια διεύθυνση. */
export const deleteAddress = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        accessToken: z.string().min(1),
        addressId: z.string().uuid(),
        userId: z.string().uuid(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireOwner(data.accessToken, data.userId);
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from("addresses")
      .delete()
      .eq("id", data.addressId)
      .eq("user_id", data.userId);
    if (error) {
      logShopError(error, { stage: "deleteAddress" });
      throw new ShopError({
        domain: "api",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η διαγραφή της διεύθυνσης.",
        status: 500,
        cause: error,
      });
    }
    return { ok: true };
  });

/** Ορίζει προεπιλεγμένη διεύθυνση για τον χρήστη. */
export const setDefaultAddress = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        accessToken: z.string().min(1),
        addressId: z.string().uuid(),
        userId: z.string().uuid(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireOwner(data.accessToken, data.userId);
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from("addresses")
      .update({ is_default: false })
      .eq("user_id", data.userId);
    if (error) {
      logShopError(error, { stage: "setDefaultAddress.reset" });
      throw new ShopError({
        domain: "api",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η αλλαγή της προεπιλεγμένης διεύθυνσης.",
        status: 500,
        cause: error,
      });
    }
    const { error: setError } = await supabase
      .from("addresses")
      .update({ is_default: true })
      .eq("id", data.addressId)
      .eq("user_id", data.userId);
    if (setError) {
      logShopError(setError, { stage: "setDefaultAddress.set" });
      throw new ShopError({
        domain: "api",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η αλλαγή της προεπιλεγμένης διεύθυνσης.",
        status: 500,
        cause: setError,
      });
    }
    return { ok: true };
  });
