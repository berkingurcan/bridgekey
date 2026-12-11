# 0001: Monorepo and stack

**Status:** accepted, 2026-12-10

## Decision

- One npm workspace monorepo (`packages/*`, `services/*`, `apps/*`) plus a Cargo workspace (`contracts/*`).
- TypeScript everywhere off-chain, Rust/Soroban on-chain. Versions follow stellar-agent-auth where they overlap
  (`@stellar/stellar-sdk` 17.4.0, MCP SDK 1.32.2, zod 4.6.7, TypeScript 5.9.3, vitest 5.1), so the two can share a workspace later.
- Workspace packages export their TypeScript source directly (`"exports": "./src/index.ts"`). No build step during
  the hackathon: `tsx` runs services, Vite bundles the web app, vitest runs tests.
- npm 11 or newer. npm 10 fails on this dependency tree (an arborist peer-resolution bug); Node 24 ships npm 11.
- Money is bigint minor units internally and decimal strings at API boundaries. Floats never touch an amount.

## Why

Small team, ten days. One repo, one install, one test command. Shared versions with Sumback avoid two copies of the
Stellar SDK when its packages are linked in.
