import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Όροι Χρήσης | SERVERA" },
      {
        name: "description",
        content: "Όροι χρήσης και πώλησης του online καταστήματος SERVERA.",
      },
      { property: "og:title", content: "Όροι Χρήσης | SERVERA" },
      { property: "og:description", content: "Όροι χρήσης και πώλησης του SERVERA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight">Όροι Χρήσης</h1>

      <div className="mb-8 rounded-md border border-dashed border-amber-400 bg-amber-50 p-4 text-sm text-amber-900">
        <strong>Σημείωση προς τον ιδιοκτήτη του καταστήματος:</strong> το κείμενο παρακάτω είναι
        ένα γενικό πρότυπο. Πριν βάλεις το κατάστημα σε λειτουργία πρέπει να το αντικαταστήσεις/
        συμπληρώσεις με τα πραγματικά στοιχεία της επιχείρησής σου (επωνυμία, ΑΦΜ, ΓΕΜΗ, έδρα) και
        ιδανικά να το ελέγξει δικηγόρος — δεν αποτελεί νομική συμβουλή.
      </div>

      <div className="space-y-6 text-sm leading-relaxed text-muted-foreground">
        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">1. Στοιχεία επιχείρησης</h2>
          <p>
            Το παρόν ηλεκτρονικό κατάστημα («SERVERA», «εμείς») λειτουργεί από την επιχείρηση
            [Επωνυμία Επιχείρησης], με έδρα [Διεύθυνση], ΑΦΜ [—], ΔΟΥ [—], αριθμό ΓΕΜΗ [—]. Για
            οποιαδήποτε επικοινωνία δείτε τη σελίδα{" "}
            <a href="/contact" className="underline hover:text-foreground">
              Επικοινωνίας
            </a>
            .
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">2. Αποδοχή όρων</h2>
          <p>
            Η πλοήγηση και η πραγματοποίηση παραγγελίας στο SERVERA συνεπάγεται την πλήρη και
            ανεπιφύλακτη αποδοχή των παρόντων όρων χρήσης. Αν δεν συμφωνείτε με κάποιον όρο,
            παρακαλούμε μην προχωρήσετε σε χρήση του ιστότοπου.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">3. Προϊόντα &amp; τιμές</h2>
          <p>
            Καταβάλλουμε κάθε δυνατή προσπάθεια ώστε οι περιγραφές, εικόνες και τιμές των
            προϊόντων να είναι ακριβείς. Οι τιμές περιλαμβάνουν ΦΠΑ όπου αυτό αναφέρεται. Σε
            περίπτωση προφανούς τεχνικού σφάλματος στην τιμή ενός προϊόντος, διατηρούμε το
            δικαίωμα να ακυρώσουμε τη σχετική παραγγελία ενημερώνοντάς σας άμεσα.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">4. Παραγγελία &amp; πληρωμή</h2>
          <p>
            Η παραγγελία θεωρείται ολοκληρωμένη όταν λάβετε email επιβεβαίωσης. Δεχόμαστε τις
            μεθόδους πληρωμής που εμφανίζονται στο βήμα ολοκλήρωσης αγοράς. Διατηρούμε το δικαίωμα
            να μην αποδεχθούμε ή να ακυρώσουμε παραγγελία σε περίπτωση υποψίας απάτης ή μη
            διαθεσιμότητας του προϊόντος.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">5. Επιστροφές</h2>
          <p>
            Για το δικαίωμα υπαναχώρησης και τη διαδικασία επιστροφών δείτε τη σελίδα{" "}
            <a href="/returns" className="underline hover:text-foreground">
              Επιστροφές
            </a>
            .
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            6. Προσωπικά δεδομένα
          </h2>
          <p>
            Η επεξεργασία των προσωπικών σας δεδομένων γίνεται σύμφωνα με την{" "}
            <a href="/privacy" className="underline hover:text-foreground">
              Πολιτική Απορρήτου
            </a>{" "}
            μας.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            7. Περιορισμός ευθύνης
          </h2>
          <p>
            Το SERVERA δεν ευθύνεται για ζημία που τυχόν προκύψει από τη χρήση του ιστότοπου, πέραν
            όσων προβλέπει αναγκαστικά ο νόμος περί προστασίας καταναλωτή.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            8. Εφαρμοστέο δίκαιο
          </h2>
          <p>
            Οι παρόντες όροι διέπονται από το Ελληνικό Δίκαιο. Αρμόδια είναι τα Δικαστήρια [Πόλη].
          </p>
        </section>

        <p className="text-xs">Τελευταία ενημέρωση: [ημερομηνία].</p>
      </div>
    </div>
  );
}
