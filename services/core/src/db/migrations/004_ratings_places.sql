-- Phase 6: passenger depth — trip history already lives in `trips`; this adds
-- two-way ratings (passenger rates the driver; the driver's average feeds the
-- dispatch quality score) and the passenger's saved places.

create table driver_ratings (
  id text primary key,
  trip_id text not null unique references trips (id),
  driver_id text not null references drivers (user_id),
  passenger_id text not null references users (id),
  stars int not null check (stars between 1 and 5),
  tags jsonb not null default '[]',
  comment text,
  created_at timestamptz not null default now()
);
create index driver_ratings_driver_idx on driver_ratings (driver_id, created_at desc);

-- One saved-place set per passenger; Stage pins carry the stage id so the
-- driver gets the same named pickup the passenger chose.
create table saved_places (
  id text primary key,
  passenger_id text not null references users (id),
  name text not null check (char_length(name) between 1 and 40),
  lat float8 not null,
  lng float8 not null,
  stage_id text references stages (id),
  created_at timestamptz not null default now()
);
create index saved_places_passenger_idx on saved_places (passenger_id, created_at desc);

-- The other side of a two-way rating: the driver's verdict on the ride,
-- stored for the passenger's own record and for trust & safety. It does not
-- feed dispatch; driver quality does.
create table passenger_ratings (
  id text primary key,
  trip_id text not null unique references trips (id),
  driver_id text not null references drivers (user_id),
  passenger_id text not null references users (id),
  stars int not null check (stars between 1 and 5),
  tags jsonb not null default '[]',
  comment text,
  created_at timestamptz not null default now()
);
create index passenger_ratings_passenger_idx on passenger_ratings (passenger_id, created_at desc);
