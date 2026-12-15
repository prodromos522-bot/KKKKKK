/**
 * Client-side hook για εμφάνιση αποθέματος ("μόνο X απομένουν" / "Εξαντλήθηκε")
 * πάνω σε κάρτες προϊόντων και στη σελίδα προϊόντος.
 *
 * Το ProductCard εμφανίζεται δεκάδες φορές ταυτόχρονα σε ένα grid — αν κάθε
 * κάρτα έκανε το δικό της server call θα ήταν N+1 request ανά σελίδα. Αντί
 * να αλλάξουμε κάθε σελίδα λίστας (ProductResults/ProductRail/wishlist.tsx)
 * για να περάσει batched δεδομένα, αυτό το module μαζεύει (batches) όλα τα
 * αιτήματα που φτάνουν μέσα στο ίδιο "κύμα" renders (ένα macrotask) και κάνει
 * ΕΝΑ μόνο server call για όλα μαζί, μέσω του ήδη υπάρχοντος δημόσιου
 * `checkCartStock` endpoint (δεν χρειάζεται νέο server function/admin password).
 */
import { useEffect, useState } from "react";
import { checkCartStock } from "./inventory.functions";

type Resolver = (available: number) => void;

let pendingIds = new Set<string>();
let pendingResolvers = new Map<string, Resolver[]>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  const ids = [...pendingIds];
  const resolvers = pendingResolvers;
  pendingIds = new Set();
  pendingResolvers = new Map();
  flushTimer = null;
  if (ids.length === 0) return;

  try {
    const { checks } = await checkCartStock({
      data: { items: ids.map((id) => ({ id, qty: 1 })) },
    });
    const byId = new Map(checks.map((c) => [c.id, c.available]));
    for (const id of ids) {
      const available = byId.get(id) ?? 9999;
      for (const resolve of resolvers.get(id) ?? []) resolve(available);
    }
  } catch {
    // Fail-open: αν αποτύχει ο έλεγχος αποθέματος, μην εμποδίσεις την
    // εμφάνιση της σελίδας — απλά μην δείξεις badge (άφθονο ως default).
    for (const id of ids) {
      for (const resolve of resolvers.get(id) ?? []) resolve(9999);
    }
  }
}

function requestStock(id: string): Promise<number> {
  return new Promise((resolve) => {
    pendingIds.add(id);
    const list = pendingResolvers.get(id) ?? [];
    list.push(resolve);
    pendingResolvers.set(id, list);
    if (!flushTimer) flushTimer = setTimeout(() => void flush(), 30);
  });
}

/** `null` = άγνωστο ακόμα (πριν επιστρέψει ο server). 9999 σημαίνει "άφθονο", δεν εμφανίζεται badge. */
export function useStockBadge(productId: string): number | null {
  const [available, setAvailable] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    void requestStock(productId).then((a) => {
      if (!cancelled) setAvailable(a);
    });
    return () => {
      cancelled = true;
    };
  }, [productId]);
  return available;
}

/** Κάτω από αυτό το όριο δείχνουμε "μόνο X απομένουν" (μηνύμα επείγοντος για τον πελάτη). */
export const LOW_STOCK_BADGE_THRESHOLD = 5;
