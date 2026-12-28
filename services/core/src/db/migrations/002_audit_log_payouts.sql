-- Privileged actions and driver payouts.
--
-- The audit log is the master plan's Tier-L promise: every privileged action
-- is an immutable record. Like the ledger, UPDATE and DELETE are refused by
-- triggers; corrections are new entries, never edits.

create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_id text,                    -- null: the system itself
  actor_role text,                  -- as the token presented it, not as anyone claims
  action text not null,            -- e.g. driver.verify, trip.refund, payout.initiate
  subject_type text not null,
  subject_id text not null,
  detail jsonb not null default '{}'
);
create index audit_log_subject_idx on audit_log (subject_type, subject_id);
create index audit_log_action_idx on audit_log (action, at desc);

create function njia_audit_immutable() returns trigger language plpgsql as $$
begin raise exception 'audit log is append-only'; end $$;

create trigger audit_log_immutable before update or delete on audit_log
  for each row execute function njia_audit_immutable();

-- Driver payouts. Money only leaves on a *verified* provider callback
-- (the same rule the payment intents follow); the row records the request.
create table payouts (
  id text primary key,
  driver_id text not null references drivers (user_id),
  amount_minor int not null check (amount_minor > 0),
  currency text not null default 'KES',
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  provider text not null,
  provider_transaction_id text unique,
  initiated_by text not null references users (id),
  failure_reason text,
  ledger_entry_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payouts_driver_idx on payouts (driver_id, created_at desc);
