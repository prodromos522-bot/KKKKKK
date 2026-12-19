import { useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import {
  Heart,
  RotateCcw,
  ShieldCheck,
  Truck,
  ZoomIn,
  X,
  ChevronLeft,
  ChevronRight,
  PackageCheck,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badges } from "@/components/shop/ProductCard";
import { ProductRail } from "@/components/shop/ProductRail";
import { Stars } from "@/components/shop/Stars";
import { PaymentLogoStrip } from "@/components/shop/PaymentLogos";
import { useCart } from "@/lib/cart";
import { products, type Product } from "@/lib/products";
import { getProductDetail, type ProductDetail } from "@/lib/product-detail.functions";

type ProductVariant = ProductDetail["variants"][number];
import { formatPrice } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/product/$id")({
  loader: async ({ params }) => {
    const product = await getProductDetail({ data: { id: params.id } });
    if (!product) throw notFound();
    return { product };
  },
  head: ({ loaderData }) => {
    const p = loaderData?.product;
    const title = p ? `${p.brand} ${p.name} | SERVERA` : "Προϊόν | SERVERA";
    const description = p
      ? `${p.brand} ${p.name} – ${p.desc} ${p.size}. ${formatPrice(p.price)}`
      : "Προϊόν στο SERVERA.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "product" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  notFoundComponent: () => (
    <div className="mx-auto max-w-7xl px-4 py-20 text-center">
      <p className="text-xl font-bold">Το προϊόν δεν βρέθηκε</p>
      <Link to="/" className="mt-4 inline-block underline">
        Επιστροφή στην αρχική
      </Link>
    </div>
  ),
  component: ProductPage,
});

