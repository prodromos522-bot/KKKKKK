/* @datacloud.settings
{
  "version": 1,
  "service": "BIG_QUERY",
  "connectionInfo": {
    "billingProjectId": "servera-515519",
    "location": "EU"
  },
  "dialect": "GOOGLE_SQL"
}
*/

-- Run this once in your Supabase project's SQL editor
-- (https://supabase.com/dashboard/project/_/sql/new) to create the tables
-- SERVERA's data live in.
--
-- This project does not use Supabase's anon key or any client-side access:
-- every read/write happens through the app's own server (see
-- src/lib/orders.functions.ts), authenticated with the service-role key.
-- Row Level Security is enabled with no policies, so even if the anon/public
-- key ever leaked, it could not read or write these tables.
--
-- ΝΕΑ ΟΝΤΟΤΗΤΕΣ (2026-11): users, addresses, inventory, order_items,
-- payments — βλ. src/lib/{payment,inventory}.service.ts, order-status.ts.

-- Trigger για αυτόματη δημιουργία προφίλ χρήστη στον public.users πίνακα
-- όταν δημιουργείται νέος χρήστης στο auth.users (απαιτούμενο για addresses)
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.users (id, email, full_name, phone, newsletter, locale, role)
  values (new.id, new.email, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'phone', false, 'el', 'customer');
  return new;
end;
$$ language plpgsql security definer;

-- idempotent: επιτρέπει να τρέξει το script ξανά χωρίς error αν το trigger
-- υπάρχει ήδη (π.χ. re-run μετά από αλλαγή στο handle_new_user()).
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- =========================================================
-- ORDERS (υπάρχων πίνακας + status)
-- =========================================================
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  created_at timestamptz not null default now(),
  name text not null,
  email text not null,
  phone text not null,
  address text not null,
  payment text not null,
  total numeric(10, 2) not null,
  items jsonb not null,
  paypal_capture_id text,
  -- Order lifecycle: pending | paid | processing | shipped | delivered | cancelled | refunded
  status text not null default 'pending',
  -- Shipping method (standard | express)
  shipping_method text,
  -- Tracking (shipping module — γεμίζει από το admin)
  tracking_number text,
  carrier text
);

-- Συνδέει την παραγγελία με τον συνδεδεμένο χρήστη (null για guest checkout).
-- `add column if not exists` ώστε να τρέχει με ασφάλεια και σε ήδη υπάρχουσα
-- βάση, όχι μόνο σε νέα εγκατάσταση.
alter table public.orders add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists orders_user_id_idx on public.orders(user_id);

alter table public.orders enable row level security;

-- =========================================================
-- USERS (δημιουργείται από Supabase Auth, επεκτείνεται εδώ)
-- =========================================================
create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text,
  phone text,
  created_at timestamptz not null default now(),
  -- user preferences (παραδείγματα)
  newsletter boolean not null default false,
  locale text not null default 'el',
  -- roles: customer | staff | admin
  role text not null default 'customer'
);

alter table public.users enable row level security;

-- =========================================================
-- ADDRESSES (address book)
-- =========================================================
create table if not exists public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  label text,
  street text not null,
  city text not null,
  zip text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.addresses enable row level security;

-- =========================================================
-- INVENTORY (απόθεμα ανά προϊόν / SKU)
-- =========================================================
create table if not exists public.inventory (
  -- product id (key στο src/lib/products.ts) — για variants θα γίνει FK σε variants
  product_id text primary key,
  sku text unique,
  stock int not null default 0,
  reserved int not null default 0,  -- stock reservation (καλάθια σε ενεργό checkout)
  low_stock_threshold int not null default 3,
  updated_at timestamptz not null default now()
);

-- Τελευταία φορά που άλλαξε το `reserved` — επιτρέπει στο
-- src/lib/inventory.store.ts να θεωρήσει "ληγμένο" ένα κράτημα που ξεπέρασε
-- το TTL (π.χ. πελάτης που έφυγε από το checkout χωρίς να ολοκληρώσει),
-- χωρίς να χρειάζεται ξεχωριστό background cron job.
alter table public.inventory add column if not exists reserved_at timestamptz not null default now();

alter table public.inventory enable row level security;

-- =========================================================
-- PRODUCT VARIANTS (π.χ. μέγεθος/χρώμα)
-- =========================================================
create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id text not null,
  name text not null,             -- π.χ. "50 ml"
  sku text unique not null,
  price numeric(10,2),
  stock int not null default 0,
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.product_variants enable row level security;

-- Ατομική (race-safe) μείωση αποθέματος παραλλαγής — ίδια λογική με το
-- increment_coupon_usage παραπάνω: ένα conditional UPDATE αντί για
-- read-then-write, ώστε δύο ταυτόχρονες παραγγελίες να μην μπορούν ποτέ να
-- πάνε το stock κάτω από το μηδέν.
create or replace function public.decrement_variant_stock(p_variant_id uuid, p_qty int)
returns boolean as $$
declare did_update boolean := false;
begin
  update public.product_variants set stock = stock - p_qty
  where id = p_variant_id and stock >= p_qty
  returning true into did_update;
  return coalesce(did_update, false);
