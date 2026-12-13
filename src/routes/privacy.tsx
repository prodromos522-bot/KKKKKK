import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Πολιτική Απορρήτου | SERVERA" },
      {
        name: "description",
        content: "Πώς το SERVERA συλλέγει και επεξεργάζεται τα προσωπικά σας δεδομένα.",
      },
      { property: "og:title", content: "Πολιτική Απορρήτου | SERVERA" },
      { property: "og:description", content: "Πολιτική Απορρήτου του SERVERA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight">Πολιτική Απορρήτου</h1>

      <div className="mb-8 rounded-md border border-dashed border-amber-400 bg-amber-50 p-4 text-sm text-amber-900">
        <strong>Σημείωση προς τον ιδιοκτήτη του καταστήματος:</strong> πρότυπο κείμενο — συμπλήρωσε
        τα στοιχεία επιχείρησης/υπεύθυνου επεξεργασίας και επιβεβαίωσε ότι καλύπτει πραγματικά τους
        τρίτους παρόχους που χρησιμοποιείς (π.χ. PayPal, Supabase, Resend) πριν τη δημοσίευση· δεν
        αποτελεί νομική συμβουλή.
      </div>

      <div className="space-y-6 text-sm leading-relaxed text-muted-foreground">
        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">1. Υπεύθυνος επεξεργασίας</h2>
          <p>
            Υπεύθυνος επεξεργασίας των δεδομένων που συλλέγονται μέσω του παρόντος ιστότοπου είναι η
            [Επωνυμία Επιχείρησης], [Διεύθυνση], email: [email επικοινωνίας].
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            2. Ποια δεδομένα συλλέγουμε
          </h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Στοιχεία λογαριασμού: όνομα, email, κωδικός πρόσβασης (κρυπτογραφημένος)</li>
            <li>Στοιχεία παραγγελίας: διεύθυνση αποστολής, τηλέφωνο, προϊόντα, σύνολο πληρωμής</li>
            <li>
              Στοιχεία πληρωμής: επεξεργάζονται απευθείας από τον πάροχο πληρωμών (PayPal) — δεν
              αποθηκεύουμε αριθμούς κάρτας
            </li>
            <li>
              Τεχνικά δεδομένα: cookies λειτουργίας καλαθιού/αγαπημένων (localStorage στη συσκευή
              σας)
            </li>
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            3. Για ποιο σκοπό τα χρησιμοποιούμε
          </h2>
          <p>
            Χρησιμοποιούμε τα δεδομένα σας αποκλειστικά για: επεξεργασία και αποστολή της
            παραγγελίας σας, επικοινωνία σχετικά με την παραγγελία (email επιβεβαίωσης, αποστολής),
            εξυπηρέτηση πελατών και, εφόσον το έχετε αποδεχθεί, ενημερωτικά email.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">4. Πού αποθηκεύονται</h2>
          <p>
            Τα δεδομένα παραγγελιών αποθηκεύονται σε βάση δεδομένων Supabase. Τα email αποστέλλονται
            μέσω της υπηρεσίας Resend. Η πληρωμή με κάρτα/PayPal επεξεργάζεται απευθείας από το
            PayPal. Κανένας από αυτούς τους τρίτους δεν έχει πρόσβαση στα δεδομένα σας πέραν όσων
            χρειάζεται για να εκτελέσει τη δική του υπηρεσία.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            5. Τα δικαιώματά σας (GDPR)
          </h2>
          <p>
            Έχετε δικαίωμα πρόσβασης, διόρθωσης, διαγραφής, περιορισμού της επεξεργασίας και
            φορητότητας των δεδομένων σας, καθώς και δικαίωμα εναντίωσης. Για να ασκήσετε
            οποιοδήποτε από αυτά τα δικαιώματα επικοινωνήστε μαζί μας στη σελίδα{" "}
            <a href="/contact" className="underline hover:text-foreground">
              Επικοινωνίας
            </a>
            .
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">6. Διατήρηση δεδομένων</h2>
          <p>
            Τα δεδομένα παραγγελιών διατηρούνται για όσο διάστημα απαιτείται από τη φορολογική
            νομοθεσία. Τα στοιχεία λογαριασμού διατηρούνται μέχρι να ζητήσετε διαγραφή του
            λογαριασμού σας.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">7. Καταγγελία</h2>
          <p>
            Έχετε δικαίωμα καταγγελίας στην Αρχή Προστασίας Δεδομένων Προσωπικού Χαρακτήρα
            (www.dpa.gr) εάν θεωρείτε ότι η επεξεργασία των δεδομένων σας παραβιάζει τον GDPR.
          </p>
        </section>

        <p className="text-xs">Τελευταία ενημέρωση: [ημερομηνία].</p>
      </div>
    </div>
  );
}
