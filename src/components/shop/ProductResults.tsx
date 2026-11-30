import type { Product } from "@/lib/products";
import { ProductCard } from "./ProductCard";

/**
 * Καθαρό grid αποτελεσμάτων — καμία δική του λογική φιλτραρίσματος/ταξινόμησης.
 * Χρησιμοποιείται από /search και /category/$slug, που φέρνουν ήδη
 * φιλτραρισμένη/ταξινομημένη λίστα μέσω src/lib/catalog.ts, ώστε να μην
 * υπάρχουν δύο ανεξάρτητα (και ασύμβατα) συστήματα φίλτρων στο ίδιο app.
 */
export function ProductResults({
  products,
  emptyMessage = "Δεν βρέθηκαν προϊόντα με αυτά τα φίλτρα.",
}: {
  products: Product[];
  emptyMessage?: string;
}) {
  if (products.length === 0) {
    return <p className="py-16 text-center text-muted-foreground">{emptyMessage}</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3 lg:grid-cols-5">
      {products.map((p) => (
        <ProductCard key={p.id} p={p} />
      ))}
    </div>
  );
}
