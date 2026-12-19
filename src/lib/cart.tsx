import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { getProduct, type Product } from "./products";
import { computeTotals } from "./pricing";
import type { ShippingMethod } from "./shipping";

const STORAGE_KEY = "servera-cart-v1";

interface CartItem {
  id: string;
  qty: number;
  /** Προαιρετική παραλλαγή (π.χ. "50 ml") — null/absent = βασικό προϊόν. */
  variantId?: string;
  variantName?: string;
  variantSku?: string;
  /** Τιμή παραλλαγής από τη βάση· null σημαίνει "ίδια τιμή με το βασικό προϊόν". */
  variantPrice?: number | null;
}

export interface CartLine {
  product: Product;
  qty: number;
  variantId?: string;
  variantName?: string;
  variantSku?: string;
  /** Η πραγματική μοναδιαία τιμή που θα χρεωθεί (παραλλαγή ή βασικό προϊόν). */
  unitPrice: number;
}

export interface VariantSelection {
  id: string;
  name: string;
  sku: string;
  price: number | null;
}

interface CartContextValue {
  items: CartLine[];
  count: number;
  add: (id: string, qty?: number, variant?: VariantSelection) => void;
  setQty: (id: string, qty: number, variantId?: string) => void;
  remove: (id: string, variantId?: string) => void;
  clear: () => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  totals: ReturnType<typeof computeTotals>;
  wishlist: string[];
  toggleWish: (id: string) => void;
  shippingMethod: ShippingMethod;
  setShippingMethod: (method: ShippingMethod) => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [raw, setRaw] = useState<CartItem[]>([]);
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  // Κοινόχρηστη επιλογή τρόπου αποστολής — ώστε το cart sidebar να δείχνει τα
  // ίδια totals με το checkout αντί να υπολογίζει πάντα με "standard".
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>("standard");

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      if (Array.isArray(saved.items)) setRaw(saved.items);
      if (Array.isArray(saved.wishlist)) setWishlist(saved.wishlist);
    } catch {
      /* ignore corrupted storage */
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify({ items: raw, wishlist }));
  }, [raw, wishlist, loaded]);

  const add = useCallback((id: string, qty = 1, variant?: VariantSelection) => {
    setRaw((prev) => {
      const found = prev.find((i) => i.id === id && (i.variantId ?? undefined) === variant?.id);
      if (found)
        return prev.map((i) => (i === found ? { ...i, qty: Math.min(99, i.qty + qty) } : i));
      return [
        ...prev,
        variant
          ? {
              id,
              qty,
              variantId: variant.id,
              variantName: variant.name,
              variantSku: variant.sku,
              variantPrice: variant.price,
            }
          : { id, qty },
      ];
    });
  }, []);
  const setQty = useCallback((id: string, qty: number, variantId?: string) => {
    setRaw((prev) =>
      qty <= 0
        ? prev.filter((i) => !(i.id === id && (i.variantId ?? undefined) === variantId))
        : prev.map((i) =>
            i.id === id && (i.variantId ?? undefined) === variantId
              ? { ...i, qty: Math.min(99, qty) }
              : i,
          ),
    );
  }, []);
  const remove = useCallback(
    (id: string, variantId?: string) =>
      setRaw((prev) =>
        prev.filter((i) => !(i.id === id && (i.variantId ?? undefined) === variantId)),
      ),
    [],
  );
  const clear = useCallback(() => setRaw([]), []);
  const toggleWish = useCallback(
    (id: string) =>
      setWishlist((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])),
    [],
  );

  const value = useMemo<CartContextValue>(() => {
    const items = raw
      .map((i) => {
        const product = getProduct(i.id);
        if (!product) return null;
        const unitPrice = i.variantId ? (i.variantPrice ?? product.price) : product.price;
        const line: CartLine = {
          product,
          qty: i.qty,
          unitPrice,
          ...(i.variantId ? { variantId: i.variantId } : {}),
          ...(i.variantName ? { variantName: i.variantName } : {}),
          ...(i.variantSku ? { variantSku: i.variantSku } : {}),
        };
        return line;
      })
      .filter((i): i is CartLine => !!i);
    const totals = computeTotals(
      items.map((i) => ({ price: i.unitPrice, qty: i.qty })),
      "card",
      shippingMethod,
    );
    return {
      items,
      count: items.reduce((s, i) => s + i.qty, 0),
      add,
      setQty,
      remove,
      clear,
      open,
      setOpen,
      totals,
      wishlist,
      toggleWish,
      shippingMethod,
      setShippingMethod,
    };
  }, [raw, open, wishlist, shippingMethod, add, setQty, remove, clear, toggleWish]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
