import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { loadOrders, type Order } from "@/lib/orders";
import { listMyOrders } from "@/lib/orders.functions";
import { paymentOptions } from "@/lib/payments";
import { formatPrice } from "@/lib/pricing";
import { authService } from "@/lib/auth.service";
import { exportMyData, deleteMyAccount } from "@/lib/gdpr.functions";
import { userFacingMessage } from "@/lib/errors";
import { STATUS_LABELS, type OrderStatus } from "@/lib/order-status";
import {
  listAddresses,
  createAddress,
  deleteAddress,
  setDefaultAddress,
  type Address,
} from "@/lib/addresses";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [
      { title: "Ο λογαριασμός μου | SERVERA" },
      { name: "description", content: "Ο λογαριασμός και οι παραγγελίες σας στο SERVERA." },
      { property: "og:title", content: "Ο λογαριασμός μου | SERVERA" },
      { property: "og:description", content: "Ο λογαριασμός και οι παραγγελίες σας στο SERVERA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AccountPage,
});

const field =
  "h-11 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none focus:border-foreground";

type Tab = "orders" | "profile" | "addresses" | "privacy";

function AccountPage() {
  const [session, setSession] = useState<{
    id: string;
    email: string;
    name?: string;
    accessToken: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("orders");
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressLoading, setAddressLoading] = useState(false);

  useEffect(() => {
    authService.getSession().then((s) => {
      const u = s?.user;
      const fullName = (u?.user_metadata as { full_name?: string } | undefined)?.full_name;
      setSession(
        u && s?.access_token
          ? {
              id: u.id,
              email: u.email ?? "",
              // exactOptionalPropertyTypes: `name` πρέπει να παραλείπεται
              // εντελώς όταν δεν υπάρχει πλήρες όνομα, όχι να οριστεί ρητά σε
              // undefined.
              ...(fullName ? { name: fullName } : {}),
              accessToken: s.access_token,
            }
          : null,
      );
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    if (session) {
      setAddressLoading(true);
      listAddresses({ data: { accessToken: session.accessToken, userId: session.id } })
        .then((addr) => setAddresses(addr))
        .catch(() => setAddresses([]))
        .finally(() => setAddressLoading(false));
    }
  }, [session]);

  if (loading) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center text-muted-foreground">Φόρτωση…</div>
    );
  }

  if (!session) {
    return <AuthForms onSignedIn={() => window.location.reload()} />;
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight">
          {session.name ? `Καλώς ήρθες, ${session.name}` : "Ο λογαριασμός μου"}
        </h1>
        <Button
          variant="outline"
          onClick={async () => {
            await authService.logout();
            window.location.href = "/";
          }}
        >
          Αποσύνδεση
        </Button>
      </div>
      <p className="mb-6 text-sm text-muted-foreground">{session.email}</p>

      <div className="mb-6 flex gap-2 border-b">
        {(["orders", "profile", "addresses", "privacy"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              "border-b-2 px-4 py-2 text-sm font-semibold",
              tab === t ? "border-foreground" : "border-transparent text-muted-foreground",
            )}
          >
            {t === "orders"
              ? "Οι παραγγελίες μου"
              : t === "profile"
                ? "Προφίλ"
                : t === "addresses"
                  ? "Διευθύνσεις μου"
                  : "Προσωπικά δεδομένα"}
          </button>
        ))}
      </div>

      {tab === "orders" ? (
        <OrdersList userId={session.id} accessToken={session.accessToken} />
      ) : tab === "profile" ? (
        <ProfileForm email={session.email} />
      ) : tab === "addresses" ? (
        <AddressesSection session={session} addresses={addresses} loading={addressLoading} />
      ) : (
        <PrivacySection userId={session.id} accessToken={session.accessToken} />
      )}
    </div>
  );
}

