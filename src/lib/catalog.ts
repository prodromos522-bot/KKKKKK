/**
 * Search & Discovery — filters, sorting, autocomplete, faceted search
 * πάνω στο static catalogue (src/lib/products.ts).
 */
import { products, brands as allBrands, categories, type Product } from "./products";

export interface SearchFilters {
  q?: string;
  brand?: string[];
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  rating?: number;
  saleOnly?: boolean;
  newOnly?: boolean;
  sort?: SortKey;
}

export type SortKey = "relevance" | "price-asc" | "price-desc" | "rating" | "newest" | "discount";

function normalize(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Tokenized relevance: κάθε token πρέπει να ταιριάζει σε brand/name/desc. */
function matches(p: Product, tokens: string[]): number {
  const haystack = normalize(`${p.brand} ${p.name} ${p.desc}`);
  let score = 0;
  for (const t of tokens) {
    if (!haystack.includes(t)) return 0;
    if (normalize(p.brand).startsWith(t)) score += 3;
    else if (normalize(p.name).includes(t)) score += 2;
    else score += 1;
  }
  return score;
}

export function searchCatalog(filters: SearchFilters): Product[] {
  const tokens = (filters.q ?? "").trim().split(/\s+/).filter(Boolean).map(normalize);
  let list = products.filter((p) => {
    if (tokens.length > 0 && matches(p, tokens) === 0) return false;
    if (filters.brand?.length && !filters.brand.includes(p.brand)) return false;
    if (filters.category && !p.categories.includes(filters.category)) return false;
    if (filters.minPrice !== undefined && p.price < filters.minPrice) return false;
    if (filters.maxPrice !== undefined && p.price > filters.maxPrice) return false;
    if (filters.rating !== undefined && p.rating < filters.rating) return false;
    if (filters.saleOnly && !p.oldPrice) return false;
    if (filters.newOnly && !p.isNew) return false;
    return true;
  });

  switch (filters.sort) {
    case "price-asc":
      list = [...list].sort((a, b) => a.price - b.price);
      break;
    case "price-desc":
      list = [...list].sort((a, b) => b.price - a.price);
      break;
    case "rating":
      list = [...list].sort((a, b) => b.rating - a.rating);
      break;
    case "newest":
      list = [...list].sort((a, b) => Number(!!b.isNew) - Number(!!a.isNew));
      break;
    case "discount":
      list = [...list].sort(
        (a, b) => discountOf(b) - discountOf(a),
      );
      break;
    default:
      if (tokens.length > 0) {
        list = [...list].sort((a, b) => matches(b, tokens) - matches(a, tokens));
      }
  }
  return list;
}

function discountOf(p: Product): number {
  return p.oldPrice ? 1 - p.price / p.oldPrice : 0;
}

/** Facets για το UI: brand counts, price range, categories. */
export function facetsFor(list: Product[]) {
  const brandCounts = new Map<string, number>();
  let min = Infinity;
  let max = 0;
  for (const p of list) {
    brandCounts.set(p.brand, (brandCounts.get(p.brand) ?? 0) + 1);
    min = Math.min(min, p.price);
    max = Math.max(max, p.price);
  }
  if (!isFinite(min)) min = 0;
  return {
    brands: [...brandCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([brand, count]) => ({ brand, count })),
    categories: categories.map((c) => ({
      slug: c.slug,
      label: c.label,
      count: products.filter((p) => p.categories.includes(c.slug)).length,
    })),
    priceRange: { min, max },
  };
}

/** Autocomplete — προτάσεις brand/product για το header search. */
export function autocomplete(query: string, limit = 6): { type: "brand" | "product"; label: string; id?: string }[] {
  const q = normalize(query.trim());
  if (!q) return [];
  const out: { type: "brand" | "product"; label: string; id?: string }[] = [];
  for (const b of allBrands) {
    if (normalize(b).includes(q)) {
      out.push({ type: "brand", label: b });
      if (out.length >= limit) return out;
    }
  }
  for (const p of products) {
    if (normalize(`${p.brand} ${p.name}`).includes(q)) {
      out.push({ type: "product", label: `${p.brand} ${p.name}`, id: p.id });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "relevance", label: "Συνάφεια" },
  { value: "price-asc", label: "Τιμή: χαμηλή → υψηλή" },
  { value: "price-desc", label: "Τιμή: υψηλή → χαμηλή" },
  { value: "rating", label: "Καλύτερη βαθμολογία" },
  { value: "newest", label: "Νέα προϊόντα" },
  { value: "discount", label: "Μεγαλύτερη έκπτωση" },
];
