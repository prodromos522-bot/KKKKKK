-- SERVERA product detail data model
-- Run once in Supabase SQL Editor. Existing inventory and product_variants tables are extended, not replaced.

create table if not exists public.products (
  id text primary key,
  brand text not null,
  name text not null,
  description text not null default '',
  price numeric(10,2) not null check (price >= 0),
  original_price numeric(10,2) check (original_price is null or original_price >= price),
  category_slugs text[] not null default '{}',
  size_label text,
  specifications jsonb not null default '{}',
  ingredients text,
  usage_instructions text,
  manufacturer_info text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_active_idx on public.products(active);
create index if not exists products_brand_idx on public.products(brand);
create index if not exists products_categories_gin_idx on public.products using gin(category_slugs);

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id text not null references public.products(id) on delete cascade,
  storage_path text not null,
  image_url text,
  alt_text text,
  sort_order integer not null default 0,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  unique(product_id, storage_path)
);
create index if not exists product_images_product_order_idx
  on public.product_images(product_id, sort_order);

-- Keep the existing variants table compatible with the new detail page.
create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id text not null references public.products(id) on delete cascade,
  name text not null,
  sku text unique not null,
  price numeric(10,2),
  stock int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.product_variants add column if not exists active boolean not null default true;
alter table public.product_variants add column if not exists sort_order integer not null default 0;

create table if not exists public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id text not null references public.products(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  reviewer_name text not null,
  rating integer not null check (rating between 1 and 5),
  title text,
  body text not null,
  verified_purchase boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
create index if not exists product_reviews_product_status_idx
  on public.product_reviews(product_id, status, created_at desc);

alter table public.products enable row level security;
alter table public.product_images enable row level security;
alter table public.product_reviews enable row level security;
alter table public.product_variants enable row level security;

-- Public product-image bucket. Uploads and mutations are performed server-side
-- with the Supabase service-role key; public clients only read published images.
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do update set public = excluded.public;
