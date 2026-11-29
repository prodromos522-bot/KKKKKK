/**
 * Address book — server-only functions (service-role key).
 * Χρησιμοποιούν Supabase πίνακα `addresses` (υπάρχει ήδη στο schema.sql).
 * Ο client καλεί τις server functions από το account.tsx.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "./supabase.server";
import { ShopError, ERROR_CODES, logShopError } from "./errors";

const addressInput = z.object({
  userId: z.string().uuid(),
  label: z.string().min(1).max(50).optional(),
  street: z.string().min(1).max(200),
  city: z.string().min(1).max(100),
  zip: z.string().min(1).max(20),
  isDefault: z.boolean().optional(),
});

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

/** Φορτώνει όλες τις διευθύνσεις ενός χρήστη. */
export const listAddresses = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const supabase = getSupabaseAdmin();
    const { data: addresses, error } = await supabase
      .from<Address>("addresses")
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
    return addresses ?? [];
  });

/** Δημιουργεί νέα διεύθυνση. Αν isDefault=true, απενεργοποιεί τις προηγούμενες. */
export const createAddress = createServerFn({ method: "POST" })
  .inputValidator((d) => addressInput.parse(d))
  .handler(async ({ data }) => {
    const supabase = getSupabaseAdmin();
    if (data.isDefault) {
      await supabase.from("addresses").update({ is_default: false }).eq("user_id", data.userId);
    }
    const { data: address, error } = await supabase
      .from<Address>("addresses")
      .insert({ ...data, user_id: data.userId })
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
    return address;
  });

/** Ενημερώνει μια υφισταμένη διεύθυνση. */
export const updateAddress = createServerFn({ method: "POST" })
  .inputValidator(
    (d) =>
      z
        .object({
          addressId: z.string().uuid(),
          userId: z.string().uuid(),
          label: z.string().min(1).max(50).optional(),
          street: z.string().min(1).max(200),
          city: z.string().min(1).max(100),
          zip: z.string().min(1).max(20),
          isDefault: z.boolean().optional(),
        })
        .parse(d),
  )
  .handler(async ({ data }) => {
    const supabase = getSupabaseAdmin();
    if (data.isDefault) {
      await supabase
        .from("addresses")
        .update({ is_default: false })
        .eq("user_id", data.userId);
    }
    const { data: address, error } = await supabase
      .from<Address>("addresses")
      .update({
        label: data.label,
        street: data.street,
        city: data.city,
        zip: data.zip,
        is_default: data.isDefault,
      })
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
    return address;
  });

/** Διαγράφει μια διεύθυνση. */
export const deleteAddress = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ addressId: z.string().uuid(), userId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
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
  .inputValidator((d) => z.object({ addressId: z.string().uuid(), userId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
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