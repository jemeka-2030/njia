-- Phase 8: the driver can ask for what they are owed. A request sits in the
-- money desk's queue as `requested`; a staff member approves it, which is
-- what actually starts the B2C transfer with the provider. Nothing is paid
-- without that approval and then a verified callback — the same rule as
-- every other payment.
alter table payouts drop constraint payouts_status_check;
alter table payouts add constraint payouts_status_check
  check (status in ('requested', 'pending', 'paid', 'failed'));
