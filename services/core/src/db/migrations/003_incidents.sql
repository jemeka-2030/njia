-- Safety incidents (Phase 9): an SOS is a trip snapshot frozen at the moment
-- of the alert, with an SLA clock on the first human response.

create table incidents (
  id text primary key,
  trip_id text not null references trips (id),
  passenger_id text not null references users (id),
  driver_id text references drivers (user_id),
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  trigger text not null default 'passenger_sos' check (trigger in ('passenger_sos', 'sms_fallback', 'console')),
  snapshot jsonb not null,
  opened_at timestamptz not null default now(),
  first_response_at timestamptz,
  acknowledged_by text references users (id),
  resolved_at timestamptz,
  resolution_code text check (resolution_code is null or resolution_code in ('RESOLVED_SAFELY', 'FALSE_ALARM', 'ESCALATED_EMERGENCY', 'PASSENGER_UNREACHABLE', 'DRIVER_UNREACHABLE')),
  notes text,
  resolved_by text references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index incidents_status_idx on incidents (status, opened_at);
create index incidents_trip_idx on incidents (trip_id, opened_at desc);
-- One live incident per trip: repeated taps join the existing alert.
create unique index incidents_one_open_per_trip on incidents (trip_id) where status in ('open', 'acknowledged');
