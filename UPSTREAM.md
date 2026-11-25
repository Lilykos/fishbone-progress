# Upstream

Orca Progress is a port of **Paseo Progress** by Steve Castaneda, MIT licensed.

| | |
|---|---|
| Repository | https://github.com/stevecastaneda/paseo-plugins |
| Path | `progress/` (plus `test-support/client-harness.mjs` and `.d.mts`) |
| Commit | `5929e52b33d1db98ddf4cd88686696308320ee17` (2026-11-13) |
| Version | 1.14.7 (`@stevecastaneda/paseo-progress`) |
| Vendored verbatim in | `c221fdba0592241f0278f4d5a45581c350ca5402` |

Everything Orca-specific is a later commit, so this shows every change made to upstream's files:

```sh
git diff c221fdb -- client server shared skills index.client.tsx index.server.ts
```

## Changed upstream files

| File | Change | Why |
|---|---|---|
| `client/*.test.ts` | `../../test-support/` → `../test-support/` | Upstream sits one folder deeper in its monorepo |

## Upstream files left out

| File | Why |
|---|---|

## Added for Orca

| File | What |
|---|---|
| `orca-plugin.json` | Orca manifest: worker, settings (`questions.mode`, `display.language`), capabilities |
| `adapter/` | A local package named `@getpaseo/plugin`: Orca stand-ins for the SDK members upstream imports. Written for Orca, not copied from Paseo's SDK |
| `src/worker.ts` | Orca worker entry: runs upstream `index.server.ts` through `adapter/server.ts` |
| `scripts/build.mjs` | Builds `dist/` (committed, since Orca installs from Git without a build) |
