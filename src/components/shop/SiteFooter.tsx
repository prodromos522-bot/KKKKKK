import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Facebook, Instagram, Youtube, CheckCircle2 } from "lucide-react";
import { PaymentLogoStrip } from "./PaymentLogos";
import { Button } from "@/components/ui/button";
import { brands } from "@/lib/products";
import { subscribeNewsletter } from "@/lib/newsletter.functions";

// TODO: αντικατέστησε με τους πραγματικούς λογαριασμούς social media του καταστήματος.
const SOCIAL_LINKS: { icon: typeof Facebook; label: string; href: string }[] = [
  { icon: Facebook, label: "Facebook", href: "https://facebook.com/servera" },
  { icon: Instagram, label: "Instagram", href: "https://instagram.com/servera" },
  { icon: Youtube, label: "YouTube", href: "https://youtube.com/@servera" },
];

const columns: { title: string; links: { label: string; slug: string }[] }[] = [
  {
    title: "Δώρα",
    links: [
      { label: "Δώρα για γυναίκες", slug: "dora" },
      { label: "Δώρα για άντρες", slug: "andres" },
      { label: "Δώρα για παιδιά", slug: "mitera-paidi" },
      { label: "Οδηγός δώρων", slug: "dora" },
    ],
  },
  {
    title: "Αρώματα",
    links: [
      { label: "Γυναικεία αρώματα", slug: "aromata" },
      { label: "Ανδρικά αρώματα", slug: "andres" },
      { label: "Niche αρώματα", slug: "niche" },
      { label: "Ανατολίτικα αρώματα", slug: "anatolitika" },
    ],
  },
  {
    title: "Περιποίηση",
    links: [
      { label: "Επιδερμίδα προσώπου", slug: "prosopo" },
      { label: "K-Beauty", slug: "k-beauty" },
      { label: "Σώμα", slug: "soma" },
      { label: "Μαλλιά", slug: "mallia" },
    ],
  },
];

const legalLinks: { label: string; to: "/terms" | "/privacy" | "/returns" | "/contact" }[] = [
  { label: "Όροι Χρήσης", to: "/terms" },
  { label: "Πολιτική Απορρήτου", to: "/privacy" },
  { label: "Επιστροφές", to: "/returns" },
  { label: "Επικοινωνία", to: "/contact" },
];

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t bg-surface">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 md:grid-cols-5">
        <div className="md:col-span-2">
          <Link to="/" className="logo-wordmark text-2xl">
            SERVERA
          </Link>
          <p className="mt-4 max-w-sm text-sm text-muted-foreground">
            Το online κατάστημα ομορφιάς σας. Αρώματα, μακιγιάζ και περιποίηση από περισσότερα από{" "}
            {brands.length} brands, με επιστροφή εντός 90 ημερών.
          </p>
          <div className="mt-5 flex gap-3">
            {SOCIAL_LINKS.map(({ icon: Icon, label, href }) => (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label}
                className="grid size-9 place-items-center rounded-full border bg-background transition-colors hover:bg-muted"
              >
                <Icon className="size-4" />
              </a>
            ))}
          </div>
          <NewsletterForm />
        </div>
        {columns.map((col) => (
          <div key={col.title}>
            <p className="mb-3 text-sm font-bold">{col.title}</p>
            <ul className="space-y-2 text-sm text-muted-foreground">
              {col.links.map((l) => (
                <li key={l.label}>
                  <Link
                    to="/category/$slug"
                    params={{ slug: l.slug }}
                    className="hover:text-foreground"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Τρόποι πληρωμής
            </p>
            <PaymentLogoStrip />
          </div>
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} SERVERA. Με επιφύλαξη παντός δικαιώματος.
          </p>
        </div>
      </div>
      <div className="border-t">
        <div className="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-2 px-4 py-4 text-xs text-muted-foreground">
          {legalLinks.map((l) => (
            <Link key={l.to} to={l.to} className="hover:text-foreground">
              {l.label}
            </Link>
          ))}
        </div>
      </div>
    </footer>
  );
}

function NewsletterForm() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    try {
      await subscribeNewsletter({ data: { email } });
      setStatus("sent");
      setEmail("");
    } catch {
      setStatus("error");
    }
  }

  if (status === "sent") {
    return (
      <p className="mt-6 flex items-center gap-2 text-sm font-medium text-foreground">
        <CheckCircle2 className="size-4" /> Εγγραφήκατε στο newsletter!
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 max-w-sm">
      <p className="mb-2 text-sm font-semibold">Εγγραφείτε στο newsletter</p>
      <div className="flex gap-2">
        <input
          type="email"
          name="newsletterEmail"
          id="newsletter-email"
          required
          placeholder="Το email σας"
          aria-label="Email για newsletter"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={status === "sending"}
          className="h-10 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none focus:border-foreground"
        />
        <Button type="submit" variant="outline" disabled={status === "sending"}>
          {status === "sending" ? "..." : "Εγγραφή"}
        </Button>
      </div>
      {status === "error" && (
        <p className="mt-2 text-xs text-destructive">Κάτι πήγε στραβά. Δοκιμάστε ξανά.</p>
      )}
    </form>
  );
}
