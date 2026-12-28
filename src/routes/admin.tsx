import { useState, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Lock, LogOut, Package, Edit3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listOrders, updateOrderStatus } from "@/lib/orders.functions";
import { listInventory, updateInventoryStock } from "@/lib/inventory.functions";
import { listCoupons, createCoupon, setCouponActive } from "@/lib/coupons.functions";
import { paymentOptions } from "@/lib/payments";
import { formatPrice } from "@/lib/pricing";
import { ORDER_STATUSES, STATUS_LABELS, type OrderStatus } from "@/lib/order-status";
import type { InventoryItem } from "@/lib/inventory.functions";
import { cn } from "@/lib/utils";
import { userFacingMessage } from "@/lib/errors";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "Παραγγελίες (διαχείριση) | SERVERA" }, { name: "robots", content: "noindex" }],
  }),
  component: AdminPage,
});

/** Shape of one line item as stored in the Supabase `items` JSONB column. */
interface OrderItem {
  id: string;
  brand: string;
  name: string;
  qty: number;
  price: number;
}

interface OrderRow {
  id: string;
  number: string;
  created_at: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  payment: string;
  /** Supabase returns `numeric` columns as strings — normalize with Number(). */
  total: number | string;
  items: OrderItem[] | null;
  paypal_capture_id: string | null;
  status?: string;
  tracking_number?: string | null;
  carrier?: string | null;
}

interface CouponRow {
  code: string;
  type: "percent" | "fixed";
  value: number | string;
  min_spend: number | string;
  expires_at: string | null;
  max_uses: number | null;
  used_count: number;
  active: boolean;
}

const field =
  "h-11 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none focus:border-foreground";

type AdminTab = "orders" | "inventory" | "coupons";

