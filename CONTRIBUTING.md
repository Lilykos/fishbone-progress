# Contributing

fishbone Progress supports macOS only. Linux and Windows are not supported.

## Setup

Needs Node `^22.18.0 || >=23.6.0`.

```sh
npm ci
npm run verify
```

`npm run verify` is the single local check (CI was dropped, see #20). It must exit 0 before you open a pull request. It runs typecheck, the build with a check that the committed `dist/` and `panel/app.js` are current, the tests, diff checks and the Orca manifest checks. If the build changes `dist/` or `panel/app.js`, commit the regenerated files with your source.

`npm test` runs the suite in two passes (`scripts/test.mjs`, #268): the headless-browser checks (`test-support/browser-*.test.ts`, each starting its own Chrome) with a concurrency cap of 2, and the rest with a cap of 4.

## Workflow

- One issue per branch, named after the issue. Close it from the commit or pull request with `Fixes #N`.
- Write the failing test first, then the fix.
- Upstream's code (`client/`, `server/`, `shared/`, `skills/`, `index.*.ts`) changes as little as possible. Git history records every change; keep [UPSTREAM.md](UPSTREAM.md)'s summary true when a change alters it.
- Read [CLAUDE.md](CLAUDE.md) for the layout and the rules that matter.
- Catalog listing and the release checklist are in [docs/LISTING.md](docs/LISTING.md).
