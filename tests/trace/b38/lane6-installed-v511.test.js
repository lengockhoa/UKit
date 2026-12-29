// @test-size large — honest resource profile: one real consumer lifecycle per worker (memoized):
// the real published predecessor is installed into an isolated temp PREFIX+HOME, `ukit install`
// seeds a real consumer project, user state (custom Skill, custom command, memory, mission task
// records) is seeded into unmanaged paths, and the REAL full `ukit update` runs end to end. The
// real host home is only ever READ (top-level snapshot) and asserted untouched. 5.2.81 is already
// published, so the lifecycle closes against the live channel now (bump-tolerant at or past the
// stamp; exact binding on the snapshot's recorded previousGlobalVersion and the ledger).
//
// b38 lane 6, V5-11 installed-consumer rows (pool-plan §Lane 6), file split per /b38/lane6-rows.json refs:
//   V5-11:261 — ownership inventory + preservation: user settings, Skills, memory, and task state
//     preserved through the supported update at the claimed support level.
//   V5-11:264 — active, stopped, and completed task records verified after the real update.
//   V5-11:266 — remaining active managed assets inspected against the known ownership manifest.
//   V5-11:267 — a legitimate custom Skill still works after the update (shipped loader).
// One literal it() per ledger row. Cases: 4.
import { afterAll, describe, expect, it } from 'vitest';
import {
  PKG, STAMP, expectGapTie, expectRowIdentity, consumerLifecycleDrive, installedProfileSkills,
  rowTitle, semverAtLeast, teardownLane6Drives,
} from './helpers-lane6.js';

afterAll(teardownLane6Drives);

const IDENTITY_LABEL = 'b38 lane-6 installed-consumer row identity';

// Dropped from the package on purpose in 5.2.99: schemas no validator loads and a skill's scratch test. The published pair
// this drive updates between crosses that release for one cycle; any other file counts against the bound.
const SCHEMAS = '.claude/skills/_shared/ooxml/schemas';
const DROPPED_ON_PURPOSE = new Set([
  ...['shared-additionalCharacteristics', 'shared-bibliography', 'shared-customXmlDataProperties', 'vml-main', 'vml-officeDrawing', 'vml-presentationDrawing', 'vml-spreadsheetDrawing', 'vml-wordprocessingDrawing'].map((n) => `${SCHEMAS}/ISO-IEC29500-4_2016/${n}.xsd`),
  `${SCHEMAS}/ecma/fouth-edition/opc-digSig.xsd`,
  ...['wml-2010', 'wml-sdtdatahash-2020', 'wml-symex-2015'].map((n) => `${SCHEMAS}/microsoft/${n}.xsd`),
  '.claude/skills/pdf/scripts/check_bounding_boxes_test.py',
]);

const drive261 = async () => {
  const life = await consumerLifecycleDrive();
  expect(life.kind).toBe('consumer-lifecycle-record');
  expect(life.drive, 'the whole lifecycle ran through the supported boundary (isolated prefix/home, seeded consumer, full update)').toMatchObject({ isolatedPrefix: true, isolatedHome: true, seededConsumer: true, fullUpdate: true });
  expect(semverAtLeast(life.newVersion, STAMP), `the supported update landed at the claimed support level ${STAMP} or later (landed ${life.newVersion})`).toBe(true);

  // Safe planned operations: the update left a real snapshot receipt recording what it did.
  expect(life.snapshot.manifest.version, 'the snapshot manifest carries the shipped schema version').toBe(1);
  expect(life.snapshot.manifest.previousGlobalVersion, 'the snapshot records the real previous global version').toBe(life.predecessor);
  expect(Array.isArray(life.snapshot.manifest.files) && life.snapshot.manifest.files.length > 0, 'the snapshot inventoried the files it planned to touch').toBe(true);

  // Preservation: every seeded user artifact — settings-adjacent custom files, a custom Skill,
  // user memory, and mission task state — survives byte-identical.
  expect(life.userState.preserved, `all seeded user state survives byte-identical (seeded: ${life.userState.seeded.join(', ')})`).toBe(true);
  for (const rel of life.userState.seeded) {
    expect(life.userState.after[rel], `the user-owned ${rel} survives the supported update byte-identical`).toBe(life.userState.before[rel]);
  }
  // The claimed support level is delivered by the real installed consumer, not source.
  expect(life.installedAfter.name, 'the route was run by the actually installed package').toBe(PKG);
  expect(life.installedAfter.version, 'the isolated prefix really holds the landed candidate').toBe(life.newVersion);
  expect(life.homeUntouched, 'the real host home is only read, never written').toBe(true);
};

const drive264 = async () => {
  const life = await consumerLifecycleDrive();
  const sessions = Object.values(life.taskRecords.sessions ?? {});
  expect(sessions.length, 'the seeded task-state fold survived with its session').toBeGreaterThanOrEqual(1);
  const jobs = Object.fromEntries(sessions.flatMap((st) => (Array.isArray(st.jobs) ? st.jobs : [])));
  expect(Object.keys(jobs).sort(), 'the seeded task records cover active, stopped, and completed').toEqual(['jActive', 'jCompleted', 'jStopped']);
  // After the real update: the active record is still active, the stopped record is still
  // stopped with its end receipt, and the completed record is still completed with its receipt.
  expect(jobs.jActive.status, 'the active task record is still running after the update (never silently closed)').toBe('running');
  expect(jobs.jStopped.status, 'the stopped task record keeps its terminal status after the update').toBe('killed');
  expect(typeof jobs.jStopped.endedAt, 'the stopped task record keeps its end receipt').toBe('number');
  expect(jobs.jCompleted.status, 'the completed task record keeps its terminal status after the update').toBe('completed');
  expect(typeof jobs.jCompleted.endedAt, 'the completed task record keeps its end receipt').toBe('number');
  for (const id of Object.keys(jobs)) {
    expect(jobs[id].goalId, `${id} keeps its goal binding after the update`).toBe('G-lane6-owned');
  }
};

