import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

import { renderTemplateString } from './renderTemplate.js';

/**
 * Deterministic core/overlay renderer for the five instruction-contract
 * outputs (SPEC §8.1, FR-004..FR-007). Pure functions; disk access only in
 * renderInstructionsFromDisk / checkRenderedInstructions.
 *
 * Emission rules (byte-exact):
 *   h1 + '\n' + banner + '\n\n' + blocks.join('') [+ trailer] [+ '\n']
 * where each `## ` block is `## <heading>` + the raw body slice — the body
 * keeps its leading AND trailing whitespace, so concatenation reproduces
 * the source bytes exactly; the reserved
 * `__preamble__` block is the source's leading non-## text verbatim.
 */

export const PREAMBLE_KEY = '__preamble__';

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE_RES = {
  '`': /^ {0,3}(`{3,})\s*$/,
  '~': /^ {0,3}(~{3,})\s*$/,
};
const LEFTOVER_TOKEN_RE = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/;

/**
 * Split markdown into a Map<heading, body> at `## ` boundaries.
 * The reserved key PREAMBLE_KEY holds the leading non-## block verbatim.
 * Bodies are raw slices (leading+trailing whitespace byte-meaningful).
 *
 * FR-017 (SPEC §5): heading detection is fence-aware — a `## ` line inside a
 * fenced code block is content, not a boundary. Fences follow CommonMark: the
 * opener is ``` or ~~~ indented ≤3 spaces; the closer uses the same character
 * at the same or greater length with nothing after it. Duplicate `## `
 * headings warn and keep the FIRST boundary (the duplicate line and its text
 * stay inside the first section's verbatim body — no content is dropped).
 */
export function parseSections(markdown) {
  // Collect `## ` heading boundaries by line scan, tracking fence state.
  // Byte offsets are maintained manually so bodies stay raw slices.
  const boundaries = []; // {index, matchLength, heading}
  let fence = null; // {char, length} of the open fence
  let offset = 0;
  for (const line of markdown.split('\n')) {
    if (fence) {
      const close = line.match(FENCE_CLOSE_RES[fence.char]);
      if (close && close[1].length >= fence.length) fence = null;
    } else {
      const open = line.match(FENCE_OPEN_RE);
      if (open) {
        fence = { char: open[1][0], length: open[1].length };
      } else if (line.startsWith('## ') && line.length > 3) {
        const heading = line.slice(3).trimEnd();
        // matchLength stops at the trimmed heading so trailing spaces / the CR of a
        // CRLF heading line stay in the body slice and re-emit byte-exact.
        boundaries.push({ index: offset, matchLength: 3 + heading.length, heading });
      }
    }
    offset += line.length + 1;
  }

  const sections = new Map();
  const first = boundaries[0];

  const preamble = first ? markdown.slice(0, first.index) : markdown;
  if (preamble.trim().length > 0) {
    // Raw slice kept verbatim: its trailing newline(s) are the separator
    // before the first ## section (e.g. the RULES.md preamble block).
    sections.set(PREAMBLE_KEY, preamble);
  }

  // Seed with the reserved key so a literal `## __preamble__` heading after a
  // preamble degrades to keep-first instead of overwriting it.
  const seen = new Set(sections.has(PREAMBLE_KEY) ? [PREAMBLE_KEY] : []);
  const heads = [];
  for (const b of boundaries) {
    if (seen.has(b.heading)) {
      console.warn(
        `instructionRenderer: duplicate ## heading '${b.heading}' — keeping first occurrence`,
      );
      continue;
    }
    seen.add(b.heading);
    heads.push(b);
  }

  for (let i = 0; i < heads.length; i++) {
    const h = heads[i];
    const bodyStart = h.index + h.matchLength;
    const bodyEnd = i + 1 < heads.length ? heads[i + 1].index : markdown.length;
    // Raw slice up to (not including) the next `## ` heading — leading AND
    // trailing whitespace are byte-meaningful (marker line vs blank line
    // under the heading; multi-blank separators between sections). A skipped
    // duplicate boundary leaves its line inside this slice.
    sections.set(h.heading, markdown.slice(bodyStart, bodyEnd));
  }

  return sections;
}

/**
 * Render one layout output. `outputSpec` = layout.outputs[i];
 * `sources` = { <sourceName>: Map<heading, body> }; `vars` = flat/nested
 * variables applied when `outputSpec.resolve_vars` is true.
 * Reserved specifiers: heading '__preamble__' emits the source's leading
 * non-## block verbatim (no `## ` prefix); heading '*' expands to every
 * `## ` section of that source in file order.
 */
export function renderOutput(outputSpec, sources, vars = {}) {
  if (!Array.isArray(outputSpec.sections) || outputSpec.sections.length === 0) {
    throw new Error(`output ${outputSpec.target}: sections must be a non-empty list`);
  }

  const blocks = [];
  for (const ref of outputSpec.sections) {
    const source = sources.get(ref.from);
    if (!source) {
      throw new Error(`output ${outputSpec.target}: unknown source '${ref.from}'`);
    }
    if (ref.heading === '*') {
      for (const [heading, body] of source) {
        if (heading === PREAMBLE_KEY) continue;
        blocks.push(`## ${heading}${body}`);
      }
      continue;
    }
    if (ref.heading === PREAMBLE_KEY) {
      if (!source.has(PREAMBLE_KEY)) {
        throw new Error(
          `output ${outputSpec.target}: source '${ref.from}' has no __preamble__ block`,
        );
      }
      blocks.push(source.get(PREAMBLE_KEY));
      continue;
    }
    if (!source.has(ref.heading)) {
      throw new Error(
        `output ${outputSpec.target}: heading '${ref.heading}' missing from source '${ref.from}'`,
      );
    }
    blocks.push(`## ${ref.heading}${source.get(ref.heading)}`);
  }

  let out = `${outputSpec.h1}\n${outputSpec.banner}\n\n${blocks.join('')}`;
  if (outputSpec.trailer !== undefined && outputSpec.trailer !== null && outputSpec.trailer !== '') {
    if (!out.endsWith('\n')) out += '\n';
    out += `${outputSpec.trailer}`;
  }
  if (!out.endsWith('\n')) out += '\n';

  if (outputSpec.resolve_vars) {
    out = renderTemplateString(out, vars);
    const leftover = out.match(LEFTOVER_TOKEN_RE);
    if (leftover) {
      // FR-017(d): warn + emit the token verbatim instead of bricking
      // install/render on an imperfect user overlay.
      console.warn(
        `instructionRenderer: output '${outputSpec.target}' has unresolved template variable '{{${leftover[1]}}}' — emitted verbatim`,
      );
    }
  }
  return out;
}

/**
 * Render every output in `layout` from `sourceTexts` ({name: markdown}).
 * Source names are looked up as `sources.get(ref.from)`; overlay sources are
 * named `overlay:<file-stem>` by convention in renderInstructionsFromDisk.
 * `varsByResolve` supplies variables to outputs with resolve_vars: true.
 * FR-006 strictness: a `## ` section referenced by zero outputs throws for
 * shipped sources, preserving the layout contract. FR-017(c): the same
 * condition in a USER overlay (`overlay:*` source name) downgrades to
 * console.warn + keep — an imperfect repo.md must not brick install/render.
 */
export function renderAll(layout, sourceTexts, varsByResolve = {}) {
  if (!layout || !Array.isArray(layout.outputs) || layout.outputs.length === 0) {
    throw new Error('layout.outputs must be a non-empty list');
  }

  const sources = new Map(
    Object.entries(sourceTexts).map(([name, text]) => [name, parseSections(text)]),
  );

  // Referenced-heading accounting for the unreferenced-section check.
  const referenced = new Map(); // sourceName -> Set<heading>
  const mark = (from, heading) => {
    if (!referenced.has(from)) referenced.set(from, new Set());
    referenced.get(from).add(heading);
  };
  for (const spec of layout.outputs) {
    for (const ref of spec.sections || []) {
      if (ref.heading === '*') {
        const source = sources.get(ref.from);
        if (!source) throw new Error(`unknown source '${ref.from}' referenced by '*'`);
        for (const heading of source.keys()) {
          if (heading !== PREAMBLE_KEY) mark(ref.from, heading);
        }
      } else if (ref.heading !== PREAMBLE_KEY) {
        mark(ref.from, ref.heading);
      }
    }
  }
  for (const [name, source] of sources) {
    const isOverlay = name.startsWith('overlay:');
    for (const heading of source.keys()) {
      if (heading === PREAMBLE_KEY) continue;
      if (!referenced.get(name) || !referenced.get(name).has(heading)) {
        if (isOverlay) {
          console.warn(
            `instructionRenderer: overlay source '${name}' has ## section '${heading}' referenced by zero outputs — kept`,
          );
          continue;
        }
        throw new Error(`source '${name}': ## section '${heading}' referenced by zero outputs`);
      }
    }
  }

  const rendered = new Map();
  for (const spec of layout.outputs) {
    const vars = spec.resolve_vars ? varsByResolve : {};
    rendered.set(spec.target, renderOutput(spec, sources, vars));
  }
  return rendered;
}

const SOURCE_FILES = {
  core: 'template_project/instructions/core.md',
  'overlay:claude': 'template_project/instructions/overlays/claude.md',
  'overlay:agents': 'template_project/instructions/overlays/agents.md',
  'overlay:omp-rules': 'template_project/instructions/overlays/omp-rules.md',
  'overlay:repo': 'template_project/instructions/overlays/repo.md',
};

/**
 * Read layout + sources + repo-vars + package.json version from disk, render
 * all outputs, and (write=true) write each target. Returns Map<target, content>.
 * FR-015: every input read/parse failure is rethrown as a typed
 * `Failed to read render input <rel>: <code|message>` naming the rel path.
 * FR-016: target parent dirs are created before each write.
 */
export async function renderInstructionsFromDisk({ repoRoot, write = true } = {}) {
  const abs = (p) => path.join(repoRoot, p);
  const readInput = (rel, parse) => {
    try {
      return parse(fs.readFileSync(abs(rel), 'utf8'));
    } catch (err) {
      const reason = err && err.code ? err.code : err && err.message ? err.message : String(err);
      throw new Error(`Failed to read render input ${rel}: ${reason}`);
    }
  };
  const layout = readInput('template_project/instructions/layout.yaml', (text) =>
    YAML.parse(text),
  );
  const repoVars =
    readInput('template_project/instructions/repo-vars.yaml', (text) => YAML.parse(text)) || {};
  const pkg = readInput('package.json', (text) => JSON.parse(text));

  const sourceTexts = {};
  for (const [name, rel] of Object.entries(SOURCE_FILES)) {
    // The repo overlay is repo-only and excluded from the npm tarball: when it is absent
    // (packed install), skip it and every layout section that references it.
    if (name === 'overlay:repo' && !fs.existsSync(abs(rel))) continue;
    sourceTexts[name] = readInput(rel, (text) => text);
  }
  if (!('overlay:repo' in sourceTexts)) {
    for (const spec of layout.outputs || []) {
      spec.sections = (spec.sections || []).filter((ref) => ref.from !== 'overlay:repo');
    }
  }

  const vars = { ...repoVars, ukit: { ...(repoVars.ukit || {}), version: pkg.version } };
  const rendered = renderAll(layout, sourceTexts, vars);

  if (write) {
    for (const [target, content] of rendered) {
      fs.mkdirSync(path.dirname(abs(target)), { recursive: true });
      fs.writeFileSync(abs(target), content);
    }
  }
  return rendered;
}

/**
 * → string[] of drifted target paths (empty = clean). Drift means rendered
 * bytes differ from disk bytes, or the target is missing.
 */
export async function checkRenderedInstructions({ repoRoot } = {}) {
  const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
  const drift = [];
  for (const [target, content] of rendered) {
    const file = path.join(repoRoot, target);
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) {
      drift.push(target);
    }
  }
  return drift;
}
