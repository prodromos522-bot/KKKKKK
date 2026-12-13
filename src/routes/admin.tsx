import { useState, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Lock, LogOut, Package, Edit3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listOrders, updateOrderStatus } from "@/lib/orders.functions";
import { listInventory, updateInventoryStock } from "@/lib/inventory.functions";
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

const field =
  "h-11 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none focus:border-foreground";

type AdminTab = "orders" | "inventory";

function AdminPage() {
  const [password, setPassword] = useState("");
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [ordersPage, setOrdersPage] = useState(0);
  const [ordersHasMore, setOrdersHasMore] = useState(false);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [inventory, setInventory] = useState<InventoryItem[] | null>(null);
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

  function logout() {
    setOrders(null);
    setInventory(null);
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

  if (!orders && !inventory) {
    return (
      <form onSubmit={loadOrdersFn} className="mx-auto max-w-sm space-y-4 px-4 py-20">
        <h1 className="text-2xl font-extrabold">Διαχείριση παραγγελιών</h1>
        <input
          type="password"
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
          {tab === "orders" ? "Παραγγελίες" : "Διαχείριση Αποθέματος"}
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
                              value={stockValue}
                              onChange={(e) => setStockValue(e.target.value)}
                              min="0"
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
            value={carrier}
            onChange={(e) => setCarrier(e.target.value)}
            placeholder="Εταιρεία μεταφοράς (π.χ. ELTA Courier)"
            aria-label={`Εταιρεία μεταφοράς παραγγελίας ${number}`}
            className="h-9 w-56 rounded-sm border border-input bg-background px-2 text-sm"
          />
          <input
            value={tracking}
            onChange={(e) => setTracking(e.target.value)}
            placeholder="Αριθμός αποστολής (tracking)"
            aria-label={`Αριθμός αποστολής παραγγελίας ${number}`}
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
