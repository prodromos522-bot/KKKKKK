import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

const STORAGE_KEY = "servera:cookie-consent";

/**
 * Απλό GDPR cookie-consent banner. Μόνο essential cookies χρησιμοποιούνται
 * αυτή τη στιγμή (καλάθι/wishlist σε localStorage, Supabase Auth session) —
 * δεν υπάρχει analytics/marketing tracking ακόμα, αλλά η νομική υποχρέωση
 * ενημέρωσης ισχύει ανεξάρτητα, οπότε εμφανίζουμε το banner σε κάθε νέο
 * επισκέπτη μέχρι να απαντήσει.
 */
export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (!stored) setVisible(true);
    } catch {
      // localStorage μπορεί να μην είναι διαθέσιμο (private mode κλπ) — δεν μπλοκάρουμε τίποτα.
      setVisible(true);
    }
  }, []);

  function respond(value: "accepted" | "rejected") {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // ok να αποτύχει — απλώς θα ξαναδείξει το banner στην επόμενη επίσκεψη
    }
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Συγκατάθεση cookies"
      className="fixed inset-x-0 bottom-0 z-50 border-t bg-background p-4 shadow-[0_-4px_16px_rgba(0,0,0,0.08)]"
    >
      <div className="mx-auto flex max-w-5xl flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Χρησιμοποιούμε απαραίτητα cookies για τη λειτουργία του καλαθιού και της σύνδεσής σας.
          Δείτε την{" "}
          <Link to="/privacy" className="underline hover:text-foreground">
            Πολιτική Απορρήτου
          </Link>{" "}
          για περισσότερα.
        </p>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={() => respond("rejected")}>
            Απόρριψη
          </Button>
          <Button size="sm" onClick={() => respond("accepted")}>
            Αποδοχή
          </Button>
        </div>
      </div>
    </div>
  );
}
