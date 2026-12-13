# SERVERA roadmap

## Αρχιτεκτονική: 10 modules

1. **Storefront & user experience** — homepage, product pages, categories, wishlist (υπάρχει)
2. **Product catalog & brand management** — static catalogue `src/lib/products.ts` (υπάρχει· admin CRUD → admin module)
3. **Beauty intelligence & AI advisor** — μελλοντικό (προτάσεις προϊόντων/quiz)
4. **Search & discovery** — `src/lib/catalog.ts`: filters, sorting, autocomplete, faceted search (ΝΕΟ ✅)
5. **Cart & checkout** — `src/lib/cart.tsx` + `src/routes/checkout.tsx` (υπάρχει)
6. **Payment & order management** — `src/lib/payment.service.ts` (provider-agnostic, PayPal provider), `src/lib/orders.functions.ts`, order lifecycle `src/lib/order-status.ts` (ΝΕΟ ✅)
7. **Inventory & shipping** — `src/lib/inventory.service.ts` (stock checks, decrement, low-stock alerts), tracking πεδία στο schema (ΝΕΟ ✅· shipping provider integration → επόμενο)
8. **Customer management & loyalty** — auth `src/lib/auth.service.ts`, account page με login/register/logout/forgot/profile (ΝΕΟ ✅· loyalty → επόμενο)
9. **Admin dashboard & CMS** — `/admin`: orders + status transitions (ΝΕΟ status editing ✅· product/category/coupon management → επόμενο)
10. **Infrastructure, security, analytics** — error handling `src/lib/errors.ts` (ShopError, κεντρικοί κωδικοί), RLS-enabled Supabase (υπάρχει· analytics → επόμενο)

## Νέα αρχιτεκτονική βάσης (supabase/schema.sql — τρέξ' το ξανά στο SQL editor)

`orders` (+status, tracking_number, carrier), **`users`**, **`addresses`**, **`inventory`**, **`product_variants`**, **`payments`**, **`order_items`**, **`notifications``.

## Πρόσφατα ολοκληρωμένα

- [x] Κεντρικό error handling: `ShopError` με domain/code/status + `userFacingMessage` για UI
- [x] Payment service: provider-agnostic interface (`PaymentProvider`) με PayPal provider — νέα providers (Stripe, Viva) γράφονται ως νέα υλοποίηση
- [x] Inventory service: stock check στο checkout, automatic decrement μετά την παραγγελία, low-stock alerts
- [x] Order lifecycle: pending → paid → processing → shipped → delivered (+ cancelled/refunded), valid transitions
- [x] Search: tokenized relevance, brand/price/rating filters, sorting, autocomplete, facets
- [x] Auth: register (με email verification), login, logout, password reset request, profile update
- [x] Account page: tabs Παραγγελίες/Προφίλ, status badges
- [x] Admin: αλλαγή κατάστασης παραγγελίας με dropdown (status transitions)
- [x] Email dispatch (notification module): real emails μέσω Resend REST API (`src/lib/notification.service.ts`), με fallback σε `console.log` αν λείπει `RESEND_API_KEY`

## Επόμενα βήματα

- [ ] Shipping provider integration (ACS/ΕΛΤΑ/Box Now) + real tracking numbers
- [ ] Admin: product/category/coupon/discount CRUD, sales analytics, refund management
- [ ] Loyalty points
- [ ] AI advisor (module 3)

## Εκκρεμεί από τον χρήστη

- [ ] PayPal live keys: `PAYPAL_ENV` already "live" — βεβαιώσου ότι τα keys είναι LIVE (όχι sandbox) πριν ξεκινήσεις πραγματικές πωλήσεις
- [ ] Τρέξε το νέο `supabase/schema.sql` στο SQL editor (προσθέτει users/addresses/inventory/payments/order_items/notifications + status στα orders)
- [ ] Για login/register: φτιάξε Supabase anon key και όρισε `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (Vite, client-side)
- [ ] Catalogue still has ~75 products — expanding toward 400+ brands/products is a separate, still-open task
