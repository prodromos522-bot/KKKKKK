/**
 * Βασικό rate limiting ανά IP + ενέργεια για ευαίσθητα server functions του
 * checkout (δημιουργία παραγγελίας, κωδικοί έκπτωσης) — πριν δεν υπήρχε
 * κανένα όριο, οπότε ένα script θα μπορούσε να δοκιμάσει απεριόριστους
 * κωδικούς έκπτωσης (brute force) ή να «χτυπήσει» επανειλημμένα τη δημιουργία
 * παραγγελιών/PayPal orders (π.χ. card testing, άσκοπο φορτίο στο PayPal API).
 *
 * Ίδιο μοτίβο/trade-off με το admin lockout στο errors.ts: fixed-window
 * μετρητής σε μνήμη της τρέχουσας Node διεργασίας. ΤΙΜΙΑ ΣΗΜΕΙΩΣΗ
 * ΠΕΡΙΟΡΙΣΜΟΥ: global ανά process, όχι distributed — μηδενίζεται σε κάθε
 * restart και δεν μοιράζεται ανάμεσα σε πολλαπλά instances πίσω από load
 * balancer. Πραγματική βελτίωση σε σχέση με απεριόριστες προσπάθειες, όχι
 * πλήρες distributed rate limiting (θα χρειαζόταν Redis ή αντίστοιχο).
 */
import { getRequestIP } from "@tanstack/react-start/server";
import { ShopError, ERROR_CODES } from "./errors";

interface Bucket {
  count: number;
  resetAt: number;
}

const BUCKETS = new Map<string, Bucket>();
// Προστασία από απεριόριστη ανάπτυξη του Map σε long-running process με πολλά
// διαφορετικά IPs — ευκαιριακό σκούπισμα ληγμένων εγγραφών.
const MAX_TRACKED_BUCKETS = 20_000;

function sweepExpired(now: number) {
  if (BUCKETS.size < MAX_TRACKED_BUCKETS) return;
  for (const [key, bucket] of BUCKETS) {
    if (bucket.resetAt <= now) BUCKETS.delete(key);
  }
}

/**
 * Ρίχνει ShopError (429) αν η ενέργεια `action` έχει ξεπεράσει `max` φορές
 * μέσα στο τρέχον παράθυρο `windowMs` για το IP του αιτήματος.
 */
export function enforceRateLimit(action: string, opts: { max: number; windowMs: number }): void {
  let ip: string | undefined;
  try {
    ip = getRequestIP({ xForwardedFor: true });
  } catch {
    ip = undefined;
  }
  // Χωρίς αναγνωρίσιμο IP (π.χ. τοπικό dev χωρίς proxy headers) δεν μπλοκάρουμε —
  // fail-open, ίδια φιλοσοφία με τα υπόλοιπα "best-effort" προστασίας εδώ.
  if (!ip) return;

  const now = Date.now();
  sweepExpired(now);
  const key = `${action}:${ip}`;
  const existing = BUCKETS.get(key);

  if (!existing || existing.resetAt <= now) {
    BUCKETS.set(key, { count: 1, resetAt: now + opts.windowMs });
    return;
  }

  existing.count += 1;
  if (existing.count > opts.max) {
    const waitSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    throw new ShopError({
      domain: "api",
      code: ERROR_CODES.RATE_LIMITED,
      message: `Πάρα πολλά αιτήματα. Δοκιμάστε ξανά σε ${waitSec} δευτερόλεπτα.`,
      status: 429,
    });
  }
}
