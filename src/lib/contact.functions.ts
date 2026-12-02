import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { sendNotification } from "./notification.service";

/**
 * Υποβολή της φόρμας επικοινωνίας (δημόσιο endpoint, χωρίς login).
 * Αποθηκεύει το μήνυμα στη Supabase και ειδοποιεί το admin email — αντικαθιστά
 * το προηγούμενο `mailto:` hack που απλώς άνοιγε το email client του επισκέπτη.
 * Δεν χρησιμοποιούμε το γενικό `createNotification` εδώ επίτηδες: αυτό το
 * endpoint είναι δημόσιο (ανώνυμοι επισκέπτες), οπότε θέλουμε στενή,
 * αφιερωμένη επικύρωση αντί για ένα γενικό "στείλε οποιαδήποτε ειδοποίηση".
 *
 * Σε δικό του αρχείο (`*.functions.ts`), ακριβώς όπως `orders.functions.ts` —
 * αυτό το naming pattern είναι αυτό που επιτρέπει στο TanStack Start vite
 * plugin να χωρίσει σωστά client/server bundles όταν ένα route component
 * (όπως το `contact.tsx`) καλεί μια server function που εσωτερικά αγγίζει
 * server-only modules (Supabase service-role client). Ένα direct import του
 * `notification.service.ts` μέσα σε route component σπάει το build.
 */
export const submitContactForm = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        name: z.string().min(1).max(200),
        email: z.string().email().max(200),
        subject: z.string().max(200).optional(),
        message: z.string().min(1).max(5000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await sendNotification("contact-message", "admin", {
      name: data.name,
      email: data.email,
      subject: data.subject ?? "",
      message: data.message,
    });
    return { ok: true as const };
  });
