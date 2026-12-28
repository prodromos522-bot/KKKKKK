import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { authService } from "@/lib/auth.service";
import { userFacingMessage } from "@/lib/errors";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Επαναφορά κωδικού | SERVERA" },
      {
        name: "description",
        content: "Ορίστε νέο κωδικό πρόσβασης για τον λογαριασμό σας στο SERVERA.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

const field =
  "h-11 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none focus:border-foreground";

function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError("Ο κωδικός πρέπει να έχει τουλάχιστον 6 χαρακτήρες.");
      return;
    }
    if (password !== confirm) {
      setError("Οι κωδικοί δεν ταιριάζουν.");
      return;
    }
    setBusy(true);
    try {
      // Ο σύνδεσμος επαναφοράς από το email δημιουργεί αυτόματα ένα προσωρινό
      // session μέσω Supabase (detectSessionInUrl) πριν φτάσουμε εδώ, οπότε
      // αυτή η κλήση δουλεύει χωρίς τίποτα άλλο να χρειάζεται από τον χρήστη.
      await authService.updatePassword(password);
      setDone(true);
    } catch (err) {
      setError(userFacingMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="mx-auto max-w-sm px-4 py-20 text-center">
        <h1 className="text-2xl font-extrabold">Ο κωδικός άλλαξε</h1>
        <p className="mt-3 text-muted-foreground">
          Μπορείτε τώρα να συνδεθείτε με τον νέο σας κωδικό.
        </p>
        <Button asChild className="mt-6">
          <Link to="/account">Σύνδεση</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm space-y-4 px-4 py-16">
      <h1 className="text-2xl font-extrabold">Νέος κωδικός</h1>
      <p className="text-sm text-muted-foreground">
        Αν ήρθατε εδώ από τον σύνδεσμο που σας στείλαμε με email, ορίστε τώρα τον νέο σας κωδικό.
      </p>
      <input
        type="password"
        name="newPassword"
        id="reset-new-password"
        required
        minLength={6}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Νέος κωδικός (τουλάχιστον 6 χαρακτήρες)"
        aria-label="Νέος κωδικός"
        autoComplete="new-password"
        className={field}
      />
      <input
        type="password"
        name="confirmPassword"
        id="reset-confirm-password"
        required
        minLength={6}
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        placeholder="Επιβεβαίωση κωδικού"
        aria-label="Επιβεβαίωση κωδικού"
        autoComplete="new-password"
        className={field}
      />
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={busy} aria-busy={busy}>
        {busy ? "…" : "Αλλαγή κωδικού"}
      </Button>
    </form>
  );
}
