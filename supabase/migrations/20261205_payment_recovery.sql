-- Durable payment attempts for SERVERA checkout recovery.
-- Safe to run more than once in Supabase SQL Editor.

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_number text not null references public.orders(number) on delete cascade,
  provider text not null,
  provider_intent_id text,
  provider_capture_id text,
  amount numeric(10,2) not null,
  currency text not null default 'EUR',
  status text not null,
  created_at timestamptz not null default now()
);

create index if not exists payments_order_number_idx
  on public.payments(order_number);

create index if not exists payments_provider_intent_id_idx
  on public.payments(provider_intent_id);

alter table public.payments enable row level security;