/** GDPR self-service: εξαγωγή δεδομένων (δικαίωμα φορητότητας) και οριστική διαγραφή λογαριασμού. */
function PrivacySection({ userId, accessToken }: { userId: string; accessToken: string }) {
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      const result = await exportMyData({ data: { userId, accessToken } });
      const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `servera-data-${userId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(userFacingMessage(err));
    } finally {
      setExporting(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteMyAccount({ data: { userId, accessToken } });
      await authService.logout();
      window.location.href = "/";
    } catch (err: unknown) {
      setError(userFacingMessage(err));
      setDeleting(false);
    }
  }

  return (
    <div className="max-w-xl space-y-8">
      <div className="space-y-2">
        <h2 className="text-lg font-bold">Εξαγωγή δεδομένων</h2>
        <p className="text-sm text-muted-foreground">
          Κατεβάστε όλα τα προσωπικά δεδομένα που έχουμε για εσάς (διευθύνσεις, παραγγελίες) σε
          αρχείο JSON.
        </p>
        <Button variant="outline" onClick={() => void handleExport()} disabled={exporting}>
          {exporting ? "Προετοιμασία…" : "Λήψη των δεδομένων μου"}
        </Button>
      </div>

      <div className="space-y-2 border-t pt-6">
        <h2 className="text-lg font-bold text-destructive">Διαγραφή λογαριασμού</h2>
        <p className="text-sm text-muted-foreground">
          Θα διαγραφούν οριστικά ο λογαριασμός σύνδεσης και οι διευθύνσεις σας. Οι παραγγελίες σας
          θα ανωνυμοποιηθούν (θα αφαιρεθούν τα προσωπικά σας στοιχεία) αλλά θα διατηρηθούν για
          λογιστικούς λόγους. Αυτή η ενέργεια δεν αναιρείται.
        </p>
        {!confirmDelete ? (
          <Button variant="destructive" onClick={() => setConfirmDelete(true)}>
            Διαγραφή λογαριασμού
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting ? "Διαγραφή…" : "Ναι, διαγραφή οριστικά"}
            </Button>
            <Button variant="outline" onClick={() => setConfirmDelete(false)} disabled={deleting}>
              Ακύρωση
            </Button>
          </div>
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Μετατρέπει μια γραμμή του πίνακα `orders` (Supabase) στο ίδιο σχήμα Order
 * που χρησιμοποιεί ήδη η σελίδα επιβεβαίωσης/localStorage. */
function fromServerRow(row: Record<string, unknown>): Order {
  return {
    number: String(row["number"]),
    date: String(row["created_at"]),
    name: String(row["name"] ?? ""),
    email: String(row["email"] ?? ""),
    address: String(row["address"] ?? ""),
    payment: row["payment"] as Order["payment"],
    shippingMethod: row["shipping_method"] as Order["shippingMethod"],
    total: Number(row["total"] ?? 0),
    items: (row["items"] as Order["items"]) ?? [],
    paypalCaptureId: row["paypal_capture_id"] as string | undefined,
    status: row["status"] as string | undefined,
    trackingNumber: row["tracking_number"] as string | undefined,
  };
}

function OrdersList({ userId, accessToken }: { userId: string; accessToken: string }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const local = loadOrders();
    // Δείχνουμε αμέσως ό,τι υπάρχει τοπικά (instant), μετά τα αντικαθιστούμε
    // με τα παραγγελίες του λογαριασμού από το Supabase όταν φτάσουν — αυτές
    // είναι η "αλήθεια" (φαίνονται από οποιαδήποτε συσκευή), το localStorage
    // είναι μόνο εφεδρικό αν η κλήση αποτύχει (π.χ. Supabase δεν έχει ρυθμιστεί).
    setOrders(local);
    listMyOrders({ data: { accessToken, userId } })
      .then((rows) => {
        if (rows.length > 0) {
          const server = rows.map(fromServerRow);
          // Συγχώνευση: κρατάμε και τοπικές παραγγελίες που (σπάνια) δεν
          // πρόλαβαν να φτάσουν στο Supabase, χωρίς διπλοεγγραφές by number.
          const serverNumbers = new Set(server.map((o) => o.number));
          const extraLocal = local.filter((o) => !serverNumbers.has(o.number));
          setOrders([...server, ...extraLocal]);
        }
      })
      .catch(() => {
        /* localStorage fallback already shown */
      })
      .finally(() => setLoading(false));
  }, [userId, accessToken]);

  if (loading && orders.length === 0) {
    return <p className="py-12 text-center text-muted-foreground">Φόρτωση παραγγελιών…</p>;
  }
  if (orders.length === 0) {
    return (
      <p className="py-12 text-center text-muted-foreground">
        Δεν έχετε κάνει ακόμα παραγγελία.{" "}
        <Link to="/" className="font-semibold text-foreground underline">
          Ξεκινήστε τις αγορές
        </Link>
      </p>
    );
  }
  return (
    <ul className="space-y-4">
      {orders.map((o) => (
        <li key={o.number} className="rounded-sm border p-5">
          <div className="flex flex-wrap justify-between gap-2">
            <p className="font-bold">Παραγγελία {o.number}</p>
            <p className="text-sm text-muted-foreground">
              {new Date(o.date).toLocaleString("el-GR")}
            </p>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {paymentOptions.find((p) => p.id === o.payment)?.label} · {o.address}
          </p>
          <p className="mt-1 text-sm">
            <span className="rounded-sm bg-muted px-2 py-0.5 text-xs font-semibold">
              {STATUS_LABELS[(o.status ?? "pending") as OrderStatus] ?? o.status}
            </span>
          </p>
          <ul className="mt-3 space-y-1 text-sm">
            {o.items.map((i) => (
              <li key={i.id} className="flex justify-between">
                <span>
                  {i.qty}× {i.brand} {i.name}
                </span>
                <span>{formatPrice(i.price * i.qty)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t pt-3 text-right font-bold">Σύνολο {formatPrice(o.total)}</p>
        </li>
      ))}
    </ul>
  );
}

function ProfileForm({ email }: { email: string }) {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [newsletter, setNewsletter] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  return (
    <form
      className="max-w-md space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg(null);
        setErr(null);
        try {
          await authService.updateProfile({ fullName, phone, newsletter });
          setMsg("Το προφίλ ενημερώθηκε.");
        } catch (error) {
          setErr(userFacingMessage(error));
        }
      }}
    >
      <input
        type="email"
        name="email"
        id="profile-email"
        value={email}
        disabled
        aria-label="Email"
        autoComplete="email"
        className={cn(field, "opacity-60")}
      />
      <input
        name="fullName"
        id="profile-full-name"
        value={fullName}
        onChange={(e) => setFullName(e.target.value)}
        placeholder="Ονοματεπώνυμο"
        aria-label="Ονοματεπώνυμο"
        autoComplete="name"
        className={field}
      />
      <input
        name="phone"
        id="profile-phone"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        placeholder="Τηλέφωνο"
        aria-label="Τηλέφωνο"
        autoComplete="tel"
        className={field}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={newsletter}
          onChange={(e) => setNewsletter(e.target.checked)}
          className="size-4 accent-foreground"
        />
        Θέλω να λαμβάνω νέα και προσφορές
      </label>
      {msg && <p className="text-sm text-green-700">{msg}</p>}
      {err && <p className="text-sm text-destructive">{err}</p>}
      <Button type="submit">Αποθήκευση</Button>
    </form>
  );
}

function AuthForms({ onSignedIn }: { onSignedIn: () => void }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "login") {
        await authService.login(email, password);
        onSignedIn();
      } else if (mode === "register") {
        const res = await authService.register(email, password, fullName);
        setInfo(
          res.needsEmailConfirmation
            ? "Σου στείλαμε email επιβεβαίωσης. Επιβεβαίωσέ το και μετά σύνδεσου."
            : "Ο λογαριασμός δημιουργήθηκε.",
        );
        setMode("login");
      } else {
        await authService.requestPasswordReset(email);
        setInfo("Σου στείλαμε email για επαναφορά κωδικού.");
        setMode("login");
      }
    } catch (err) {
      setError(userFacingMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm space-y-4 px-4 py-16">
      <h1 className="text-2xl font-extrabold">
        {mode === "login"
          ? "Σύνδεση"
          : mode === "register"
            ? "Δημιουργία λογαριασμού"
            : "Επαναφορά κωδικού"}
      </h1>
      {mode === "register" && (
        <input
          name="fullName"
          id="auth-full-name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Ονοματεπώνυμο"
          aria-label="Ονοματεπώνυμο"
          autoComplete="name"
          className={field}
        />
      )}
      <input
        type="email"
        name="email"
        id="auth-email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Email"
        aria-label="Email"
        autoComplete="email"
        className={field}
      />
      {mode !== "forgot" && (
        <input
          type="password"
          name="password"
          id="auth-password"
          required
          minLength={6}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Κωδικός (τουλάχιστον 6 χαρακτήρες)"
          aria-label="Κωδικός"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          className={field}
        />
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {info && <p className="text-sm text-green-700">{info}</p>}
      <Button type="submit" className="w-full" disabled={busy} aria-busy={busy}>
        {busy ? "…" : mode === "login" ? "Σύνδεση" : mode === "register" ? "Εγγραφή" : "Αποστολή"}
      </Button>
      {mode !== "forgot" && (
        <>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> ή <span className="h-px flex-1 bg-border" />
          </div>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await authService.signInWithGoogle();
                // Το Supabase κάνει redirect στο Google — δεν χρειάζεται άλλο εδώ.
              } catch (err) {
                setError(userFacingMessage(err));
                setBusy(false);
              }
            }}
          >
            Συνέχεια με Google
          </Button>
        </>
      )}
      <div className="flex justify-between text-xs">
        <button
          type="button"
          className="underline"
          onClick={() => setMode(mode === "register" ? "login" : "register")}
        >
          {mode === "register" ? "Έχω ήδη λογαριασμό" : "Δημιουργία λογαριασμού"}
        </button>
        <button
          type="button"
          className="underline"
          onClick={() => setMode(mode === "forgot" ? "login" : "forgot")}
        >
          {mode === "forgot" ? "Επιστροφή στη σύνδεση" : "Ξέχασα τον κωδικό"}
        </button>
      </div>
    </form>
  );
}

function AddressesSection({
  session,
  addresses,
  loading,
}: {
  session: { id: string; email: string; name?: string; accessToken: string } | null;
  addresses: Address[];
  loading: boolean;
}) {
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    label: "",
    street: "",
    city: "",
    zip: "",
    isDefault: false,
  });
  const [saving, setSaving] = useState(false);

  if (!session)
    return <p className="text-center py-12">Συνδεθείτε για να δείτε τις διευθύνσεις σας.</p>;
  if (loading) return <div className="text-center py-12">Φόρτωση διευθύνσεων…</div>;

  // Local alias ώστε το TS narrowing του `if (!session) return` παραπάνω να
  // ισχύει και μέσα στα nested closures handleSave/handleDelete/handleSetDefault
  // (οι closures δεν "βλέπουν" αυτόματα τη στένωση ενός prop).
  const activeSession = session;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await createAddress({
        data: { accessToken: activeSession.accessToken, userId: activeSession.id, ...formData },
      });
      setShowForm(false);
      setFormData({ label: "", street: "", city: "", zip: "", isDefault: false });
      window.location.reload();
    } catch {
      // error handled by server/toast
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(addressId: string) {
    if (!confirm("Θα θέλατε να διαγράψετε αυτήν τη διεύθυνση;")) return;
    try {
      await deleteAddress({
        data: { accessToken: activeSession.accessToken, addressId, userId: activeSession.id },
      });
      window.location.reload();
    } catch {
      // error handled
    }
  }

  async function handleSetDefault(addressId: string) {
    try {
      await setDefaultAddress({
        data: { accessToken: activeSession.accessToken, addressId, userId: activeSession.id },
      });
      window.location.reload();
    } catch {
      // error handled
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">Οι διευθύνσεις μου</h2>
        <Button variant="outline" size="sm" onClick={() => setShowForm(true)} disabled={saving}>
          {saving ? "…" : "Νέα διεύθυνση"}
        </Button>
      </div>

      {addresses.length === 0 && (
        <p className="py-8 text-center text-muted-foreground">
          Δεν έχετε αποθηκευμένες διευθύνσεις. Προσθέστε την πρώτη.
        </p>
      )}

      <ul className="space-y-3">
        {addresses.map((a) => (
          <li key={a.id} className="border rounded-sm p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="font-semibold">{a.label || "Διεύθυνση"}</span>
                  {a.is_default && (
                    <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded">
                      Προεπιλογή
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  {a.street}, {a.city} {a.zip}
                </p>
              </div>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => handleSetDefault(a.id)}
                  className="text-xs text-primary underline"
                >
                  Ορισμός ως προεπιλογή
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(a.id)}
                  className="text-xs text-destructive underline"
                >
                  Διαγραφή
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {showForm && (
        <form onSubmit={handleSave} className="space-y-4 border rounded-sm p-4 bg-background">
          <h3 className="text-sm font-semibold">Νέα διεύθυνση</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              name="addressLabel"
              id="address-label"
              value={formData.label}
              onChange={(e) => setFormData({ ...formData, label: e.target.value })}
              placeholder="Ετικέτα (π.χ. Σπίτι, Εργασία)"
              aria-label="Ετικέτα διεύθυνσης"
              autoComplete="off"
              className="h-10 w-full rounded-sm border border-input px-2 text-sm"
            />
            <input
              name="street"
              id="address-street"
              value={formData.street}
              onChange={(e) => setFormData({ ...formData, street: e.target.value })}
              placeholder="Οδός και αριθμός"
              aria-label="Οδός και αριθμός"
              autoComplete="street-address"
              className="h-10 w-full rounded-sm border border-input px-2 text-sm"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              name="city"
              id="address-city"
              value={formData.city}
              onChange={(e) => setFormData({ ...formData, city: e.target.value })}
              placeholder="Πόλη"
              aria-label="Πόλη"
              autoComplete="address-level2"
              className="h-10 w-full rounded-sm border border-input px-2 text-sm"
            />
            <input
              name="zip"
              id="address-zip"
              value={formData.zip}
              onChange={(e) => setFormData({ ...formData, zip: e.target.value })}
              placeholder="Τ.Κ."
              aria-label="Ταχυδρομικός κώδικας"
              autoComplete="postal-code"
              className="h-10 w-full rounded-sm border border-input px-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={formData.isDefault}
              onChange={(e) => setFormData({ ...formData, isDefault: e.target.checked })}
              className="size-4 accent-foreground"
            />
            Ορισμός ως προεπιλογή
          </label>
          <Button type="submit" disabled={saving} className="w-full">
            {saving ? "Αποθήκευση…" : "Αποθήκευση διεύθυνσης"}
          </Button>
          <button
            type="button"
            onClick={() => setShowForm(false)}
            className="text-xs text-muted-foreground underline w-full text-left"
          >
            Ακύρωση
          </button>
        </form>
      )}
    </div>
  );
}
