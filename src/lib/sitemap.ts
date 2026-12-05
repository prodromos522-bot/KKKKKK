/**
 * Παράγει sitemap.xml δυναμικά από τον κατάλογο (products.ts), αντί να
 * γράφεται χειροκίνητα ένα static αρχείο που θα ξεμείνει αμέσως πίσω από την
 * πραγματική λίστα προϊόντων/κατηγοριών. Σερβίρεται απευθείας από το
 * src/server.ts (πριν περάσει στον TanStack Start handler), ώστε να έχει
 * σωστό content-type (application/xml) αντί να γίνει HTML σελίδα.
 *
 * Το robots.txt ΔΕΝ περνάει από εδώ — υπάρχει ήδη ως στατικό αρχείο στο
 * public/robots.txt, και η στατική εξυπηρέτηση αρχείων (Vite dev server /
 * hosting static assets) προηγείται πάντα από το src/server.ts fetch handler,
 * άρα ένα δυναμικό robots.txt εδώ θα ήταν νεκρός κώδικας.
 */
import { products, categories } from "./products";

const STATIC_PATHS = ["/", "/search", "/contact", "/terms", "/privacy", "/returns"];

export function buildSitemapXml(origin: string): string {
  const urls: { loc: string; priority?: string }[] = [
    ...STATIC_PATHS.map((p) => ({ loc: p, priority: p === "/" ? "1.0" : "0.6" })),
    ...categories.map((c) => ({ loc: `/category/${c.slug}`, priority: "0.7" })),
    ...products.map((p) => ({ loc: `/product/${p.id}`, priority: "0.8" })),
  ];

  const body = urls
    .map(
      ({ loc, priority }) =>
        `  <url><loc>${origin}${loc}</loc>${priority ? `<priority>${priority}</priority>` : ""}</url>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}
