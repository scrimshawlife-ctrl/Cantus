---
title: Serve hosted downloads as non-HTML and keep Cloudflare compression on /live/
author: Daniel
date: 2026-12-17
branch: docs/deploy-record
cost: { minutes: 1, tokens: 2034 }
id: l-0be4751d
scope: repo
status: active
src: agent
touches:
  - live/web-kit.mjs
  - live/web-page.mjs
---

## Decided
- `live/web-kit.mjs` stores the offline page as `download/Cantus-Live` with no extension, and its `headers` serve it as `application/octet-stream`. The zer0state.com zone has Cloudflare AI Search on, which adds `agent:` meta tags to HTML served to non-browser clients and changed the download's bytes, breaking its published SHA-256.
- The zone's Web Analytics beacon is injected into every HTML page from `live/web-page.mjs` and into `/live/`; the pages' CSP blocks it before any request. The fix is a Web Analytics rule excluding cantus.zer0state.com, which is the owner's dashboard setting.

## Tried and ruled out
- `Cache-Control: no-transform` in the `headers` of `live/web-kit.mjs` would stop both injections, but Cloudflare then stops compressing: `/live/` goes from 1.19 MB (Brotli) to 3.89 MB on the wire.

## Watch out
- Verify downloads on the live site by hashing what is served, not the staged file. Check pages with a real browser too: the beacon only appears for browser requests, and the meta tags only for non-browser clients.
- After a first deploy, the local router resolver may cache NXDOMAIN for a few minutes; query 1.1.1.1 before assuming the record is missing.
