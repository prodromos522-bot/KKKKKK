import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ProductGrid } from "@/components/shop/ProductGrid";
import { searchCatalog, facetsFor, autocomplete, SORT_OPTIONS, type SortKey } from "@/lib/catalog";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/search")({
  validateSearch: (s: Record<string, unknown>): {
    q?: string | undefined;
    brand?: string[] | undefined;
    sort?: string | undefined;
    max?: string | undefined;
  } => ({
    q: typeof s["q"] === "string" ? s["q"] : undefined,
    brand: Array.isArray(s["brand"]) ? (s["brand"] as string[]) : undefined,
    sort: typeof s["sort"] === "string" ? s["sort"] : undefined,
    max: typeof s["max"] === "string" ? s["max"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Αναζήτηση | SERVERA" },
      { name: "description", content: "Αναζητήστε αρώματα, καλλυντικά και brands στο SERVERA." },
      { property: "og:title", content: "Αναζήτηση | SERVERA" },
      {
        property: "og:description",
        content: "Αναζητήστε αρώματα, καλλυντικά και brands στο SERVERA.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SearchPage,
});

function SearchPage() {
  const { q = "", brand, sort, max } = Route.useSearch();
  const navigate = useNavigate();
  const [suggestions, setSuggestions] = useState(autocomplete(q));
  const [query, setQuery] = useState(q);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const filters = {
    q,
    brand: brand ?? [],
    sort: (sort as SortKey | undefined) ?? "relevance",
    maxPrice: max ? Number(max) : undefined,
  };
  const results = searchCatalog(filters);
  const facets = facetsFor(results);

  function setParam(key: string, value: string | string[] | undefined) {
    const next: Record<string, string | string[] | undefined> = { q, brand, sort, max };
    next[key] = value;
    navigate({ to: "/search", search: next as never });
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="text-3xl font-extrabold tracking-tight">
        {q ? <>Αποτελέσματα για «{q}»</> : "Αναζήτηση"}
      </h1>

      <div className="mt-6 grid gap-8 lg:grid-cols-[240px_1fr]">
        {/* Φίλτρα (faceted) */}
        <aside className="h-fit space-y-6 rounded-sm border p-5">
          <div className="relative">
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSuggestions(autocomplete(e.target.value));
                setShowSuggestions(true);
              }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
              placeholder="Αναζήτηση…"
              aria-label="Αναζήτηση"
              className="h-10 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none focus:border-foreground"
            />
            {showSuggestions && suggestions.length > 0 && (
              <ul className="absolute z-10 mt-1 w-full rounded-sm border bg-background shadow-md">
                {suggestions.map((s, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className="block w-full px-3 py-2 text-left text-sm hover:bg-secondary"
                      onMouseDown={() => {
                        setQuery(s.label);
                        setShowSuggestions(false);
                        navigate({ to: "/search", search: { q: s.label, brand, sort, max } });
                      }}
                    >
                      <span className="mr-2 rounded-sm bg-muted px-1 text-[10px] uppercase">
                        {s.type === "brand" ? "Brand" : "Προϊόν"}
                      </span>
                      {s.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h2 className="mb-2 text-sm font-bold">Ταξινόμηση</h2>
            <select
              value={sort ?? "relevance"}
              onChange={(e) => setParam("sort", e.target.value)}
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
            <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
              {facets.brands.slice(0, 20).map(({ brand: b, count }) => {
                const checked = (brand ?? []).includes(b);
                return (
                  <li key={b}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? (brand ?? []).filter((x) => x !== b)
                            : [...(brand ?? []), b];
                          setParam("brand", next.length ? next : undefined);
                        }}
                        className="size-4 accent-foreground"
                      />
                      <span className="flex-1">{b}</span>
                      <span className="text-muted-foreground">{count}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>

          <div>
            <h2 className="mb-2 text-sm font-bold">Μέγιστη τιμή</h2>
            <input
              type="number"
              min={0}
              value={max ?? ""}
              onChange={(e) => setParam("max", e.target.value || undefined)}
              placeholder="π.χ. 50"
              aria-label="Μέγιστη τιμή"
              className="h-9 w-full rounded-sm border border-input bg-background px-2 text-sm"
            />
          </div>
        </aside>

        {/* Αποτελέσματα */}
        <div>
          <p className="mb-4 text-sm text-muted-foreground">{results.length} προϊόντα</p>
          {results.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-muted-foreground">
                {q ? "Δεν βρέθηκαν προϊόντα. Δοκιμάστε άλλη λέξη ή αίρεστε φίλτρα." : "Γράψτε προϊόν ή brand στο πεδίο αναζήτησης."}
              </p>
              <Link
                to="/category/$slug"
                params={{ slug: "ekptoseis" }}
                className="mt-4 inline-block font-semibold underline"
              >
                Δείτε τις προσφορές
              </Link>
            </div>
          ) : (
            <ProductGrid key={JSON.stringify(filters)} products={results} />
          )}
        </div>
      </div>
    </div>
  );
}
