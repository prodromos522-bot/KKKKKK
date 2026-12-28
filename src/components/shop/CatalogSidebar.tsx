import { SORT_OPTIONS, type SortKey } from "@/lib/catalog";

/**
 * Κοινή sidebar φίλτρων — brand (πολλαπλή επιλογή) + μέγιστη τιμή + ταξινόμηση.
 * Χρησιμοποιείται και από /search και από /category/$slug ώστε και οι δύο
 * να έχουν τα ίδια, πλήρη φίλτρα (πριν, οι σελίδες κατηγορίας είχαν μόνο ένα
 * dropdown brand με μία επιλογή και κανένα φίλτρο τιμής).
 */
export function CatalogSidebar({
  facets,
  selectedBrands,
  maxPrice,
  sort,
  onBrandToggle,
  onMaxChange,
  onSortChange,
  saleOnly,
  onSaleOnlyChange,
}: {
  facets: { brands: { brand: string; count: number }[] };
  selectedBrands: string[];
  maxPrice: string | undefined;
  sort: SortKey;
  onBrandToggle: (brand: string) => void;
  onMaxChange: (value: string | undefined) => void;
  onSortChange: (value: string) => void;
  /** Προαιρετικό: όταν δίνεται μαζί με onSaleOnlyChange, εμφανίζεται και το
   * φίλτρο "Μόνο προσφορές" (π.χ. στις σελίδες κατηγορίας). */
  saleOnly?: boolean;
  onSaleOnlyChange?: (value: boolean) => void;
}) {
  return (
    <>
      <div>
        <h2 className="mb-2 text-sm font-bold">Ταξινόμηση</h2>
        <select
          value={sort}
          onChange={(e) => onSortChange(e.target.value)}
          aria-label="Ταξινόμηση"
          className="h-9 w-full rounded-sm border border-input bg-background px-2 text-sm"
        >
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-bold">Brand</h2>
        {facets.brands.length === 0 ? (
          <p className="text-xs text-muted-foreground">Δεν υπάρχουν brands για εμφάνιση.</p>
        ) : (
          <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
            {facets.brands.slice(0, 20).map(({ brand: b, count }) => {
              const checked = selectedBrands.includes(b);
              return (
                <li key={b}>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onBrandToggle(b)}
                      className="size-4 accent-foreground"
                    />
                    <span className="flex-1">{b}</span>
                    <span className="text-muted-foreground">{count}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div>
        <h2 className="mb-2 text-sm font-bold">Μέγιστη τιμή</h2>
        <input
          type="number"
          name="maxPrice"
          id="filter-max-price"
          min={0}
          value={maxPrice ?? ""}
          onChange={(e) => onMaxChange(e.target.value || undefined)}
          placeholder="π.χ. 50"
          aria-label="Μέγιστη τιμή"
          autoComplete="off"
          className="h-9 w-full rounded-sm border border-input bg-background px-2 text-sm"
        />
      </div>

      {onSaleOnlyChange && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!saleOnly}
            onChange={(e) => onSaleOnlyChange(e.target.checked)}
            className="size-4 accent-sale"
          />
          Μόνο προσφορές
        </label>
      )}
    </>
  );
}
