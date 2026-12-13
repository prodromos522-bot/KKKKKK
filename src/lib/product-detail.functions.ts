import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getProduct, type Product } from "./products";
import { getSupabaseAdmin } from "./supabase.server";

export interface ProductDetail extends Product {
  images: string[];
  specifications: Record<string, unknown>;
  ingredients: string | null;
  usageInstructions: string | null;
  manufacturerInfo: string | null;
  stock: number | null;
  variants: { id: string; name: string; sku: string; price: number | null; stock: number }[];
  reviewItems: {
    id: string;
    reviewerName: string;
    rating: number;
    title: string | null;
    body: string;
    verifiedPurchase: boolean;
    createdAt: string;
  }[];
  relatedProducts: Product[];
  dataSource: "supabase" | "legacy";
  canAddToCart: boolean;
}

/**
 * Loads the product detail from Supabase. Legacy catalogue fallback is kept
 * temporarily so existing product URLs and checkout are not broken while the
 * catalogue is being migrated. Once products are imported, Supabase is the
 * single source used by this page.
 */
export const getProductDetail = createServerFn({ method: "GET" })
  .inputValidator((input) => z.object({ id: z.string().min(1).max(100) }).parse(input))
  .handler(async ({ data }): Promise<ProductDetail | null> => {
    const legacy = getProduct(data.id);
    let supabase;
    try {
      supabase = getSupabaseAdmin();
    } catch {
      return legacy ? legacyDetail(legacy) : null;
    }

    const { data: row, error } = await supabase
      .from("products")
      .select("*")
      .eq("id", data.id)
      .eq("active", true)
      .maybeSingle();

    if (error || !row) {
      // Do not fabricate product content when the database has no record.
      // Keep current catalogue compatibility until the migration/import is done.
      return legacy ? legacyDetail(legacy) : null;
    }

    const [imageResult, variantResult, reviewResult, stockResult, relatedResult] =
      await Promise.all([
        supabase
          .from("product_images")
          .select("image_url, storage_path, alt_text, is_primary, sort_order")
          .eq("product_id", data.id)
          .order("sort_order", { ascending: true }),
        supabase
          .from("product_variants")
          .select("id, name, sku, price, stock")
          .eq("product_id", data.id)
          .eq("active", true)
          .order("sort_order", { ascending: true }),
        supabase
          .from("product_reviews")
          .select("id, reviewer_name, rating, title, body, verified_purchase, created_at")
          .eq("product_id", data.id)
          .eq("status", "approved")
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("inventory")
          .select("stock, reserved")
          .eq("product_id", data.id)
          .maybeSingle(),
        supabase
          .from("products")
          .select(
            "id, brand, name, description, size_label, price, original_price, category_slugs, product_images(image_url, storage_path, sort_order)",
          )
          .eq("active", true)
          .neq("id", data.id)
          .limit(40),
      ]);

    const images = (imageResult.data ?? [])
      .map(
        (image) =>
          image.image_url ||
          (image.storage_path
            ? supabase.storage.from("product-images").getPublicUrl(image.storage_path).data
                .publicUrl
            : null),
      )
      .filter((url): url is string => Boolean(url));

    const reviews = reviewResult.data ?? [];
    const average = reviews.length
      ? reviews.reduce((sum, review) => sum + Number(review.rating), 0) / reviews.length
      : 0;
    const categories = Array.isArray(row.category_slugs) ? row.category_slugs : [];
    const product: Product = {
      id: row.id,
      brand: row.brand,
      name: row.name,
      desc: row.description ?? "",
      size: row.size_label ?? "",
      price: Number(row.price),
      oldPrice: row.original_price == null ? undefined : Number(row.original_price),
      rating: average,
      reviews: reviews.length,
      image: images[0] ?? "",
      categories,
    };

    const related = (relatedResult.data ?? [])
      .filter(
        (item) =>
          item.brand === row.brand ||
          (Array.isArray(item.category_slugs) &&
            item.category_slugs.some((slug: string) => categories.includes(slug))),
      )
      .slice(0, 10)
      .map((item) => ({
        id: item.id,
        brand: item.brand,
        name: item.name,
        desc: item.description ?? "",
        size: item.size_label ?? "",
        price: Number(item.price),
        oldPrice: item.original_price == null ? undefined : Number(item.original_price),
        rating: 0,
        reviews: 0,
        image:
          (item.product_images ?? []).sort((a: any, b: any) => a.sort_order - b.sort_order)[0]
            ?.image_url ||
          (() => {
            const path = (item.product_images ?? []).sort(
              (a: any, b: any) => a.sort_order - b.sort_order,
            )[0]?.storage_path;
            return path
              ? supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl
              : "";
          })(),
        categories: item.category_slugs ?? [],
      }));

    return {
      ...product,
      images: images.length ? images : product.image ? [product.image] : [],
      specifications:
        row.specifications && typeof row.specifications === "object" ? row.specifications : {},
      ingredients: row.ingredients ?? null,
      usageInstructions: row.usage_instructions ?? null,
      manufacturerInfo: row.manufacturer_info ?? null,
      stock: stockResult.data
        ? Math.max(0, Number(stockResult.data.stock) - Number(stockResult.data.reserved))
        : null,
      variants: (variantResult.data ?? []).map((variant) => ({
        id: variant.id,
        name: variant.name,
        sku: variant.sku,
        price: variant.price == null ? null : Number(variant.price),
        stock: Number(variant.stock),
      })),
      reviewItems: reviews.map((review) => ({
        id: review.id,
        reviewerName: review.reviewer_name,
        rating: Number(review.rating),
        title: review.title,
        body: review.body,
        verifiedPurchase: review.verified_purchase,
        createdAt: review.created_at,
      })),
      relatedProducts: related,
      dataSource: "supabase",
      // Cart/checkout still resolves prices from the legacy catalogue. Never allow a
      // displayed DB price to differ from the amount the server would charge.
      canAddToCart: Boolean(legacy && legacy.price === Number(row.price)),
    };
  });

function legacyDetail(product: Product): ProductDetail {
  return {
    ...product,
    images: product.image ? [product.image] : [],
    specifications: {},
    ingredients: null,
    usageInstructions: null,
    manufacturerInfo: null,
    stock: null,
    variants: [],
    reviewItems: [],
    relatedProducts: [],
    dataSource: "legacy",
    canAddToCart: true,
  };
}