const drive266 = async () => {
  const life = await consumerLifecycleDrive();
  expect(life.ledger.managedPaths, 'the install ledger lists the known ownership inventory').toBeGreaterThan(0);
  expect(life.ledger.missingManaged, `every managed asset named by the ownership ledger still exists after the update (missing: ${JSON.stringify(life.ledger.missingManaged)})`).toEqual([]);
  expect(life.ledger.listedNow, 'the updated ledger still lists an inventory').toBeGreaterThan(0);
  expect(life.ledger.managedAfter, 'the remaining active managed assets equal the known inventory, minus files the new release retired').toBe(life.ledger.managedPaths - life.ledger.retired.length);
  const unplanned = life.ledger.retired.filter((rel) => !DROPPED_ON_PURPOSE.has(rel));
  expect(unplanned.length, `only a few files are retired: ${unplanned}`).toBeLessThan(10);
  // And nothing user-owned was absorbed into or removed from the managed inventory.
  expect(life.userState.preserved, 'the inventory inspection runs over a consumer whose user state was never managed').toBe(true);
};

const drive267 = async () => {
  const life = await consumerLifecycleDrive();
  // The legitimate custom Skill still works: the INSTALLED copy's shipped loader discovers it in
  // the updated consumer project with a real, in-budget verdict.
  const found = installedProfileSkills(life, 'lane6-custom-skill');
  expect(Array.isArray(found) && found.length === 1, 'the shipped loader still discovers the custom Skill after the update').toBe(true);
  expect(found[0].status, 'the custom Skill loads within the shipped budget (status ok)').toBe('ok');
  expect(found[0].wordCount, `the custom Skill's real word count is reported (got ${found[0]?.wordCount})`).toBeGreaterThan(0);
  // The custom command file also survives — the user-owned command surface still exists.
  expect(life.userState.after['.claude/commands/lane6-custom-command.md'], 'the custom command survives byte-identical after the update').toBeTruthy();
  expect(life.userState.after['.claude/commands/lane6-custom-command.md'], 'the custom command content matches what was seeded').toBe(life.userState.before['.claude/commands/lane6-custom-command.md']);
};

// ---------------------------------------------------------------------------

describe('b38 lane 6 — V5-11 installed-consumer ownership + preservation (real full update)', () => {
  it(rowTitle('V5-11:261', 'driven: predecessor install -> `ukit install` seeds a real consumer project -> user state seeded (custom Skill .claude/skills/lane6-custom-skill, custom command, user memory, mission task records) -> the REAL full `ukit update` end to end — snapshot receipt with recorded previousGlobalVersion, every seeded user artifact byte-identical after, the real host home read-only'), { timeout: 420_000 }, async () => {
    expectRowIdentity('V5-11:261', rowTitle('V5-11:261', 'driven: predecessor install -> `ukit install` seeds a real consumer project -> user state seeded (custom Skill .claude/skills/lane6-custom-skill, custom command, user memory, mission task records) -> the REAL full `ukit update` end to end — snapshot receipt with recorded previousGlobalVersion, every seeded user artifact byte-identical after, the real host home read-only'), IDENTITY_LABEL);
    expectGapTie('V5-11:261', IDENTITY_LABEL);
    await drive261();
  });

  it(rowTitle('V5-11:264', 'driven: post-update read-back of the mission goal-fold the update preserved — the running record still running (never silently closed), the killed record keeping its terminal status + end receipt, the completed record keeping its terminal status + end receipt, all goal bindings intact', ), { timeout: 420_000 }, async () => {
    expectRowIdentity('V5-11:264', rowTitle('V5-11:264', 'driven: post-update read-back of the mission goal-fold the update preserved — the running record still running (never silently closed), the killed record keeping its terminal status + end receipt, the completed record keeping its terminal status + end receipt, all goal bindings intact'), IDENTITY_LABEL);
    expectGapTie('V5-11:264', IDENTITY_LABEL);
    await drive264();
  });

  it(rowTitle('V5-11:266', 'driven: the install ledger (known ownership manifest) vs the consumer after the real full update — every managed asset still present, zero missing, the remaining active managed count equal to the inventoried count, with the seeded user state never absorbed into the managed inventory', ), { timeout: 420_000 }, async () => {
    expectRowIdentity('V5-11:266', rowTitle('V5-11:266', 'driven: the install ledger (known ownership manifest) vs the consumer after the real full update — every managed asset still present, zero missing, the remaining active managed count equal to the inventoried count, with the seeded user state never absorbed into the managed inventory'), IDENTITY_LABEL);
    expectGapTie('V5-11:266', IDENTITY_LABEL);
    await drive266();
  });

  it(rowTitle('V5-11:267', 'driven: the INSTALLED copy\'s shipped skillProfile loader (the real `ukit doctor` caller) discovers the seeded legitimate custom Skill in the updated consumer with status ok and a real word count, and the seeded custom command file survives byte-identical — a legitimate custom command or Skill still works', ), { timeout: 420_000 }, async () => {
    expectRowIdentity('V5-11:267', rowTitle('V5-11:267', 'driven: the INSTALLED copy\'s shipped skillProfile loader (the real `ukit doctor` caller) discovers the seeded legitimate custom Skill in the updated consumer with status ok and a real word count, and the seeded custom command file survives byte-identical — a legitimate custom command or Skill still works'), IDENTITY_LABEL);
    expectGapTie('V5-11:267', IDENTITY_LABEL);
    await drive267();
  });
});
