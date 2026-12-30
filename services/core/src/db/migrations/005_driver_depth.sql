-- Phase 7: driver depth. A driver whose device reports mocked positions is
-- flagged once, silently, and the timestamp is surfaced to the safety desk —
-- never to the driver's own screen, where it would only teach evasion.
alter table drivers add column mock_locations_at timestamptz;

-- The earnings view needs no new tables: `trips.settlement` already carries
-- the per-trip driver net, written by the same transaction that completes
-- the trip. This migration just marks where the driver-depth data lives.
