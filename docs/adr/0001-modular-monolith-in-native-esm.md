# ADR 0001 — Modular monolith, native ESM

**Status:** accepted · **Date:** 2026-12-28

## Context
NestJS 12 (the current major) ships ESM-only packages; CommonJS builds cannot load it. TypeScript 7 is current but ts-jest 29 supports TypeScript `<7`.

## Decision
- `services/core` is a NestJS 12 application and `packages/domain` is framework-free TypeScript; both are **native ESM** (`"type": "module"`, `module: NodeNext`), so relative imports carry explicit `.js` extensions.
- TypeScript is pinned to **5.9.x** until the test toolchain supports 7.
- Jest runs ESM with `--experimental-vm-modules`; `tsx` runs the service in development.
- Domain modules live in one Nest project with hard boundaries (each module owns its tables and repositories; no cross-module repository imports). Extraction into services comes only when load justifies it.

## Consequences
- One deployable, one migration set, cheap local runs.
- ESM quirks are accepted: `import type` for decorated constructor parameters (TS1272), type aliases at module scope, `import.meta.url` for paths.
- Consumers of `@njia/domain` must be ESM or use Node ≥ 22 `require(esm)`.
