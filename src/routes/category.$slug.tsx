import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { ProductResults } from "@/components/shop/ProductResults";
import { CatalogSidebar } from "@/components/shop/CatalogSidebar";
import { getCategory } from "@/lib/products";
import { searchCatalog, facetsFor, type SortKey } from "@/lib/catalog";

export const Route = createFileRoute("/category/$slug")({
  validateSearch: (
    s: Record<string, unknown>,
  ): {
    brand?: string[] | undefined;
    sort?: string | undefined;
    max?: string | undefined;
    sale?: string | undefined;
  } => ({
    brand: Array.isArray(s["brand"]) ? (s["brand"] as string[]) : undefined,
    sort: typeof s["sort"] === "string" ? s["sort"] : undefined,
    max: typeof s["max"] === "string" ? s["max"] : undefined,
    sale: typeof s["sale"] === "string" ? s["sale"] : undefined,
  }),
  loader: ({ params }) => {
    const category = getCategory(params.slug);
    if (!category) throw notFound();
    return { category };
  },
  head: ({ loaderData }) => {
    const title = loaderData ? `${loaderData.category.label} | SERVERA` : "Κατηγορία | SERVERA";
    const description = loaderData?.category.description ?? "Προϊόντα ομορφιάς στο SERVERA.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  notFoundComponent: () => (
    <div className="mx-auto max-w-7xl px-4 py-20 text-center">
      <p className="text-xl font-bold">Η κατηγορία δεν βρέθηκε</p>
      <Link to="/" className="mt-4 inline-block underline">
        Επιστροφή στην αρχική
      </Link>
    </div>
  ),
  component: CategoryPage,
});

function CategoryPage() {
  const { category } = Route.useLoaderData();
  const { brand, sort, max, sale } = Route.useSearch();
  const navigate = useNavigate();

  const filters = {
    category: category.slug,
    brand: brand ?? [],
    sort: (sort as SortKey | undefined) ?? "relevance",
    maxPrice: max ? Number(max) : undefined,
    saleOnly: sale === "1",
  };
  const results = searchCatalog(filters);
  const facets = facetsFor(results);

  function setParam(key: string, value: string | string[] | undefined) {
    const next: Record<string, string | string[] | undefined> = { brand, sort, max, sale };
    next[key] = value;
    navigate({ to: "/category/$slug", params: { slug: category.slug }, search: next as never });
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <nav className="mb-4 text-xs text-muted-foreground">
        <Link to="/" className="hover:underline">
          Αρχική
        </Link>{" "}
        / <span>{category.label}</span>
      </nav>
      <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{category.label}</h1>
      <p className="mb-6 mt-2 text-muted-foreground">{category.description}</p>

      <div className="grid gap-8 lg:grid-cols-[240px_1fr]">
        <aside className="h-fit space-y-6 rounded-sm border p-5">
          <CatalogSidebar
            facets={facets}
            selectedBrands={brand ?? []}
            maxPrice={max}
            sort={filters.sort}
            saleOnly={filters.saleOnly}
            onSortChange={(value) => setParam("sort", value)}
            onMaxChange={(value) => setParam("max", value)}
            onSaleOnlyChange={(checked) => setParam("sale", checked ? "1" : undefined)}
            onBrandToggle={(b) => {
              const current = brand ?? [];
              const next = current.includes(b) ? current.filter((x) => x !== b) : [...current, b];
              setParam("brand", next.length ? next : undefined);
            }}
          />
        </aside>

        <div>
          <p className="mb-4 text-sm text-muted-foreground">{results.length} προϊόντα</p>
          <ProductResults key={JSON.stringify(filters)} products={results} />
        </div>
      </div>
    </div>
  );
}
