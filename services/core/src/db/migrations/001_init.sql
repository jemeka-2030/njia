-- Njia platform core — initial schema.
-- Money is integer minor units. JSON columns hold versioned, immutable snapshots.

create table users (
  id text primary key,
  phone text not null unique,
  role text not null check (role in ('passenger', 'driver', 'support', 'finance', 'safety', 'admin')),
  status text not null default 'active' check (status in ('active', 'suspended', 'deactivated')),
  language text not null default 'sw' check (language in ('sw', 'en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table otp_codes (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  code_hash text not null,
  purpose text not null default 'login',
  attempts int not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index otp_codes_user_idx on otp_codes (user_id, created_at desc);

create table refresh_tokens (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  family text not null,
  token_hash text not null unique,
  device_id text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  replaced_by text,
  created_at timestamptz not null default now()
);
create index refresh_tokens_user_idx on refresh_tokens (user_id);

create table drivers (
  user_id text primary key references users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'verified', 'suspended', 'deactivated', 'rejected')),
  online boolean not null default false,
  active_trip_id text,
  vehicle_classes text[] not null default '{tatu}',
  plate text,
  vehicle_model text,
  lat double precision,
  lng double precision,
  location_at timestamptz,
  rest_locked_until timestamptz,
  last_trip_completed_at timestamptz,
  platform_fee_bps int not null default 1000,
  fixed_fee_minor int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index drivers_geo_idx on drivers (lat, lng) where online and lat is not null;

create table driver_documents (
  id text primary key,
  driver_id text not null references drivers (user_id) on delete cascade,
  type text not null,
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected', 'missing')),
  expires_at timestamptz,
  storage_key text,
  verified_by text references users (id),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (driver_id, type)
);

create table availability_sessions (
  id bigserial primary key,
  driver_id text not null references drivers (user_id) on delete cascade,
  online_at timestamptz not null,
  offline_at timestamptz
);
create index availability_sessions_driver_idx on availability_sessions (driver_id, online_at);

create table fare_rules (
  id text not null,
  version int not null,
  effective_from timestamptz not null,
  effective_to timestamptz,
  rule jsonb not null,
  created_at timestamptz not null default now(),
  primary key (id, version)
);

create table quotes (
  id text primary key,
  passenger_id text not null references users (id),
  rule_id text not null,
  rule_version int not null,
  currency text not null,
  trip_class text not null,
  origin jsonb not null,
  destination jsonb not null,
  stops jsonb not null,
  estimate jsonb not null,
  breakdown jsonb not null,
  total_minor int not null,
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  fingerprint text not null
);

create table trips (
  id text primary key,
  passenger_id text not null references users (id),
  driver_id text references drivers (user_id),
  offered_driver_id text references drivers (user_id),
  offer_id text,
  status text not null,
  trip_class text not null,
  pickup jsonb not null,
  destination jsonb not null,
  stops jsonb not null,
  quote_id text not null references quotes (id),
  quoted_minor int not null,
  payment_method text not null check (payment_method in ('cash', 'mpesa')),
  payment_state text not null default 'unpaid' check (payment_state in ('unpaid', 'pending', 'paid', 'failed', 'refunded')),
  pin_hash text,
  pin_attempts int not null default 0,
  cancel_reason text,
  reassignments int not null default 0,
  final_breakdown jsonb,
  settlement jsonb,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  started_at timestamptz,
  completed_at timestamptz
);
create index trips_status_idx on trips (status);
create index trips_driver_idx on trips (driver_id) where driver_id is not null;
create index trips_passenger_idx on trips (passenger_id, created_at desc);
-- One active trip per driver at a time. A partial unique index makes double assignment impossible.
create unique index trips_one_active_per_driver on trips (driver_id) where driver_id is not null and status in ('DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'IN_PROGRESS');

create table trip_events (
  trip_id text not null references trips (id) on delete cascade,
  seq int not null,
  type text not null,
  status text not null,
  actor jsonb not null,
  at timestamptz not null,
  data jsonb not null,
  primary key (trip_id, seq)
);

create table dispatch_rounds (
  trip_id text primary key references trips (id) on delete cascade,
  tag text not null default '0',
  candidates jsonb not null,
  ttl_ms int not null,
  status text not null check (status in ('open', 'matched', 'exhausted')),
  attempts jsonb not null default '[]',
  updated_at timestamptz not null default now()
);

create table offers (
  id text primary key,
  trip_id text not null references trips (id) on delete cascade,
  driver_id text not null references drivers (user_id),
  round_index int not null,
  outcome text check (outcome is null or outcome in ('ACCEPTED', 'DECLINED', 'EXPIRED', 'LOST')),
  offered_at timestamptz not null,
  expires_at timestamptz not null,
  settled_at timestamptz,
  meta jsonb not null default '{}'
  -- ids are unique across rounds; (trip_id, round_index) repeats after a reassignment or retry.
);
create index offers_driver_idx on offers (driver_id, outcome) where outcome is null;
-- A driver holds at most one open offer at a time.
create unique index offers_one_open_per_driver on offers (driver_id) where outcome is null;

create table journal_entries (
  id text primary key,
  idempotency_key text not null unique,
  sequence bigserial unique,
  occurred_at timestamptz not null,
  description text not null,
  currency text not null,
  source_type text not null,
  source_id text not null,
  reversal_of text references journal_entries (id),
  created_at timestamptz not null default now()
);
create index journal_entries_source_idx on journal_entries (source_type, source_id);
create index journal_entries_reversal_idx on journal_entries (reversal_of) where reversal_of is not null;

create table journal_lines (
  entry_id text not null references journal_entries (id) on delete cascade,
  line_no int not null,
  account text not null,
  debit_minor bigint not null default 0 check (debit_minor >= 0),
  credit_minor bigint not null default 0 check (credit_minor >= 0),
  check ((debit_minor > 0) <> (credit_minor > 0)),
  primary key (entry_id, line_no)
);
create index journal_lines_account_idx on journal_lines (account);

-- The ledger is append-only: no UPDATE, no DELETE, ever.
create function njia_journal_immutable() returns trigger language plpgsql as $$
begin raise exception 'journal entries are append-only'; end $$;

create trigger journal_entries_immutable before update or delete on journal_entries
  for each row execute function njia_journal_immutable();
create trigger journal_lines_immutable before update or delete on journal_lines
  for each row execute function njia_journal_immutable();

-- Every entry must balance, checked at commit time so multi-line inserts pass.
create function njia_journal_entry_balanced() returns trigger language plpgsql as $$
declare d bigint; c bigint;
begin
  select sum(debit_minor), sum(credit_minor) into d, c from journal_lines where entry_id = new.entry_id;
  if d is distinct from c then
    raise exception 'journal entry % is unbalanced (debits %, credits %)', new.entry_id, d, c;
  end if;
  return new;
end $$;

create constraint trigger journal_lines_balanced after insert on journal_lines
  deferrable initially deferred for each row execute function njia_journal_entry_balanced();

create table payment_intents (
  id text primary key,
  trip_id text not null references trips (id) on delete cascade,
  passenger_id text not null references users (id),
  provider text not null,
  method text not null,
  amount_minor int not null,
  currency text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'cancelled')),
  provider_transaction_id text unique,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payment_intents_trip_idx on payment_intents (trip_id);

create table payment_events (
  id bigserial primary key,
  provider text not null,
  provider_transaction_id text,
  status text not null,
  payload jsonb not null,
  processed_at timestamptz not null default now()
);

create table locations (
  driver_id text not null references drivers (user_id) on delete cascade,
  at timestamptz not null,
  lat double precision not null,
  lng double precision not null,
  speed_mps double precision,
  heading_deg double precision,
  trip_id text
);
create index locations_driver_time_idx on locations (driver_id, at desc);

create table outbox (
  id bigserial primary key,
  topic text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  attempts int not null default 0
);
create index outbox_unpublished_idx on outbox (id) where published_at is null;

-- A passenger holds one active trip at a time.
create unique index trips_one_active_per_passenger on trips (passenger_id)
  where status in ('REQUESTED', 'SEARCHING', 'OFFERED', 'NO_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'IN_PROGRESS');

-- Service areas and verified pickup points ("Stages").
create table zones (
  id text primary key,
  name text not null,
  lat float8 not null,
  lng float8 not null,
  radius_m int not null,
  display_order int not null default 0
);

create table stages (
  id text primary key,
  name text not null,
  lat float8 not null,
  lng float8 not null,
  zone_id text references zones (id),
  photo_url text,
  accessible boolean not null default false,
  lit_at_night boolean not null default false,
  verified boolean not null default false,
  created_at timestamptz not null default now()
);
create index stages_geo_idx on stages (lat, lng);
