-- Phase-gap work: the safety depth (driver-side alert, escalation ladder,
-- NTSA export) and the fare-lock explainer persisted on the trip.

-- The driver's discreet alert joins the same incident machinery; it is a
-- first-class trigger, not a hack on the passenger's.
alter table incidents drop constraint incidents_trigger_check;
alter table incidents add constraint incidents_trigger_check
  check (trigger in ('passenger_sos', 'driver_unsafe', 'sms_fallback', 'console'));

-- The escalation ladder: the first moment an open alert crossed the SLA.
alter table incidents add column escalated_at timestamptz;

-- A resolution that involves emergency services makes the NTSA 24-hour
-- accident report a legal obligation, not a judgement call.
alter table incidents add column ntsa_reportable boolean not null default false;
alter table incidents add column ntsa_exported_at timestamptz;

-- "Why your fare changed": the delta report computed at completion is kept
-- with the trip, so the receipt can explain line by line — the fare-lock
-- promise is kept after the ride, not just before it.
alter table trips add column fare_change jsonb;
