# ADR 0008 — "The receipt before the ride": fingerprinted, versioned quotes

**Status:** accepted · **Date:** 2026-12-28

## Decision
A quote is an itemised fare computed from a **versioned** `FareRule`, stored with a SHA-256 fingerprint of its canonical content and a TTL. Booking re-validates: unexpired (`QUOTE_EXPIRED`), computed under the still-active rule version (`QUOTE_OUTDATED`), intact (`QUOTE_TAMPERED`), and matching the request (`QUOTE_MISMATCH`). On completion the fare is recomputed from the real route and every change is explained line by line.

## Consequence
Fares can change centrally (Fare Studio) without an app release, and a passenger is never charged a number they did not see, bar the explained delta.
