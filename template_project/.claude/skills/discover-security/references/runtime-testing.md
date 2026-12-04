# Runtime testing

Only against targets the owner authorized. Default is passive.

## Authorization
- `--target <url>` must resolve to a loopback/private address of this project or a host the owner listed in their user-level targets file. Redirects out of scope are dropped. Credential validation is never performed.
- Active checks need `--active` plus a target; without it only passive header/config probes run.
- Never point at third-party production, never use real user data, never run destructive payloads.

## What runs
- Built-in probe: bounded request count, size and time caps; checks headers, cookies, CORS, error disclosure, exposed files.
- ZAP baseline (passive) when installed and `deep` mode with a target.

## Reporting
- Runtime findings are suspected until reproduced with evidence. Missing target or tool = coverage `blocked`/`not-tested`, gate INCOMPLETE; say so rather than skipping silently.
- Record what was requested, status codes, and redacted evidence only.
