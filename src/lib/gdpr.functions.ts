/**
 * GDPR self-service: export προσωπικών δεδομένων (δικαίωμα φορητότητας,
 * άρθρο 20 ΓΚΠΔ) και διαγραφή λογαριασμού (δικαίωμα διαγραφής, άρθρο 17).
 *
 * Σημείωση σχεδιασμού (όχι bug, συνειδητή επιλογή): η διαγραφή λογαριασμού
 * ΔΕΝ διαγράφει τις ίδιες τις παραγγελίες — τις ανωνυμοποιεί (αφαιρεί
 * όνομα/email/τηλέφωνο/διεύθυνση, αποσυνδέει το user_id), κρατώντας μόνο τα
 * στοιχεία που χρειάζεται η επιχείρηση για λογιστικούς/φορολογικούς λόγους
 * (αριθμός παραγγελίας, προϊόντα, ποσό, ημερομηνία). Η πλήρης διαγραφή θα
 * παραβίαζε την υποχρέωση τήρησης λογιστικών αρχείων· η ανωνυμοποίηση
 * ικανοποιεί το δικαίωμα διαγραφής προσωπικών δεδομένων χωρίς να καταστρέφει
 * οικονομικά αρχεία. Οι διευθύνσεις διαγράφονται πλήρως (δεν έχουν τέτοιο
 * περιορισμό), και ο ίδιος ο λογαριασμός αυθεντικοποίησης (auth.users)
 * διαγράφεται οριστικά.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "./supabase.server";
import { ShopError, ERROR_CODES } from "./errors";
import { logShopError } from "./error-log.store";

const ownerInput = z.object({
  userId: z.string().uuid(),
  accessToken: z.string().min(1),
});

/**
 * Ίδια επαλήθευση ιδιοκτήτη με αυτήν του addresses.ts — ΔΕΝ εισάγεται από
 * εκεί σκόπιμα: ένα plain (όχι createServerFn-wrapped) export που φτάνει σε
 * supabase.server.ts μέσω cross-file import σπάει το client/server bundle
 * split του TanStack Start (ο bundler το εντοπίζει ως "server-only import
 * reachable from client route" και αποτυγχάνει το build), ακόμα κι όταν
 * καλείται μόνο μέσα σε server function handler. Η μικρή διπλή-καταχώρηση
 * εδώ είναι το κόστος για να μείνει κάθε αρχείο σωστά server/client split.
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

/** Κατεβάζει όλα τα προσωπικά δεδομένα του χρήστη ως JSON (δικαίωμα φορητότητας). */
export const exportMyData = createServerFn({ method: "POST" })
  .inputValidator((d) => ownerInput.parse(d))
  .handler(async ({ data }) => {
    await requireOwner(data.accessToken, data.userId);
    const supabase = getSupabaseAdmin();

    const [{ data: addresses, error: addrErr }, { data: orders, error: ordersErr }] =
      await Promise.all([
        supabase.from("addresses").select("*").eq("user_id", data.userId),
        supabase.from("orders").select("*").eq("user_id", data.userId),
      ]);

    if (addrErr || ordersErr) {
      logShopError(addrErr ?? ordersErr, { stage: "exportMyData", userId: data.userId });
      throw new ShopError({
        domain: "auth",
        code: ERROR_CODES.UNKNOWN,
        message: "Δεν ήταν δυνατή η εξαγωγή των δεδομένων σας. Δοκιμάστε ξανά.",
        status: 500,
      });
    }

    return {
      exportedAt: new Date().toISOString(),
      userId: data.userId,
      addresses: addresses ?? [],
      orders: orders ?? [],
    };
  });

/**
 * Διαγράφει οριστικά τον λογαριασμό: διευθύνσεις (πλήρως), ανωνυμοποιεί τις
 * παραγγελίες (βλ. σημείωση πάνω), και διαγράφει τον auth user. Μη
 * αναστρέψιμη ενέργεια — ο client ζητάει ρητή επιβεβαίωση πριν καλέσει αυτό.
 */
export const deleteMyAccount = createServerFn({ method: "POST" })
  .inputValidator((d) => ownerInput.parse(d))
  .handler(async ({ data }) => {
    await requireOwner(data.accessToken, data.userId);
    const supabase = getSupabaseAdmin();

    const { error: addrError } = await supabase
      .from("addresses")
      .delete()
      .eq("user_id", data.userId);
    if (addrError) {
      logShopError(addrError, { stage: "deleteMyAccount.addresses", userId: data.userId });
    }

    const { error: ordersError } = await supabase
      .from("orders")
      .update({
        name: "[διαγραμμένος χρήστης]",
        email: "deleted@example.invalid",
        phone: "",
        address: "[διαγράφηκε]",
        user_id: null,
      })
      .eq("user_id", data.userId);
    if (ordersError) {
      logShopError(ordersError, { stage: "deleteMyAccount.orders", userId: data.userId });
    }

    const { error: userError } = await supabase.auth.admin.deleteUser(data.userId);
    if (userError) {
      logShopError(userError, { stage: "deleteMyAccount.authUser", userId: data.userId });
      throw new ShopError({
        domain: "auth",
        code: ERROR_CODES.UNKNOWN,
        message:
          "Τα δεδομένα σας διαγράφηκαν, αλλά ο ίδιος ο λογαριασμός σύνδεσης δεν ήταν δυνατό να διαγραφεί. Επικοινωνήστε μαζί μας.",
        status: 500,
      });
    }

    return { ok: true as const };
  });
