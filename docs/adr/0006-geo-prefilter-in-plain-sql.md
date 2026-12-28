# ADR 0006 — Geo pre-filter in plain SQL; PostGIS deferred

**Status:** accepted · **Date:** 2026-12-28

## Context
The plan calls for PostGIS + H3 cells. The embedded PostgreSQL used in CI has no PostGIS, and early candidate sets are small (a 6 km box yields tens of drivers).

## Decision
Candidate search uses a bounding-box + freshness filter in SQL with an index, then eligibility and ETA in TypeScript. ETA uses a `MapProvider` abstraction (a geometric estimator now; a real provider after the Nairobi mapping test).

## Consequences
- Tests run anywhere without extensions.
- When densities justify it, the same query gains `ST_DWithin`/H3 behind the unchanged `MapProvider` and candidate repository — no API change.
