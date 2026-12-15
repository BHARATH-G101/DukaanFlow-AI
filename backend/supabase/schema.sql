-- DukaanFlow schema for Supabase (Postgres).
-- Run in Supabase Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Safe to run again: it creates what is missing and adds new columns to existing tables.
-- The server connects with the service_role key, so RLS is enabled with no public policies:
-- the browser can never read these tables directly, only through the DukaanFlow API.

create table if not exists public.users (
  id text primary key,
  email text unique,
  phone text unique,
  name text not null,
  password_hash text,
  recovery_hash text,
  token_version int not null default 1,
  must_change_password boolean not null default false,
  picture text,
  role text not null default 'merchant' check (role in ('merchant', 'admin')),
  status text not null default 'active' check (status in ('active', 'blocked')),
  store_id text,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

-- Accounts sign in with an email or a phone number, plus a password (stored as a salted hash).
alter table public.users alter column email drop not null;
alter table public.users add column if not exists phone text;
alter table public.users add column if not exists password_hash text;
alter table public.users add column if not exists recovery_hash text;
alter table public.users add column if not exists token_version int not null default 1;
alter table public.users add column if not exists must_change_password boolean not null default false;
-- Each account may also have a separate demo shop; use_demo says which one is open.
alter table public.users add column if not exists demo_store_id text;
alter table public.users add column if not exists use_demo boolean not null default false;
create unique index if not exists users_phone_idx on public.users(phone);

create table if not exists public.stores (
  id text primary key,
  owner_id text references public.users(id) on delete set null,
  name text not null,
  owner_name text,
  phone text,
  upi_id text,
  address text,
  city text,
  category text,
  language text not null default 'en',
  lat double precision,
  lng double precision,
  cash_available numeric(14,2) not null default 0,
  upcoming_expenses numeric(14,2) not null default 0,
  operating_buffer numeric(14,2) not null default 0,
  network_opt_in boolean not null default true,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.stores add column if not exists network_opt_in boolean not null default true;
alter table public.stores add column if not exists is_demo boolean not null default false;
alter table public.stores add column if not exists upi_id text;
alter table public.stores add column if not exists is_trial boolean not null default false;

alter table public.users drop constraint if exists users_store_fk;
alter table public.users add constraint users_store_fk foreign key (store_id) references public.stores(id) on delete set null;

create table if not exists public.suppliers (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  name text not null,
  contact text,
  phone text,
  amount_due numeric(14,2) not null default 0 check (amount_due >= 0),
  due_date date,
  avg_delivery_days int not null default 1,
  rating numeric(2,1) not null default 4,
  min_order numeric(14,2) not null default 0,
  notes text,
  lat double precision,
  lng double precision,
  created_at timestamptz not null default now()
);
alter table public.suppliers add column if not exists due_date date;

create table if not exists public.products (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  supplier_id text references public.suppliers(id) on delete set null,
  name text not null,
  brand text,
  unit text,
  category text not null default 'General',
  barcode text,
  description text,
  image_url text,
  stock int not null default 0 check (stock >= 0),
  daily_sales numeric(10,2) not null default 0 check (daily_sales >= 0),
  unit_cost numeric(12,2) not null default 0,
  selling_price numeric(12,2) not null default 0,
  mrp numeric(12,2),
  target_days int not null default 7,
  created_at timestamptz not null default now()
);
alter table public.products add column if not exists brand text;
alter table public.products add column if not exists unit text;
alter table public.products add column if not exists barcode text;
alter table public.products add column if not exists description text;
alter table public.products add column if not exists image_url text;
alter table public.products add column if not exists mrp numeric(12,2);

create table if not exists public.batches (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  quantity int not null default 0 check (quantity >= 0),
  expiry_date date,
  received_at date,
  created_at timestamptz not null default now()
);

create table if not exists public.supplier_prices (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  supplier_id text not null references public.suppliers(id) on delete cascade,
  unit_price numeric(12,2) not null,
  created_at timestamptz not null default now(),
  unique (product_id, supplier_id)
);

create table if not exists public.customers (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  name text not null,
  phone text,
  language text not null default 'en',
  balance numeric(14,2) not null default 0 check (balance >= 0),
  credit_since date,
  usual_pay_days int not null default 7,
  total_purchases numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);
alter table public.customers add column if not exists credit_since date;

create table if not exists public.sales (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  date date not null,
  items jsonb not null default '[]',
  discount numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  cost_total numeric(14,2) not null default 0,
  upi_amount numeric(14,2) not null default 0,
  cash_amount numeric(14,2) not null default 0,
  credit_amount numeric(14,2) not null default 0,
  customer_id text references public.customers(id) on delete set null,
  summary boolean not null default false,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  product_id text references public.products(id) on delete set null,
  supplier_id text references public.suppliers(id) on delete set null,
  po_id text,
  quantity int not null check (quantity > 0),
  received_quantity int,
  unit_cost numeric(12,2) not null,
  total numeric(14,2) not null,
  status text not null default 'draft' check (status in ('draft', 'placed', 'received', 'cancelled')),
  created_at timestamptz not null default now(),
  placed_at timestamptz,
  received_at timestamptz
);
alter table public.orders add column if not exists po_id text;
alter table public.orders add column if not exists received_quantity int;

create table if not exists public.reminders (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  customer_id text references public.customers(id) on delete cascade,
  customer_name text not null,
  phone text,
  amount numeric(14,2) not null,
  language text not null default 'en',
  message text not null,
  status text not null default 'draft' check (status in ('draft', 'shared')),
  source text,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  date date not null,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  type text not null check (type in ('income', 'expense')),
  channel text not null check (channel in ('upi', 'cash', 'bank')),
  category text not null default 'other',
  created_at timestamptz not null default now()
);
alter table public.transactions add column if not exists category text not null default 'other';

create table if not exists public.import_history (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  type text not null,
  count int not null,
  income numeric(14,2) not null default 0,
  expenses numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.shop_requests (
  id text primary key,
  from_store_id text not null references public.stores(id) on delete cascade,
  to_store_id text not null references public.stores(id) on delete cascade,
  from_product_id text references public.products(id) on delete set null,
  to_product_id text references public.products(id) on delete set null,
  product_name text not null,
  unit text,
  quantity int not null check (quantity > 0),
  offer_price numeric(12,2),
  note text,
  reply text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  completed_at timestamptz
);

-- One row per thing an owner removed, so it can be brought back.
create table if not exists public.archives (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  kind text not null,
  label text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  restored_at timestamptz
);
create index if not exists archives_store_idx on public.archives(store_id);
alter table public.archives enable row level security;

-- Every store-scoped query filters on store_id.
create index if not exists suppliers_store_idx on public.suppliers(store_id);
create index if not exists products_store_idx on public.products(store_id);
create index if not exists products_supplier_idx on public.products(supplier_id);
create index if not exists products_barcode_idx on public.products(barcode);
create index if not exists batches_store_idx on public.batches(store_id, product_id);
create index if not exists batches_product_idx on public.batches(product_id);
create index if not exists supplier_prices_store_idx on public.supplier_prices(store_id);
create index if not exists supplier_prices_supplier_idx on public.supplier_prices(supplier_id);
create index if not exists customers_store_idx on public.customers(store_id);
create index if not exists sales_store_date_idx on public.sales(store_id, date);
create index if not exists sales_customer_idx on public.sales(customer_id);
create index if not exists orders_store_idx on public.orders(store_id);
create index if not exists orders_product_idx on public.orders(product_id);
create index if not exists orders_supplier_idx on public.orders(supplier_id);
create index if not exists orders_po_idx on public.orders(po_id);
create index if not exists reminders_store_idx on public.reminders(store_id);
create index if not exists reminders_customer_idx on public.reminders(customer_id);
create index if not exists transactions_store_idx on public.transactions(store_id, date desc);
create index if not exists import_history_store_idx on public.import_history(store_id);
create index if not exists shop_requests_from_idx on public.shop_requests(from_store_id);
create index if not exists shop_requests_to_idx on public.shop_requests(to_store_id);
create index if not exists shop_requests_from_product_idx on public.shop_requests(from_product_id);
create index if not exists shop_requests_to_product_idx on public.shop_requests(to_product_id);
create index if not exists stores_owner_idx on public.stores(owner_id);
create index if not exists stores_demo_idx on public.stores(is_demo);
create index if not exists users_store_idx on public.users(store_id);

-- Lock every table: only the server (service_role) gets through.
alter table public.users enable row level security;
alter table public.stores enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.batches enable row level security;
alter table public.supplier_prices enable row level security;
alter table public.customers enable row level security;
alter table public.sales enable row level security;
alter table public.orders enable row level security;
alter table public.reminders enable row level security;
alter table public.transactions enable row level security;
alter table public.import_history enable row level security;
alter table public.shop_requests enable row level security;

-- Nothing is ever erased. The app marks rows as removed (deleted_at) instead of deleting them,
-- and Postgres itself refuses DELETE and TRUNCATE on these tables, even from the dashboard.
create or replace function public.dukaanflow_keep_data() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'DukaanFlow keeps all data: % on % is blocked.', tg_op, tg_table_name;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['users', 'stores', 'suppliers', 'products', 'batches', 'supplier_prices', 'customers', 'sales',
    'orders', 'reminders', 'transactions', 'import_history', 'shop_requests', 'archives']
  loop
    execute format('alter table public.%I add column if not exists deleted_at timestamptz', t);
    execute format('alter table public.%I add column if not exists archive_id text', t);
    execute format('create index if not exists %I on public.%I(archive_id) where archive_id is not null', t || '_archive_idx', t);
    execute format('drop trigger if exists keep_rows on public.%I', t);
    execute format('create trigger keep_rows before delete on public.%I for each row execute function public.dukaanflow_keep_data()', t);
    execute format('drop trigger if exists keep_table on public.%I', t);
    execute format('create trigger keep_table before truncate on public.%I for each statement execute function public.dukaanflow_keep_data()', t);
  end loop;
end;
$$;

-- Make the new columns visible to the API at once.
notify pgrst, 'reload schema';
