import { useRef, useState, useEffect } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FreeShippingBar } from "@/components/shop/CartSheet";
import { PaymentLogo } from "@/components/shop/PaymentLogos";
import { PaypalButton } from "@/components/shop/PaypalButton";
import { useCart } from "@/lib/cart";
import { saveOrder, type Order } from "@/lib/orders";
import { saveOrderServer } from "@/lib/orders.functions";
import { authService } from "@/lib/auth.service";
import { userFacingMessage } from "@/lib/errors";
import { paymentOptions } from "@/lib/payments";
import { computeTotals, formatPrice, type PaymentMethod } from "@/lib/pricing";
import { SHIPPING_OPTIONS } from "@/lib/shipping";
import { checkCartStock, reserveCart, releaseCart } from "@/lib/inventory.functions";
import { validateCoupon } from "@/lib/coupons.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/checkout")({
  head: () => ({
    meta: [
      { title: "Ολοκλήρωση αγοράς | SERVERA" },
      {
        name: "description",
        content:
          "Ολοκληρώστε την παραγγελία σας στο SERVERA με κάρτα, PayPal, Apple Pay, Google Pay, Klarna ή αντικαταβολή.",
      },
      { property: "og:title", content: "Ολοκλήρωση αγοράς | SERVERA" },
      { property: "og:description", content: "Ασφαλής ολοκλήρωση παραγγελίας στο SERVERA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CheckoutPage,
});

const field =
  "h-11 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none focus:border-foreground";

function CheckoutPage() {
  // shippingMethod/setShippingMethod ζουν πλέον στο CartContext (κοινόχρηστα
  // με το cart sidebar) αντί για local state εδώ — έτσι το sidebar δείχνει
  // πάντα τα ίδια totals με το checkout, ακόμη κι αν ο πελάτης διαλέξει
  // express.
  const { items, clear, shippingMethod, setShippingMethod } = useCart();
  const [payment, setPayment] = useState<PaymentMethod>("card");
  const [done, setDone] = useState<{ number: string; email: string; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | undefined>(undefined);
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponStatus, setCouponStatus] = useState<"idle" | "checking" | "error">("idle");
  const [couponError, setCouponError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Αν ο πελάτης είναι συνδεδεμένος, η παραγγελία συνδέεται με τον λογαριασμό
  // του (user_id) ώστε να εμφανίζεται στο "Οι παραγγελίες μου" από
  // οποιαδήποτε συσκευή. Guest checkout δουλεύει κανονικά χωρίς αυτό.
  useEffect(() => {
    authService
      .getUser()
      .then((u) => setUserId(u?.id))
      .catch(() => setUserId(undefined));
  }, []);
  const totals = computeTotals(
    items.map((i) => ({ price: i.unitPrice, qty: i.qty })),
    payment,
    shippingMethod,
    coupon?.discount ?? 0,
  );
  const orderLines = items.map((i) => ({
    id: i.product.id,
    qty: i.qty,
    ...(i.variantId ? { variantId: i.variantId } : {}),
  }));
  const onlinePayment = paymentOptions.find((o) => o.id === payment)?.online ?? false;

  async function applyCoupon() {
    const code = couponInput.trim();
    if (!code) return;
    setCouponStatus("checking");
    setCouponError(null);
    try {
      const result = await validateCoupon({
        data: { code, items: orderLines },
      });
      setCoupon({ code: result.code, discount: result.discount });
      setCouponStatus("idle");
    } catch (err) {
      setCoupon(null);
      setCouponStatus("error");
      setCouponError(userFacingMessage(err));
    }
  }

  function removeCoupon() {
    setCoupon(null);
    setCouponInput("");
    setCouponStatus("idle");
    setCouponError(null);
  }

  // Κράτημα αποθέματος όταν ο πελάτης είναι στο checkout (10 λεπτά TTL).
  // Server-authoritative πλέον μέσω inventory.functions.ts -> inventory.store.ts
  // (backed από το ίδιο Supabase `inventory` table που βλέπει και το admin) —
  // πριν αυτό έτρεχε αποκλειστικά στο browser tab του επισκέπτη, χωρίς κανένα
  // πραγματικό αποτέλεσμα πέρα από αυτό το ένα tab.
  useEffect(() => {
    const lines = items.map((i) => ({
      id: i.product.id,
      qty: i.qty,
      ...(i.variantId ? { variantId: i.variantId } : {}),
    }));
    if (lines.length === 0) return;
    let cancelled = false;
    reserveCart({ data: { items: lines } })
      .then((result) => {
        if (!cancelled && !result.ok) setError(result.message ?? "Το απόθεμα δεν επαρκεί.");
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(userFacingMessage(err));
      });
    return () => {
      cancelled = true;
      releaseCart({ data: { items: lines } }).catch(() => {
        // best-effort — αν αποτύχει, το TTL (10 λεπτά) το ελευθερώνει ούτως ή άλλως
      });
    };
  }, [items]);

  // Έλεγχος αποθέματος πάλι πριν την τελική αποθήκευση (αφού μπορεί να άλλαξε στο μεταξύ)
  async function validateStockBeforeOrder() {
    const result = await checkCartStock({ data: { items: orderLines } });
    if (!result.ok) {
      const message = "Το απόθεμα δεν επαρκεί για κάποιο από τα προϊόντα του καλαθιού σας.";
      setError(message);
      throw new Error(message);
    }
  }

  async function completeOrder(paymentIntentId?: string) {
    const form = formRef.current;
    if (!form) return;
    setError(null);
    await validateStockBeforeOrder(); // τελευταίος έλεγχος απόθεματος πριν την παραγγελία
    if (onlinePayment && !paymentIntentId) {
      throw new Error("Δεν βρέθηκε η ταυτότητα της πληρωμής.");
    }
    const f = new FormData(form);
    const name = String(f.get("name"));
    const email = String(f.get("email"));
    const phone = String(f.get("phone"));
    const address = `${f.get("address")}, ${f.get("zip")} ${f.get("city")}`;
    // Ο αριθμός παραγγελίας τον αποφασίζει ΠΑΝΤΑ ο server (saveOrderServer) —
    // δεν εμπιστευόμαστε πλέον κάποιον client-generated αριθμό, ώστε να μην
    // μπορεί κανείς να "κλέψει"/προβλέψει αριθμούς άλλων παραγγελιών.
    const result = await saveOrderServer({
      data: {
        name,
        email,
        phone,
        address,
        payment,
        shippingMethod,
        items: orderLines,
        ...(paymentIntentId ? { paymentIntentId } : {}),
        ...(userId ? { userId } : {}),
        ...(coupon ? { couponCode: coupon.code } : {}),
      },
    });
    const number = result.number;
    const order: Order = {
      number,
      date: new Date().toISOString(),
      name,
      email,
      phone,
      address,
      payment,
      total: totals.total,
      items: items.map((i) => ({
        id: i.product.id,
        brand: i.product.brand,
        name: i.variantName ? `${i.product.name} (${i.variantName})` : i.product.name,
        qty: i.qty,
        price: i.unitPrice,
      })),
    };
    saveOrder(order);
    setDone({ number, email: order.email, total: order.total });
    clear();
    window.scrollTo({ top: 0 });
  }

  if (done) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <CheckCircle2 className="mx-auto size-14 text-new-foreground" />
        <h1 className="mt-4 text-3xl font-extrabold">Ευχαριστούμε για την παραγγελία!</h1>
        <p className="mt-3 text-muted-foreground">
          Αριθμός παραγγελίας <b className="text-foreground">{done.number}</b>. Σύνολο{" "}
          {formatPrice(done.total)}. Θα σας ενημερώσουμε στο {done.email}.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Button asChild variant="outline">
            <Link to="/account">Οι παραγγελίες μου</Link>
          </Button>
          <Button asChild>
            <Link to="/">Συνέχεια αγορών</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="text-2xl font-bold">Το καλάθι σας είναι άδειο</h1>
        <Button asChild className="mt-6">
          <Link to="/">Συνέχεια αγορών</Link>
        </Button>
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      className="mx-auto grid max-w-7xl gap-10 px-4 py-8 lg:grid-cols-[1fr_380px]"
      onSubmit={(e) => {
        e.preventDefault();
        // Online methods (card/PayPal) complete through the PayPal buttons' onApprove
        // callback instead, once the payment is actually captured.
        if (!onlinePayment) {
          completeOrder().catch(() => {
            // το error state έχει ήδη ενημερωθεί μέσα στο completeOrder/validateStockBeforeOrder
          });
        }
      }}
    >
      <div className="space-y-10">
        {error && (
          <p
            className="rounded-sm border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
            role="alert"
          >
            {error}
          </p>
        )}
        <h1 className="text-3xl font-extrabold tracking-tight">Ολοκλήρωση αγοράς</h1>
        <section>
          <h2 className="mb-4 text-lg font-bold">1. Στοιχεία αποστολής</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              name="name"
              required
              placeholder="Ονοματεπώνυμο"
              aria-label="Ονοματεπώνυμο"
              className={field}
            />
            <input
              name="phone"
              required
              type="tel"
              pattern="[0-9+()\-\s]{7,20}"
              title="Εισάγετε έγκυρο αριθμό τηλεφώνου (7-20 χαρακτήρες, ψηφία/+/-/κενά)"
              placeholder="Τηλέφωνο (π.χ. 6912345678)"
              aria-label="Τηλέφωνο"
              className={field}
            />
            <input
              name="email"
              required
              type="email"
              placeholder="Email"
              aria-label="Email"
              className={cn(field, "sm:col-span-2")}
            />
            <input
              name="address"
              required
              placeholder="Οδός και αριθμός"
              aria-label="Διεύθυνση"
              className={cn(field, "sm:col-span-2")}
            />
            <input name="city" required placeholder="Πόλη" aria-label="Πόλη" className={field} />
            <input
              name="zip"
              required
              pattern="[0-9 ]{5,6}"
              placeholder="Τ.Κ."
              aria-label="Ταχυδρομικός κώδικας"
              className={field}
            />
          </div>
        </section>
        <section>
          <h2 className="mb-4 text-lg font-bold">2. Τρόπος πληρωμής</h2>
          <div className="space-y-2" role="radiogroup" aria-label="Τρόπος πληρωμής">
            {paymentOptions.map((o) => (
              <label
                key={o.id}
                className={cn(
                  "flex items-center gap-4 rounded-sm border p-4 transition",
                  o.soon ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                  !o.soon &&
                    (payment === o.id
                      ? "border-foreground bg-surface"
                      : "hover:border-foreground/40"),
                )}
              >
                <input
                  type="radio"
                  name="payment"
                  value={o.id}
                  checked={payment === o.id}
                  onChange={() => setPayment(o.id)}
                  disabled={o.soon}
                  className="size-4 accent-foreground"
                />
                <span className="flex-1">
                  <span className="block text-sm font-semibold">
                    {o.label}
                    {o.soon && (
                      <span className="ml-2 rounded-sm bg-muted px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                        Σύντομα
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-muted-foreground">{o.note}</span>
                </span>
                <span className="hidden gap-1 sm:flex">
                  {o.logos.map((l) => (
                    <PaymentLogo key={l} id={l} />
                  ))}
                </span>
              </label>
            ))}
          </div>
          {payment === "bank" && (
            <p className="mt-4 rounded-sm bg-surface p-4 text-sm">
              Θα λάβετε τα στοιχεία του τραπεζικού λογαριασμού στο email σας μετά την παραγγελία.
            </p>
          )}
        </section>
      </div>

      <aside className="h-fit space-y-4 rounded-sm border p-5 lg:sticky lg:top-40">
        <h2 className="text-lg font-bold">Η παραγγελία σας</h2>
        <ul className="divide-y text-sm">
          {items.map(({ product: p, qty, unitPrice, variantId, variantName }) => (
            <li key={`${p.id}:${variantId ?? ""}`} className="flex items-center gap-3 py-3">
              <img src={p.image} alt="" className="size-12 rounded-sm border object-contain p-1" />
              <span className="flex-1">
                {qty}× <b>{p.brand}</b> {p.name}
                {variantName ? ` (${variantName})` : ""}
              </span>
              <span className="font-semibold">{formatPrice(unitPrice * qty)}</span>
            </li>
          ))}
        </ul>
        <h3 className="mt-6 mb-2 text-sm font-semibold">Αποστολή</h3>
        <div className="space-y-2">
          {SHIPPING_OPTIONS.map((opt) => {
            const isFree = totals.subtotal > 65;
            const effectiveCost = isFree ? 0 : opt.cost;
            const isSelected = shippingMethod === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setShippingMethod(opt.id)}
                className={cn(
                  "w-full flex items-center justify-between gap-2 rounded-sm border p-3 text-sm transition",
                  isSelected
                    ? "border-primary bg-primary/50"
                    : "border-input hover:border-primary/30",
                )}
              >
                <div className="flex-1">
                  <div className="flex justify-between">
                    <span className="font-medium">{opt.label}</span>
                    <span>{isFree ? "Δωρεάν" : formatPrice(effectiveCost)}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">{opt.note}</span>
                </div>
                {isSelected && <span className="text-primary">✓</span>}
              </button>
            );
          })}
          {totals.subtotal > 0 && totals.subtotal <= 65 && (
            <p className="text-xs text-muted-foreground text-center">
              Δωρεάν αποστολή για παραγγελίες άνω των 65 €
            </p>
          )}
        </div>
        <FreeShippingBar />
        <div>
          {coupon ? (
            <div className="flex items-center justify-between rounded-sm border border-new bg-new/40 p-3 text-sm text-new-foreground">
              <span>
                Κωδικός <b>{coupon.code}</b> εφαρμόστηκε
              </span>
              <button
                type="button"
                onClick={removeCoupon}
                className="text-xs font-semibold underline underline-offset-2"
              >
                Αφαίρεση
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                name="couponCode"
                id="checkout-coupon-code"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="Κωδικός έκπτωσης"
                aria-label="Κωδικός έκπτωσης"
                autoComplete="off"
                className={cn(field, "h-10 flex-1")}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => void applyCoupon()}
                disabled={couponStatus === "checking" || !couponInput.trim()}
              >
                {couponStatus === "checking" ? "..." : "Εφαρμογή"}
              </Button>
            </div>
          )}
          {couponError && <p className="mt-1 text-xs text-destructive">{couponError}</p>}
        </div>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span>Υποσύνολο</span>
            <span>{formatPrice(totals.subtotal)}</span>
          </div>
          {totals.discount > 0 && (
            <div className="flex justify-between text-new-foreground">
              <span>Έκπτωση</span>
              <span>-{formatPrice(totals.discount)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Αποστολή</span>
            <span>{totals.shipping === 0 ? "Δωρεάν" : formatPrice(totals.shipping)}</span>
          </div>
          <div className="flex justify-between border-t pt-3 text-lg font-extrabold">
            <span>Σύνολο</span>
            <span>{formatPrice(totals.total)}</span>
          </div>
        </div>
        <label className="flex items-start gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            name="termsAccepted"
            required
            aria-label="Αποδοχή όρων χρήσης και πολιτικής απορρήτου"
            className="mt-0.5 size-4 accent-foreground"
          />
          <span>
            Έχω διαβάσει και αποδέχομαι τους{" "}
            <Link to="/terms" target="_blank" className="underline hover:text-foreground">
              Όρους Χρήσης
            </Link>{" "}
            και την{" "}
            <Link to="/privacy" target="_blank" className="underline hover:text-foreground">
              Πολιτική Απορρήτου
            </Link>
            .
          </span>
        </label>
        {onlinePayment ? (
          <PaypalButton
            key={`${payment}-${coupon?.code ?? ""}`}
            funding={payment === "card" ? "card" : "paypal"}
            items={orderLines}
            shippingMethod={shippingMethod}
            {...(coupon ? { couponCode: coupon.code } : {})}
            validate={() => formRef.current?.reportValidity() ?? false}
            onPaid={async (orderId) => {
              try {
                await completeOrder(orderId);
              } catch (err) {
                setError(userFacingMessage(err));
                throw err;
              }
            }}
          />
        ) : (
          <Button type="submit" size="xl" variant="sale" className="w-full">
            <Lock /> Ολοκλήρωση παραγγελίας
          </Button>
        )}
        <p className="text-center text-xs text-muted-foreground">
          Ασφαλής πληρωμή · Επιστροφή εντός 90 ημερών
        </p>
      </aside>
    </form>
  );
}