end;
$$ language plpgsql security definer;

-- =========================================================
-- PAYMENTS (one row per payment attempt)
-- =========================================================
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_number text not null references public.orders(number) on delete cascade,
  provider text not null,          -- 'paypal' | (μέλλον) 'stripe' | …
  provider_intent_id text,
  provider_capture_id text,
  amount numeric(10,2) not null,
  currency text not null default 'EUR',
  status text not null,            -- created | captured | failed | refunded
  created_at timestamptz not null default now()
);

alter table public.payments enable row level security;

-- =========================================================
-- ORDER ITEMS (normalized line items — the JSONB `items` stays for compat)
-- =========================================================
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_number text not null references public.orders(number) on delete cascade,
  product_id text not null,
  brand text not null,
  name text not null,
  qty int not null,
  unit_price numeric(10,2) not null,
  created_at timestamptz not null default now()
);

alter table public.order_items enable row level security;

-- =========================================================
-- NOTIFICATIONS / EMAIL LOG (κεντρικό σύστημα ειδοποιήσεων)
-- =========================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null,             -- order-confirmation | payment-confirmation | shipping-update | password-reset | low-stock | contact-message | admin
  recipient text not null,        -- email ή 'admin'
  payload jsonb not null default '{}',
  sent boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.notifications enable row level security;

-- =========================================================
-- NEWSLETTER SUBSCRIBERS (ανώνυμη εγγραφή από το footer)
-- =========================================================
-- Ξεχωριστός πίνακας από το `users.newsletter` boolean: εκείνο είναι η
-- προτίμηση ενός ήδη συνδεδεμένου πελάτη, ενώ αυτό δέχεται email από
-- έναν ανώνυμο επισκέπτη που δεν έχει (ή δεν θέλει) λογαριασμό.
create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  created_at timestamptz not null default now()
);

alter table public.newsletter_subscribers enable row level security;

-- =========================================================
-- ERROR LOGS (durable server-side error logging)
-- =========================================================
-- Γράφεται από το src/lib/error-log.store.ts, best-effort/fail-open — αν η
-- Supabase δεν είναι ρυθμισμένη, το logging συνεχίζει μόνο με console.error.
-- Μόνο το service-role key γράφει/διαβάζει εδώ (RLS enabled, καμία policy).
create table if not exists public.error_logs (
  id uuid primary key default gen_random_uuid(),
  domain text not null,
  code text not null,
  message text not null,
  context jsonb,
  created_at timestamptz not null default now()
);

create index if not exists error_logs_created_at_idx on public.error_logs (created_at desc);

alter table public.error_logs enable row level security;

-- =========================================================
-- COUPONS (εκπτωτικοί κωδικοί)
-- =========================================================
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  -- 'percent' (π.χ. value=10 -> -10%) ή 'fixed' (value σε ευρώ)
  type text not null check (type in ('percent', 'fixed')),
  value numeric(10, 2) not null check (value > 0),
  -- Ελάχιστο υποσύνολο καλαθιού για να ισχύσει ο κωδικός (0 = χωρίς όριο)
  min_spend numeric(10, 2) not null default 0,
  -- null = χωρίς λήξη / χωρίς όριο χρήσεων
  expires_at timestamptz,
  max_uses int,
  used_count int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.coupons enable row level security;

-- Σύνδεση κωδικού/έκπτωσης με την παραγγελία (για ιστορικό/admin view).
alter table public.orders add column if not exists coupon_code text;
alter table public.orders add column if not exists discount numeric(10, 2) not null default 0;

-- Ατομική (atomic) προσαύξηση χρήσης κωδικού — αποφεύγει race condition
-- ανάμεσα σε δύο ταυτόχρονες παραγγελίες που χρησιμοποιούν τον ίδιο κωδικό
-- κοντά στο max_uses (ένα read-then-write από τον application server θα
-- μπορούσε να αφήσει να περάσουν και οι δύο). Η WHERE συνθήκη επανελέγχει
-- ενεργό/μη ληγμένο/εντός ορίου ΜΕΣΑ στο ίδιο atomic UPDATE.
create or replace function public.increment_coupon_usage(p_code text)
returns boolean as $$
declare
  did_update boolean := false;
begin
  update public.coupons
  set used_count = used_count + 1
  where upper(code) = upper(p_code)
    and active
    and (expires_at is null or expires_at > now())
    and (max_uses is null or used_count < max_uses)
  returning true into did_update;
  return coalesce(did_update, false);
end;
$$ language plpgsql security definer;