function ProductPage() {
  const { product: p } = Route.useLoaderData();
  const { add, setOpen, wishlist, toggleWish } = useCart();
  const [qty, setQty] = useState(1);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const selectedVariant = selectedVariantId
    ? (p.variants.find((v: ProductVariant) => v.id === selectedVariantId) ?? null)
    : null;
  const effectivePrice = selectedVariant?.price ?? p.price;
  const effectiveStock = selectedVariant ? selectedVariant.stock : p.stock;
  const [activeImage, setActiveImage] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("description");
  const wished = wishlist.includes(p.id);
  const gallery = p.images.length ? p.images : p.image ? [p.image] : [];
  const currentImage = gallery[activeImage] ?? gallery[0];
  const related: Product[] = p.relatedProducts.length
    ? p.relatedProducts.filter((item) => item.image)
    : products
        .filter(
          (item) =>
            item.id !== p.id &&
            (item.brand === p.brand ||
              item.categories.some((category) => p.categories.includes(category))),
        )
        .slice(0, 10);
  const discount =
    !selectedVariant && p.oldPrice && p.oldPrice > p.price
      ? Math.round((1 - p.price / p.oldPrice) * 100)
      : 0;
  const specs = Object.entries(p.specifications ?? {});
  const maxQty = effectiveStock === null ? 10 : Math.max(1, Math.min(10, effectiveStock));
  const sections = [
    { id: "description", label: "Περιγραφή", visible: true },
    { id: "specifications", label: "Χαρακτηριστικά", visible: specs.length > 0 },
    { id: "ingredients", label: "Συστατικά", visible: Boolean(p.ingredients) },
    { id: "usage", label: "Οδηγίες χρήσης", visible: Boolean(p.usageInstructions) },
    { id: "manufacturer", label: "Κατασκευαστής", visible: Boolean(p.manufacturerInfo) },
    { id: "reviews", label: `Κριτικές (${p.reviews})`, visible: p.reviewItems.length > 0 },
  ].filter((section) => section.visible);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: `${p.brand} ${p.name}`,
    description: `${p.desc} (${p.size})`,
    sku: p.id,
    brand: { "@type": "Brand", name: p.brand },
    image: gallery,
    aggregateRating:
      p.reviews > 0
        ? { "@type": "AggregateRating", ratingValue: p.rating, reviewCount: p.reviews }
        : undefined,
    offers: {
      "@type": "Offer",
      priceCurrency: "EUR",
      price: p.price.toFixed(2),
      availability: p.stock === 0 ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
    },
  };

  function moveImage(direction: number) {
    if (!gallery.length) return;
    setActiveImage((current) => (current + direction + gallery.length) % gallery.length);
  }

  return (
    <>
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger -- server data is serialized as JSON
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <div className="mx-auto max-w-7xl px-4 pb-12 pt-5">
        <nav className="mb-6 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Link to="/" className="hover:text-foreground">
            Αρχική
          </Link>
          <span>/</span>
          {p.categories[0] && (
            <Link
              to="/category/$slug"
              params={{ slug: p.categories[0] }}
              className="hover:text-foreground"
            >
              {p.categories[0]}
            </Link>
          )}
          <span>/</span>
          <span className="max-w-[220px] truncate text-foreground">
            {p.brand} {p.name}
          </span>
        </nav>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(380px,.92fr)] lg:gap-12">
          <section aria-label="Φωτογραφίες προϊόντος" className="min-w-0">
            <div className="grid gap-3 sm:grid-cols-[76px_minmax(0,1fr)]">
              {gallery.length > 1 && (
                <div className="order-2 flex gap-2 overflow-x-auto sm:order-1 sm:flex-col">
                  {gallery.map((image, index) => (
                    <button
                      key={image + index}
                      type="button"
                      onClick={() => setActiveImage(index)}
                      aria-label={`Φωτογραφία ${index + 1}`}
                      aria-pressed={activeImage === index}
                      className={cn(
                        "size-[68px] shrink-0 overflow-hidden rounded-sm border bg-white p-1 transition",
                        activeImage === index
                          ? "border-foreground ring-1 ring-foreground"
                          : "border-border hover:border-foreground/50",
                      )}
                    >
                      <img
                        src={image}
                        alt=""
                        className="h-full w-full object-contain"
                        loading="lazy"
                      />
                    </button>
                  ))}
                </div>
              )}

              <div className="group relative order-1 flex min-h-[360px] items-center justify-center overflow-hidden rounded-sm border bg-[#faf9f7] sm:order-2 lg:min-h-[590px]">
                {currentImage ? (
                  <button
                    type="button"
                    className="absolute inset-0 flex h-full w-full items-center justify-center"
                    onClick={() => setZoomOpen(true)}
                    aria-label="Μεγέθυνση φωτογραφίας προϊόντος"
                  >
                    <img
                      src={currentImage}
                      alt={`${p.brand} ${p.name}`}
                      width={900}
                      height={900}
                      fetchPriority="high"
                      className="h-full max-h-[590px] w-full object-contain p-8 transition-transform duration-500 group-hover:scale-[1.025] lg:p-12"
                    />
                    <span className="absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-full bg-white/95 px-3 py-2 text-xs font-medium shadow-sm">
                      <ZoomIn className="size-4" /> Μεγέθυνση
                    </span>
                  </button>
                ) : (
                  <div className="p-10 text-center text-sm text-muted-foreground">
                    Δεν έχει προστεθεί φωτογραφία για αυτό το προϊόν.
                  </div>
                )}
                <div className="absolute left-4 top-4 pointer-events-none">
                  <Badges p={p} />
                </div>
                {gallery.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => moveImage(-1)}
                      aria-label="Προηγούμενη φωτογραφία"
                      className="absolute left-3 top-1/2 rounded-full border bg-white/90 p-2 opacity-0 shadow-sm transition group-hover:opacity-100 focus:opacity-100"
                    >
                      <ChevronLeft className="size-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveImage(1)}
                      aria-label="Επόμενη φωτογραφία"
                      className="absolute right-3 top-1/2 rounded-full border bg-white/90 p-2 opacity-0 shadow-sm transition group-hover:opacity-100 focus:opacity-100"
                    >
                      <ChevronRight className="size-5" />
                    </button>
                  </>
                )}
              </div>
            </div>
            {gallery.length > 1 && (
              <p className="mt-2 text-center text-xs text-muted-foreground">
                {activeImage + 1} / {gallery.length} φωτογραφίες
              </p>
            )}
          </section>

          <section className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[.18em] text-muted-foreground">
              {p.brand}
            </p>
            <h1 className="mt-2 text-2xl font-semibold leading-tight tracking-tight md:text-3xl">
              {p.name}
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">{p.desc}</p>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              {p.reviews > 0 ? (
                <Stars rating={p.rating} reviews={p.reviews} />
              ) : (
                <span className="text-sm text-muted-foreground">
                  Δεν υπάρχουν ακόμη αξιολογήσεις
                </span>
              )}
              {p.categories.slice(0, 2).map((category) => (
                <span
                  key={category}
                  className="rounded-full bg-secondary px-3 py-1 text-[11px] font-medium"
                >
                  {category}
                </span>
              ))}
            </div>

            <div className="mt-7 border-y py-5">
              <div className="flex flex-wrap items-baseline gap-3">
                <span
                  className={cn("text-3xl font-bold tracking-tight", discount > 0 && "text-sale")}
                >
                  {formatPrice(effectivePrice)}
                </span>
                {!selectedVariant && p.oldPrice && discount > 0 && (
                  <span className="text-base text-muted-foreground line-through">
                    {formatPrice(p.oldPrice)}
                  </span>
                )}
                {discount > 0 && (
                  <span className="rounded-sm bg-sale-soft px-2 py-1 text-xs font-bold text-sale">
                    -{discount}%
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Συμπεριλαμβάνεται ΦΠΑ</p>
            </div>

            {p.variants.length > 0 ? (
              <div className="mt-6">
                <p className="mb-2 text-sm font-semibold">Παραλλαγή</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedVariantId(null);
                      setQty(1);
                    }}
                    className={cn(
                      "inline-flex min-h-10 items-center rounded-sm border px-4 text-sm font-medium transition",
                      !selectedVariant
                        ? "border-foreground bg-foreground text-background"
                        : "border-input hover:border-foreground",
                    )}
                  >
                    {p.size || "Βασικό"}
                  </button>
                  {p.variants.map((variant: ProductVariant) => {
                    const outOfStock = variant.stock <= 0;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        disabled={outOfStock}
                        onClick={() => {
                          setSelectedVariantId(variant.id);
                          setQty(1);
                        }}
                        className={cn(
                          "inline-flex min-h-10 items-center gap-1.5 rounded-sm border px-4 text-sm font-medium transition",
                          outOfStock
                            ? "cursor-not-allowed border-input text-muted-foreground line-through"
                            : selectedVariantId === variant.id
                              ? "border-foreground bg-foreground text-background"
                              : "border-input hover:border-foreground",
                        )}
                      >
                        {variant.name}
                        {variant.price != null && variant.price !== p.price && (
                          <span className="text-xs opacity-80">{formatPrice(variant.price)}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {selectedVariant && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Κωδικός: {selectedVariant.sku}
                  </p>
                )}
              </div>
            ) : (
              p.size && (
                <div className="mt-6">
                  <p className="mb-2 text-sm font-semibold">Μέγεθος / συσκευασία</p>
                  <span className="inline-flex min-h-10 items-center rounded-sm border border-foreground px-4 text-sm font-medium">
                    {p.size}
                  </span>
                </div>
              )
            )}

            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-semibold">Διαθεσιμότητα</span>
                {effectiveStock === null ? (
                  <span className="text-xs text-muted-foreground">
                    Επιβεβαίωση κατά την παραγγελία
                  </span>
                ) : effectiveStock > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="size-4" /> Άμεσα διαθέσιμο ({effectiveStock})
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-destructive">
                    Προσωρινά εξαντλημένο
                  </span>
                )}
              </div>
              {!p.canAddToCart && (
                <p className="mb-3 text-xs font-medium text-destructive">
                  Η τιμή του προϊόντος δεν έχει συγχρονιστεί ακόμη με το καλάθι. Η προσθήκη έχει
                  απενεργοποιηθεί για να αποφευχθεί λανθασμένη χρέωση.
                </p>
              )}
              <div className="flex gap-2">
                <select
                  value={qty}
                  onChange={(event) => setQty(Number(event.target.value))}
                  aria-label="Ποσότητα"
                  className="h-12 w-[88px] rounded-sm border bg-background px-3 text-sm"
                  disabled={effectiveStock === 0 || !p.canAddToCart}
                >
                  {Array.from({ length: maxQty }, (_, index) => index + 1).map((number) => (
                    <option key={number} value={number}>
                      {number}
                    </option>
                  ))}
                </select>
                <Button
                  size="xl"
                  variant="sale"
                  className="h-12 flex-1 text-sm font-semibold"
                  disabled={effectiveStock === 0 || !p.canAddToCart}
                  onClick={() => {
                    add(
                      p.id,
                      qty,
                      selectedVariant
                        ? {
                            id: selectedVariant.id,
                            name: selectedVariant.name,
                            sku: selectedVariant.sku,
                            price: selectedVariant.price,
                          }
                        : undefined,
                    );
                    toast.success("Προστέθηκε στο καλάθι", {
                      description: selectedVariant
                        ? `${p.brand} ${p.name} (${selectedVariant.name})`
                        : `${p.brand} ${p.name}`,
                    });
                    setOpen(true);
                  }}
                >
                  Προσθήκη στο καλάθι
                </Button>
                <Button
                  size="xl"
                  variant="outline"
                  className="h-12 w-12 shrink-0"
                  aria-label="Αγαπημένα"
                  onClick={() => toggleWish(p.id)}
                >
                  <Heart className={cn("size-5", wished && "fill-sale text-sale")} />
                </Button>
              </div>
            </div>

            <div className="mt-7 space-y-4 border-t pt-6 text-sm">
              <div className="flex items-center gap-3">
                <Truck className="size-4 shrink-0 text-muted-foreground" /> Παράδοση σύμφωνα με τις
                επιλογές αποστολής στο checkout
              </div>
              <div className="flex items-center gap-3">
                <RotateCcw className="size-4 shrink-0 text-muted-foreground" /> Επιστροφές σύμφωνα
                με την πολιτική SERVERA
              </div>
              <div className="flex items-center gap-3">
                <ShieldCheck className="size-4 shrink-0 text-muted-foreground" /> Ασφαλείς πληρωμές
              </div>
              <div className="flex items-center gap-3">
                <PackageCheck className="size-4 shrink-0 text-muted-foreground" /> Παρακολούθηση
                παραγγελίας μετά την αποστολή
              </div>
            </div>
            <div className="mt-6">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Τρόποι πληρωμής
              </p>
              <PaymentLogoStrip />
            </div>
          </section>
        </div>

        <section className="mt-14 border-t pt-8">
          <div className="flex flex-wrap gap-2 border-b">
            {sections.map((section) => (
              <button
                key={section.id}
                type="button"
                onClick={() => setActiveSection(section.id)}
                className={cn(
                  "border-b-2 px-3 py-3 text-sm font-semibold transition",
                  activeSection === section.id
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {section.label}
              </button>
            ))}
          </div>
          <div className="max-w-4xl py-7">
            {activeSection === "description" && (
              <div>
                <h2 className="mb-3 text-xl font-semibold">Περιγραφή προϊόντος</h2>
                <p className="whitespace-pre-line text-sm leading-7 text-muted-foreground">
                  {p.desc}
                </p>
              </div>
            )}
            {activeSection === "specifications" && (
              <div>
                <h2 className="mb-4 text-xl font-semibold">Χαρακτηριστικά</h2>
                <dl className="divide-y">
                  {specs.map(([key, value]) => (
                    <div key={key} className="grid gap-1 py-3 text-sm sm:grid-cols-[220px_1fr]">
                      <dt className="font-semibold">{key}</dt>
                      <dd className="text-muted-foreground">{String(value)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            {activeSection === "ingredients" && (
              <div>
                <h2 className="mb-3 text-xl font-semibold">Σύνθεση / συστατικά</h2>
                <p className="whitespace-pre-line text-sm leading-7 text-muted-foreground">
                  {p.ingredients}
                </p>
              </div>
            )}
            {activeSection === "usage" && (
              <div>
                <h2 className="mb-3 text-xl font-semibold">Οδηγίες χρήσης</h2>
                <p className="whitespace-pre-line text-sm leading-7 text-muted-foreground">
                  {p.usageInstructions}
                </p>
              </div>
            )}
            {activeSection === "manufacturer" && (
              <div>
                <h2 className="mb-3 text-xl font-semibold">Πληροφορίες κατασκευαστή</h2>
                <p className="whitespace-pre-line text-sm leading-7 text-muted-foreground">
                  {p.manufacturerInfo}
                </p>
              </div>
            )}
            {activeSection === "reviews" && (
              <div>
                <h2 className="mb-4 text-xl font-semibold">Αξιολογήσεις πελατών</h2>
                <div className="mb-5 flex items-center gap-3">
                  <span className="text-3xl font-bold">{p.rating.toFixed(1)}</span>
                  <div>
                    <Stars rating={p.rating} reviews={p.reviews} />
                    <p className="mt-1 text-xs text-muted-foreground">
                      {p.reviews} εγκεκριμένες αξιολογήσεις
                    </p>
                  </div>
                </div>
                <div className="space-y-5">
                  {p.reviewItems.map((review) => (
                    <article key={review.id} className="border-t pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">{review.reviewerName}</p>
                        <span className="text-xs text-muted-foreground">
                          {new Date(review.createdAt).toLocaleDateString("el-GR")}
                        </span>
                      </div>
                      <Stars rating={review.rating} reviews={0} />
                      <h3 className="mt-2 text-sm font-semibold">{review.title}</h3>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">{review.body}</p>
                      {review.verifiedPurchase && (
                        <span className="mt-2 inline-block text-xs font-medium text-emerald-700">
                          Επιβεβαιωμένη αγορά
                        </span>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {related.length > 0 && (
          <div className="mt-8 border-t pt-8">
            <ProductRail
              title="Παρόμοια προϊόντα και επιλογές της ίδιας μάρκας"
              products={related}
            />
          </div>
        )}
      </div>

      {zoomOpen && currentImage && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Προβολή φωτογραφίας προϊόντος"
          onClick={() => setZoomOpen(false)}
        >
          <button
            type="button"
            aria-label="Κλείσιμο"
            className="absolute right-5 top-5 rounded-full bg-white/10 p-3 text-white hover:bg-white/20"
            onClick={() => setZoomOpen(false)}
          >
            <X className="size-6" />
          </button>
          {gallery.length > 1 && (
            <button
              type="button"
              aria-label="Προηγούμενη φωτογραφία"
              className="absolute left-3 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 md:left-8"
              onClick={(event) => {
                event.stopPropagation();
                moveImage(-1);
              }}
            >
              <ChevronLeft className="size-7" />
            </button>
          )}
          <img
            src={currentImage}
            alt={`${p.brand} ${p.name}`}
            className="max-h-[90vh] max-w-[90vw] object-contain"
            onClick={(event) => event.stopPropagation()}
          />
          {gallery.length > 1 && (
            <button
              type="button"
              aria-label="Επόμενη φωτογραφία"
              className="absolute right-3 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 md:right-8"
              onClick={(event) => {
                event.stopPropagation();
                moveImage(1);
              }}
            >
              <ChevronRight className="size-7" />
            </button>
          )}
        </div>
      )}
    </>
  );
}