function AdminPage() {
  const [password, setPassword] = useState("");
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [ordersPage, setOrdersPage] = useState(0);
  const [ordersHasMore, setOrdersHasMore] = useState(false);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [inventory, setInventory] = useState<InventoryItem[] | null>(null);
  const [coupons, setCoupons] = useState<CouponRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<AdminTab>("orders");
  const [editingProduct, setEditingProduct] = useState<string | null>(null);
  const [stockValue, setStockValue] = useState("");

  async function loadOrders() {
    setLoading(true);
    setError(null);
    try {
      const result = await listOrders({ data: { password, page: 0 } });
      setOrders(result.orders);
      setOrdersPage(0);
      setOrdersHasMore(result.hasMore);
      setOrdersTotal(result.total);
      setTab("orders");
    } catch (err: unknown) {
      // Για rate-limit/lockout δείχνουμε το συγκεκριμένο μήνυμα (πόσα δευτερόλεπτα
      // να περιμένει) — για οτιδήποτε άλλο (λάθος κωδικός, άγνωστο σφάλμα) το
      // γενικό μήνυμα, χωρίς να εκθέτουμε internals.
      const msg = userFacingMessage(err);
      setError(
        msg === "Unauthorized" || msg.startsWith("Κάτι πήγε στραβά")
          ? "Λάθος κωδικός ή δεν είναι ρυθμισμένο το ADMIN_PASSWORD."
          : msg,
      );
    } finally {
      setLoading(false);
    }
  }

  async function loadOrdersFn(e: React.FormEvent) {
    e.preventDefault();
    await loadOrders();
  }

  async function loadMoreOrders() {
    setLoading(true);
    try {
      const nextPage = ordersPage + 1;
      const result = await listOrders({ data: { password, page: nextPage } });
      setOrders((prev) => [...(prev ?? []), ...result.orders]);
      setOrdersPage(nextPage);
      setOrdersHasMore(result.hasMore);
      setOrdersTotal(result.total);
    } catch {
      setError("Δεν ήταν δυνατή η φόρτωση επόμενων παραγγελιών.");
    } finally {
      setLoading(false);
    }
  }

  async function loadInventory() {
    setLoading(true);
    setError(null);
    try {
      setInventory(await listInventory({ data: { password } }));
      setTab("inventory");
    } catch {
      setError("Δεν ήταν δυνατή η φόρτωση του αποθέματος.");
    } finally {
      setLoading(false);
    }
  }

  async function loadCoupons() {
    setLoading(true);
    setError(null);
    try {
      setCoupons((await listCoupons({ data: { password } })) as CouponRow[]);
      setTab("coupons");
    } catch (err: unknown) {
      setError(userFacingMessage(err));
    } finally {
      setLoading(false);
    }
  }

  function logout() {
    setOrders(null);
    setInventory(null);
    setCoupons(null);
    setPassword("");
    setError(null);
    setTab("orders");
    setEditingProduct(null);
    setStockValue("");
  }

  async function saveStock(productId: string) {
    const stock = Number(stockValue);
    if (!Number.isInteger(stock) || stock < 0) {
      setError("Παρακαλώ εισάγετε έγκυρο αριθμό τεμαχίων.");
      return;
    }
    setLoading(true);
    try {
      await updateInventoryStock({
        data: { password, productId: productId, stock },
      });
      setEditingProduct(null);
      setStockValue("");
      await loadInventory();
    } catch {
      setError("Δεν ήταν δυνατή η αποθήκευση του αποθέματος.");
    } finally {
      setLoading(false);
    }
  }

  if (!orders && !inventory && !coupons) {
    return (
      <form onSubmit={loadOrdersFn} className="mx-auto max-w-sm space-y-4 px-4 py-20">
        <h1 className="text-2xl font-extrabold">Διαχείριση παραγγελιών</h1>
        <input
          type="password"
          name="adminPassword"
          id="admin-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Κωδικός διαχείρισης"
          aria-label="Κωδικός διαχείρισης"
          autoComplete="current-password"
          className={field}
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading} aria-busy={loading}>
          <Lock /> {loading ? "Φόρτωση…" : "Σύνδεση"}
        </Button>
      </form>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight">
          {tab === "orders"
            ? "Παραγγελίες"
            : tab === "inventory"
              ? "Διαχείριση Αποθέματος"
              : "Κωδικοί Έκπτωσης"}
        </h1>
        <div className="flex gap-2 border-b">
          <button
            onClick={() => {
              setTab("orders");
              if (orders === null) void loadOrders();
            }}
            className={cn(
              "border-b-2 px-4 py-2 text-sm font-semibold",
              tab === "orders" ? "border-foreground" : "border-transparent text-muted-foreground",
            )}
          >
            Παραγγελίες
          </button>
          <button
            onClick={loadInventory}
            className={cn(
              "border-b-2 px-4 py-2 text-sm font-semibold",
              tab === "inventory"
                ? "border-foreground"
                : "border-transparent text-muted-foreground",
            )}
          >
            <Package className="mr-2 size-4" /> Απόθεμα
          </button>
          <button
            onClick={() => void loadCoupons()}
            className={cn(
              "border-b-2 px-4 py-2 text-sm font-semibold",
              tab === "coupons" ? "border-foreground" : "border-transparent text-muted-foreground",
            )}
          >
            Κωδικοί Έκπτωσης
          </button>
        </div>
        <Button variant="outline" onClick={logout}>
          <LogOut /> Αποσύνδεση
        </Button>
      </div>
      {tab === "orders" && (
        <>
          {orders === null ? (
            <p className="py-12 text-center text-muted-foreground">
              <Button variant="outline" onClick={() => void loadOrders()} disabled={loading}>
                {loading ? "Φόρτωση…" : "Φόρτωση παραγγελιών"}
              </Button>
            </p>
          ) : orders.length === 0 ? (
            <p className="py-12 text-center text-muted-foreground">Καμία παραγγελία ακόμα.</p>
          ) : (
            <>
              <p className="mb-3 text-xs text-muted-foreground">
                Εμφανίζονται {orders.length} από {ordersTotal} παραγγελίες
              </p>
              <ul className="space-y-4">
                {orders.map((o) => (
                  <li key={o.id} className="rounded-sm border p-5">
                    <div className="flex flex-wrap justify-between gap-2">
                      <p className="font-bold">Παραγγελία {o.number}</p>
                      <p className="text-sm text-muted-foreground">
                        {o.created_at
                          ? new Date(o.created_at).toLocaleString("el-GR")
                          : "Νέα παραγγελία"}
                      </p>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {paymentOptions.find((p) => p.id === o.payment)?.label ?? o.payment} ·{" "}
                      {o.name} · {o.email} · {o.phone}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">{o.address}</p>
                    <OrderStatusSelect
                      number={o.number}
                      password={password}
                      initial={(o.status ?? "pending") as OrderStatus}
                      initialTracking={o.tracking_number ?? ""}
                      initialCarrier={o.carrier ?? ""}
                    />
                    <ul className="mt-3 space-y-1 text-sm">
                      {(Array.isArray(o.items) ? o.items : []).map((i, idx) => (
                        <li key={`${i.id}-${idx}`} className="flex justify-between">
                          <span>
                            {i.qty}× {i.brand} {i.name}
                          </span>
                          <span>{formatPrice(i.price * i.qty)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 border-t pt-3 text-right font-bold">
                      Σύνολο {formatPrice(o.total != null ? Number(o.total) : 0)}
                    </p>
                  </li>
                ))}
              </ul>
              {ordersHasMore && (
                <div className="mt-6 flex justify-center">
                  <Button variant="outline" onClick={loadMoreOrders} disabled={loading}>
                    {loading ? "Φόρτωση…" : "Περισσότερες παραγγελίες"}
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === "inventory" && inventory !== null && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold">Απόθεμα Προϊόντων</h2>
            {inventory.filter((i) => i.available <= i.low_stock_threshold).length > 0 && (
              <span className="text-xs bg-destructive/10 text-destructive px-2 py-1 rounded">
                ⚠️ {inventory.filter((i) => i.available <= i.low_stock_threshold).length} προϊόντα
                σε χαμηλό απόθεμα
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b">
                  <th className="text-left pb-2 text-muted-foreground">Προϊόν</th>
                  <th className="text-left pb-2 text-muted-foreground">SKU</th>
                  <th className="text-right pb-2 text-muted-foreground">Στοκ</th>
                  <th className="text-right pb-2 text-muted-foreground">Κρατημένα</th>
                  <th className="text-right pb-2 text-muted-foreground">Διαθέσιμα</th>
                  <th className="text-right pb-2 text-muted-foreground">Άκρο χαμηλού</th>
                  <th className="text-right pb-2">Ενέργεια</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {inventory.map((item) => {
                  const isLow = item.available <= item.low_stock_threshold;
                  return (
                    <tr key={item.id} className={isLow ? "bg-destructive/5" : ""}>
                      <td className="pb-3">
                        <div className="font-medium">
                          {item.brand} {item.name}
                        </div>
                        <div className="text-xs text-muted-foreground">{item.size}</div>
                      </td>
                      <td className="pb-3 text-muted-foreground">{item.sku ?? "—"}</td>
                      <td className="pb-3 text-right">{item.stock}</td>
                      <td className="pb-3 text-right">{item.reserved}</td>
                      <td className="pb-3 text-right font-medium">{item.available}</td>
                      <td className="pb-3 text-right">{item.low_stock_threshold}</td>
                      <td className="pb-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setEditingProduct(item.id);
                            setStockValue(String(item.stock));
                          }}
                        >
                          <Edit3 className="mr-1 size-4" />
                          Τροποποίηση
                        </Button>
                        {editingProduct === item.id && (
                          <div className="mt-2 flex items-end gap-2">
                            <input
                              type="number"
                              name={`stock-${item.id}`}
                              id={`stock-${item.id}`}
                              value={stockValue}
                              onChange={(e) => setStockValue(e.target.value)}
                              min="0"
                              aria-label={`Απόθεμα ${item.name}`}
                              className="h-9 w-24 rounded-sm border border-input bg-background px-2 text-sm"
                            />
                            <Button size="sm" onClick={() => saveStock(item.id)}>
                              Αποθήκευση
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "coupons" && coupons !== null && (
        <CouponsTab
          password={password}
          coupons={coupons}
          onChanged={() => void loadCoupons()}
          setError={setError}
        />
      )}
    </div>
  );
}

function OrderStatusSelect({
  number,
  password,
  initial,
  initialTracking,
  initialCarrier,
}: {
  number: string;
  password: string;
  initial: OrderStatus;
  initialTracking: string;
  initialCarrier: string;
}) {
  const [status, setStatus] = useState<OrderStatus>(initial);
  const [tracking, setTracking] = useState(initialTracking);
  const [carrier, setCarrier] = useState(initialCarrier);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function applyStatus(next: OrderStatus) {
    const prev = status;
    setStatus(next);
    setSaving(true);
    setError(null);
    try {
      await updateOrderStatus({
        data: {
          password,
          number,
          status: next,
          // Στέλνονται μόνο όταν η νέα κατάσταση είναι "shipped" — αλλιώς δεν
          // αγγίζουμε τα υπάρχοντα tracking_number/carrier στη βάση.
          ...(next === "shipped"
            ? { trackingNumber: tracking.trim(), carrier: carrier.trim() }
            : {}),
        },
      });
    } catch (err: unknown) {
      setStatus(prev); // revert αν αποτύχει
      // Σημαντικό για refund: δείχνουμε το πραγματικό μήνυμα (π.χ. "Η επιστροφή
      // χρημάτων απέτυχε στο PayPal") αντί για ένα γενικό "κάτι πήγε στραβά" —
      // ο admin πρέπει να ξέρει ότι το χρήμα ΔΕΝ επιστράφηκε.
      setError(userFacingMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex items-center gap-2">
        <select
          value={status}
          onChange={(e) => void applyStatus(e.target.value as OrderStatus)}
          aria-label={`Κατάσταση παραγγελίας ${number}`}
          className="h-9 rounded-sm border border-input bg-background px-2 text-sm"
        >
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        {saving && <span className="text-xs text-muted-foreground">Αποθήκευση…</span>}
        {error && <span className="text-xs text-destructive">{error}</span>}
      </div>
      {status === "shipped" && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            name={`carrier-${number}`}
            id={`carrier-${number}`}
            value={carrier}
            onChange={(e) => setCarrier(e.target.value)}
            placeholder="Εταιρεία μεταφοράς (π.χ. ELTA Courier)"
            aria-label={`Εταιρεία μεταφοράς παραγγελίας ${number}`}
            autoComplete="off"
            className="h-9 w-56 rounded-sm border border-input bg-background px-2 text-sm"
          />
          <input
            name={`tracking-${number}`}
            id={`tracking-${number}`}
            value={tracking}
            onChange={(e) => setTracking(e.target.value)}
            placeholder="Αριθμός αποστολής (tracking)"
            aria-label={`Αριθμός αποστολής παραγγελίας ${number}`}
            autoComplete="off"
            className="h-9 w-56 rounded-sm border border-input bg-background px-2 text-sm"
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => void applyStatus("shipped")}
            disabled={saving}
          >
            Αποθήκευση στοιχείων αποστολής
          </Button>
        </div>
      )}
    </div>
  );
}

function CouponsTab({
  password,
  coupons,
  onChanged,
  setError,
}: {
  password: string;
  coupons: CouponRow[];
  onChanged: () => void;
  setError: (msg: string | null) => void;
}) {
  const [code, setCode] = useState("");
  const [type, setType] = useState<"percent" | "fixed">("percent");
  const [value, setValue] = useState("10");
  const [minSpend, setMinSpend] = useState("0");
  const [expiresAt, setExpiresAt] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsedValue = Number(value);
    const parsedMinSpend = Number(minSpend);
    if (!code.trim() || !Number.isFinite(parsedValue) || parsedValue <= 0) {
      setError("Συμπληρώστε κωδικό και έγκυρη τιμή έκπτωσης.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createCoupon({
        data: {
          password,
          code: code.trim(),
          type,
          value: parsedValue,
          minSpend: Number.isFinite(parsedMinSpend) && parsedMinSpend > 0 ? parsedMinSpend : 0,
          ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
          ...(maxUses.trim() ? { maxUses: Number(maxUses) } : {}),
        },
      });
      setCode("");
      setValue("10");
      setMinSpend("0");
      setExpiresAt("");
      setMaxUses("");
      onChanged();
    } catch (err: unknown) {
      setError(userFacingMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(c: CouponRow) {
    try {
      await setCouponActive({ data: { password, code: c.code, active: !c.active } });
      onChanged();
    } catch (err: unknown) {
      setError(userFacingMessage(err));
    }
  }

  return (
    <div className="space-y-8">
      <form
        onSubmit={submit}
        className="grid gap-3 rounded-sm border p-5 sm:grid-cols-2 lg:grid-cols-4"
      >
        <input
          name="couponCode"
          id="coupon-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Κωδικός (π.χ. SERVERA10)"
          aria-label="Κωδικός έκπτωσης"
          autoComplete="off"
          className={field}
        />
        <select
          name="couponType"
          id="coupon-type"
          value={type}
          onChange={(e) => setType(e.target.value as "percent" | "fixed")}
          aria-label="Τύπος έκπτωσης"
          className={field}
        >
          <option value="percent">Ποσοστό (%)</option>
          <option value="fixed">Σταθερό ποσό (€)</option>
        </select>
        <input
          type="number"
          name="couponValue"
          id="coupon-value"
          min="0"
          step="0.01"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={type === "percent" ? "π.χ. 10" : "π.χ. 5.00"}
          aria-label="Τιμή έκπτωσης"
          className={field}
        />
        <input
          type="number"
          name="couponMinSpend"
          id="coupon-min-spend"
          min="0"
          step="0.01"
          value={minSpend}
          onChange={(e) => setMinSpend(e.target.value)}
          placeholder="Ελάχιστο υποσύνολο (€)"
          aria-label="Ελάχιστο υποσύνολο"
          className={field}
        />
        <input
          type="datetime-local"
          name="couponExpiresAt"
          id="coupon-expires-at"
          value={expiresAt}
          onChange={(e) => setExpiresAt(e.target.value)}
          aria-label="Λήξη (προαιρετικό)"
          className={field}
        />
        <input
          type="number"
          name="couponMaxUses"
          id="coupon-max-uses"
          min="1"
          value={maxUses}
          onChange={(e) => setMaxUses(e.target.value)}
          placeholder="Μέγιστες χρήσεις (κενό = απεριόριστο)"
          aria-label="Μέγιστες χρήσεις"
          className={field}
        />
        <Button type="submit" disabled={saving} className="sm:col-span-2 lg:col-span-1">
          {saving ? "Δημιουργία…" : "Δημιουργία κωδικού"}
        </Button>
      </form>

      {coupons.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">
          Δεν υπάρχουν κωδικοί έκπτωσης ακόμα.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b">
                <th className="pb-2 text-left text-muted-foreground">Κωδικός</th>
                <th className="pb-2 text-left text-muted-foreground">Έκπτωση</th>
                <th className="pb-2 text-right text-muted-foreground">Ελάχιστο</th>
                <th className="pb-2 text-right text-muted-foreground">Λήξη</th>
                <th className="pb-2 text-right text-muted-foreground">Χρήσεις</th>
                <th className="pb-2 text-right text-muted-foreground">Κατάσταση</th>
                <th className="pb-2 text-right">Ενέργεια</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {coupons.map((c) => (
                <tr key={c.code}>
                  <td className="py-2 font-mono font-medium">{c.code}</td>
                  <td className="py-2">
                    {c.type === "percent" ? `${Number(c.value)}%` : formatPrice(Number(c.value))}
                  </td>
                  <td className="py-2 text-right">
                    {Number(c.min_spend) > 0 ? formatPrice(Number(c.min_spend)) : "—"}
                  </td>
                  <td className="py-2 text-right">
                    {c.expires_at ? new Date(c.expires_at).toLocaleString("el-GR") : "—"}
                  </td>
                  <td className="py-2 text-right">
                    {c.used_count}
                    {c.max_uses !== null ? ` / ${c.max_uses}` : ""}
                  </td>
                  <td className="py-2 text-right">
                    {c.active ? (
                      <span className="text-new-foreground">Ενεργός</span>
                    ) : (
                      <span className="text-muted-foreground">Ανενεργός</span>
                    )}
                  </td>
                  <td className="py-2 text-right">
                    <Button variant="outline" size="sm" onClick={() => void toggleActive(c)}>
                      {c.active ? "Απενεργοποίηση" : "Ενεργοποίηση"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
