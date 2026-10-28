#!/usr/bin/env node
// Shipped prepublishOnly dispatcher for the release publish gate (3.4.72).
// In the UKit development repository it hands over to the maintainer-only gate core
// (scripts/release/publish-guard-core.mjs, which enforces verification PASS, independent
// exactly-APPROVED review and genuine owner authorization before any npm publish).
// In an installed copy of @ngockhoale/ukit the core does not exist — publishing happens
// only from the development repository — and this script must fail CLOSED with a clear
// refusal, never a MODULE_NOT_FOUND crash.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const core = path.join(path.dirname(fileURLToPath(import.meta.url)), 'publish-guard-core.mjs');
if (!existsSync(core)) {
  console.error('[release:publish-guard] REFUSED: the release publish gate is maintainer-only and is not part of the installed @ngockhoale/ukit package.');
  console.error('[release:publish-guard] `npm publish` is only supported from the UKit development repository, where scripts/release/publish-guard-core.mjs enforces the release prerequisites.');
  process.exit(1);
}
const gate = await import(core);
await gate.main();
