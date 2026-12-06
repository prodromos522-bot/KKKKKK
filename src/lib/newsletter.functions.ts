import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "./supabase.server";
import { ShopError, ERROR_CODES } from "./errors";
import { logShopError } from "./error-log.store";

/**
 * Εγγραφή email στο newsletter από το footer (δημόσιο endpoint, χωρίς login).
 * Ξεχωριστό από `users.newsletter` (προτίμηση συνδεδεμένου πελάτη) — εδώ
 * δεχόμαστε οποιοδήποτε email, ακόμα κι από ανώνυμο επισκέπτη.
 */
export const subscribeNewsletter = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ email: z.string().email().max(200) }).parse(d))
  .handler(async ({ data }) => {
    const supabase = getSupabaseAdmin();
    // upsert ώστε η επανεγγραφή του ίδιου email να μην πετάει σφάλμα unique constraint
    const { error } = await supabase
      .from("newsletter_subscribers")
      .upsert({ email: data.email }, { onConflict: "email", ignoreDuplicates: true });
    if (error) {
      logShopError(error, { stage: "subscribeNewsletter" });
      throw new ShopError({
        domain: "api",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η εγγραφή στο newsletter.",
        status: 500,
        cause: error,
      });
    }
    return { ok: true as const };
  });
