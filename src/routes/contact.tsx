import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Mail, Phone, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { title: "Επικοινωνία | SERVERA" },
      { name: "description", content: "Επικοινωνήστε με την ομάδα του SERVERA." },
      { property: "og:title", content: "Επικοινωνία | SERVERA" },
      { property: "og:description", content: "Επικοινωνήστε με την ομάδα του SERVERA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ContactPage,
});

// Προσωρινό: χωρίς backend ακόμα, η φόρμα ανοίγει το email client του χρήστη.
// Όταν προστεθεί σύστημα tickets/support, αυτό το submit πρέπει να αντικατασταθεί
// με πραγματικό API call.
const CONTACT_EMAIL = "support@servera.example"; // TODO: αντικατάστησε με το πραγματικό email

const field =
  "h-11 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none focus:border-foreground";

function ContactPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const subject = encodeURIComponent(`Μήνυμα από ${name || "πελάτη"} μέσω SERVERA`);
    const body = encodeURIComponent(`${message}\n\n— ${name} (${email})`);
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight">Επικοινωνία</h1>

      <div className="grid gap-10 md:grid-cols-2">
        <div>
          <p className="mb-6 text-sm text-muted-foreground">
            Έχετε ερώτηση για παραγγελία, προϊόν ή επιστροφή; Στείλτε μας μήνυμα και θα
            απαντήσουμε το συντομότερο δυνατό.
          </p>

          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-3">
              <Mail className="size-5 text-muted-foreground" />
              <span>{CONTACT_EMAIL}</span>
            </div>
            <div className="flex items-center gap-3">
              <Phone className="size-5 text-muted-foreground" />
              <span>[τηλέφωνο επικοινωνίας]</span>
            </div>
            <div className="flex items-center gap-3">
              <MapPin className="size-5 text-muted-foreground" />
              <span>[διεύθυνση έδρας]</span>
            </div>
          </div>

          <p className="mt-6 text-xs text-muted-foreground">
            [ΣΗΜΕΙΩΣΗ ΓΙΑ ΤΟΝ ΙΔΙΟΚΤΗΤΗ: συμπλήρωσε τα πραγματικά στοιχεία επικοινωνίας παραπάνω
            πριν τη δημοσίευση.]
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="contact-name">
              Όνομα
            </label>
            <input
              id="contact-name"
              className={field}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="contact-email">
              Email
            </label>
            <input
              id="contact-email"
              type="email"
              className={field}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="contact-message">
              Μήνυμα
            </label>
            <textarea
              id="contact-message"
              className={`${field} h-32 py-2`}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
            />
          </div>
          <Button type="submit" className="w-full">
            Αποστολή μηνύματος
          </Button>
        </form>
      </div>
    </div>
  );
}
