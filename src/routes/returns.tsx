import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/returns")({
  head: () => ({
    meta: [
      { title: "Επιστροφές | SERVERA" },
      {
        name: "description",
        content: "Πολιτική επιστροφών και δικαίωμα υπαναχώρησης στο SERVERA.",
      },
      { property: "og:title", content: "Επιστροφές | SERVERA" },
      { property: "og:description", content: "Πολιτική επιστροφών του SERVERA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ReturnsPage,
});

function ReturnsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight">Επιστροφές</h1>

      <div className="mb-8 rounded-md border border-dashed border-amber-400 bg-amber-50 p-4 text-sm text-amber-900">
        <strong>Σημείωση προς τον ιδιοκτήτη του καταστήματος:</strong> το κείμενο αντιστοιχεί στο
        ελάχιστο που προβλέπει ο νόμος για εξ αποστάσεως πωλήσεις στην ΕΕ (14 ημέρες υπαναχώρηση).
        Προσάρμοσέ το στη δική σου πραγματική διαδικασία (ποιος πληρώνει τα μεταφορικά επιστροφής,
        πού στέλνονται τα δέματα, κ.λπ.) πριν τη δημοσίευση.
      </div>

      <div className="space-y-6 text-sm leading-relaxed text-muted-foreground">
        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">1. Δικαίωμα υπαναχώρησης</h2>
          <p>
            Έχετε δικαίωμα να υπαναχωρήσετε από την αγορά σας, χωρίς να δικαιολογήσετε την απόφασή
            σας, εντός <strong>14 ημερολογιακών ημερών</strong> από την ημέρα που εσείς ή τρίτο
            πρόσωπο που υποδείξατε παραλάβατε τα προϊόντα.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">2. Προϋποθέσεις</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Το προϊόν να είναι αχρησιμοποίητο και στην αρχική του συσκευασία</li>
            <li>Να επισυνάπτεται η απόδειξη/τιμολόγιο αγοράς</li>
            <li>
              Για λόγους υγιεινής, προϊόντα όπως αρώματα, καλλυντικά και προϊόντα περιποίησης που
              έχουν ανοιχτεί/χρησιμοποιηθεί δεν γίνονται δεκτά προς επιστροφή, εκτός αν είναι
              ελαττωματικά
            </li>
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">3. Πώς να κάνετε επιστροφή</h2>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Επικοινωνήστε μαζί μας μέσω της σελίδας{" "}
              <a href="/contact" className="underline hover:text-foreground">
                Επικοινωνίας
              </a>{" "}
              αναφέροντας τον αριθμό παραγγελίας σας
            </li>
            <li>Θα σας στείλουμε οδηγίες και τη διεύθυνση αποστολής επιστροφής</li>
            <li>
              Συσκευάστε το προϊόν με προσοχή και αποστείλετέ το εντός 14 ημερών από την αίτηση
            </li>
          </ol>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">4. Επιστροφή χρημάτων</h2>
          <p>
            Μόλις παραλάβουμε και ελέγξουμε το προϊόν, θα προχωρήσουμε σε επιστροφή του ποσού με τον
            ίδιο τρόπο πληρωμής που χρησιμοποιήσατε, εντός 14 ημερών.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            5. Ελαττωματικό ή λάθος προϊόν
          </h2>
          <p>
            Αν παραλάβατε ελαττωματικό προϊόν ή διαφορετικό από αυτό που παραγγείλατε, επικοινωνήστε
            άμεσα μαζί μας — η αλλαγή/επιστροφή σε αυτή την περίπτωση γίνεται χωρίς καμία επιβάρυνση
            για εσάς.
          </p>
        </section>

        <p className="text-xs">Τελευταία ενημέρωση: [ημερομηνία].</p>
      </div>
    </div>
  );
}
