# Deployment handoff — cantus.zer0state.com

This is the entry point for a surface that already has Cloudflare credentials.
The work is merged; this is a **production deployment and verification**, not a
new feature branch or a request to create credentials.

## Current state

- Repository: `scrimshawlife-ctrl/Cantus`, branch `main`.
- Rust/Wasm ZIP export and docs: PR [#39](https://github.com/scrimshawlife-ctrl/Cantus/pull/39), merged at `984db399f88773a02a152b998d3b324cd1ce924e`.
- Target: `https://cantus.zer0state.com/`, configured by [wrangler.jsonc](wrangler.jsonc) as a static-assets Worker with custom domain. `workers.dev` and preview URLs are disabled.
- The hostname currently serves the older `1ea17e3` build. It should serve the clean `main` commit you deploy from.
- No Cloudflare token is committed or stored in this repository. The handoff surface supplies authentication; do not ask the user to paste secrets into chat or commit them.

## What will be deployed

`npm run deploy:web` runs `npm run package:web` and then pinned Wrangler `4.175.0`:

1. `npm run build` produces `Cantus Live.html` with the checked-in Rust/Wasm ZIP artifact (`rust/artifacts/cantus_zip.wasm`). Node only; Cargo/Rust are **not** needed.
2. `live/web-kit.mjs` creates `dist/web`: landing page, `404.html`, `/live/`, Mac kit ZIP, extensionless `/download/Cantus-Live`, `download/SHA256SUMS.txt`, hero image and `_headers`.
3. Wrangler uploads `dist/web` to the `cantus` Worker on `cantus.zer0state.com`.

The merged app document is 4,714,254 bytes with the Rust backend embedded. The
landing-page footer records the short Git commit of the clean checkout, so a
docs-only merge changes the expected landing revision but not the application
code. Never deploy from a dirty tracked tree: `web-kit.mjs` appends `+` to the
footer revision when tracked files are modified.

## Credentials and preflight

Use the credentials already available on the executing surface. Wrangler
accepts its existing OAuth login or `CLOUDFLARE_API_TOKEN`; set
`CLOUDFLARE_ACCOUNT_ID` if the token can access more than one account. An
optional [.env.example](.env.example) documents the variable names. A real
`.env` is ignored by Git. Do not run an interactive login or create a token
when the surface is already authenticated.

Required token permissions for deployment: **Account → Workers Scripts → Edit**
and **Zone → Workers Routes → Edit** for the account/zone serving
`cantus.zer0state.com`; **Account Settings → Read** is useful for account
discovery. Never use `wrangler deploy --temporary` for this site: that is a
preview account, not the production custom domain.

From a clean checkout:

```sh
git fetch origin main
git switch main
git pull --ff-only origin main
git status --short --branch
git status --porcelain --untracked-files=no   # must print nothing
git rev-parse HEAD                            # record this deployment revision

npm ci --ignore-scripts --no-audit --no-fund
npx --yes wrangler@4.175.0 whoami             # must show the authorized Cloudflare account
```

PowerShell users can use `npm.cmd`/`npx.cmd` if execution policy blocks the
`.ps1` shims. Ignored files such as `.env`, `dist/`, `node_modules/` and
`reports/` do not make the tracked tree dirty. If `whoami` is unauthenticated
or authorization fails, stop and report that credential problem; do not change
the application, config or target to work around it.

## Deploy

Run from the repository root on a clean `main`:

```sh
npm run deploy:web
```

Keep the complete Wrangler output and note the deployed version ID. Do not
interrupt a successful upload or replace it with a manual copy of a single
file. This is a live production publish.

## Verify the live deployment

The repository includes a read-only verifier. It needs only Node 22.13+ and
network access; it needs no Cloudflare token. Run it after the upload:

```sh
npm run verify:deploy -- --expected "$(git rev-parse --short HEAD)"
```

On PowerShell:

```powershell
$rev = (git rev-parse --short HEAD).Trim()
npm.cmd run verify:deploy -- --expected $rev
```

`CANTUS_EXPECT_REVISION` or `--expected` is compared with the landing-page
footer; both full and abbreviated commit IDs are accepted when unambiguous. A
clean build is required because a `+` suffix is intentionally rejected.

The verifier checks:

- homepage 200, expected clean revision, and security headers
  (`frame-ancestors 'none'`, `nosniff`, `no-referrer`);
- hosted `/live/` returns 200, keeps `connect-src 'none'`, carries the narrow
  `'wasm-unsafe-eval'` Rust permission, and exposes no QA hook;
- `/download/Cantus-Live` is an `application/octet-stream` attachment and is
  byte-for-byte identical to `dist/web/download/Cantus-Live` and
  `dist/web/live/index.html`;
- `download/SHA256SUMS.txt` matches the built Live document and Mac kit;
- `/download/Cantus-macOS.zip` is an attachment matching the local build;
- the hero image matches local bytes and serves the documented cache rule;
- an unknown path returns the custom 404 response.

If verification fails, keep the Wrangler output and the failed check lines.
The edge may cache the landing page briefly; wait and retry the read-only
verifier. A persistent revision or byte mismatch means the deployment is stale
or incomplete; do not claim success.

For the browser-level production smoke (optional, where Chromium/Firefox and
its driver are installed):

```sh
CANTUS_EXPECT_REVISION="$(git rev-parse --short HEAD)" node live/tests/run-production.mjs chrome
```

The read-only [Production smoke workflow](.github/workflows/production-smoke.yml)
can also be dispatched with the expected revision. It never deploys. See
[production-smoke.md](docs/production-smoke.md) for browser limits.

## Report back

Return concisely:

1. The merged `main` commit SHA deployed and Wrangler version ID/URL.
2. The full result summary from `npm run verify:deploy` (expected 18/18 at this
   revision, including the published byte length and SHA-256).
3. Any browser smoke result, platform, and whether it was unavailable.
4. Any failing command or sanitized error, with no tokens or credential values.

Do not put a Cloudflare token in the report, logs, commit, PR or chat.

## Context and non-goals

- The Rust ZIP backend, fallback tests and measured trade-offs are documented
  in [docs/validation/Rust-ZIP.md](docs/validation/Rust-ZIP.md) and
  [rust/README.md](rust/README.md). Do not rebuild the Wasm artifact for this
  deployment; the pinned artifact is checked in and validated.
- Existing unrelated baseline CI failures (stale routing assertion, Linux
  requirements hash mismatch, PDF bundle global, and candidate Firefox/Safari
  timeouts) are described in PR #39 and the validation record. They are not
  deployment authorization or a reason to revert the Rust backend. If the
  surface is asked to rerun tests, report the same failures honestly rather
  than loosening them.
- Hosted CI and the production-smoke workflow are read-only and do not deploy.
  Publishing requires the credentialed surface running `npm run deploy:web`.
- No application code changes, dependency updates, branch merges or credential
  setup are needed for handoff. The deliverable is a successful production
  upload plus verified live evidence.

## Handoff preparation evidence

Before this document was merged, `npm run verify:deploy` was exercised against
the packaged `dist/web` through `npx wrangler@4.175.0 dev`: **18/18 checks
passed**. Against the then-current public hostname it correctly exited nonzero
and reported the stale footer revision (`1ea17e3`) and missing Rust/Wasm
permission/size/hash differences. Production was not modified during handoff
preparation.
