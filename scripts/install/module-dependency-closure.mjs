import fs from 'node:fs';
import path from 'node:path';

// Static specifiers plus URL-resolved dynamic imports (`new URL('./x.mjs', import.meta.url)`), which runtimes use for
// lazy safety modules. Only literal module-file URLs are edges: assets (.json) and computed specifiers are not.
function relativeModuleDependencies(text) {
  const imports = /(?:\b(?:import|export)\s+(?:[^;'"\n]*?\s+from\s*)?|\bimport\s*\(\s*)['"](\.{1,2}\/[^'"\n]+)['"]/g;
  const urls = /\bnew\s+URL\(\s*['"](\.{1,2}\/[^'"\n]+\.[cm]?js)['"]\s*,\s*import\.meta\.url/g;
  return [...new Set([...text.matchAll(imports), ...text.matchAll(urls)].map((match) => match[1]))];
}

export function validateModuleClosureSync(entries) {
  const targets = new Map(entries.filter((entry) => entry.sourcePath)
    .map((entry) => [path.resolve(entry.targetPath), path.resolve(entry.sourcePath)]));
  for (const entry of entries) {
    if (!entry.sourcePath || !/\.[cm]?js$/.test(entry.sourcePath)) continue;
    const text = fs.readFileSync(entry.sourcePath, 'utf8');
    for (const dependency of relativeModuleDependencies(text)) {
      const source = path.resolve(path.dirname(entry.sourcePath), dependency);
      const target = path.resolve(path.dirname(entry.targetPath), dependency);
      if (targets.get(target) !== source) {
        throw new Error(`Runtime dependency missing or misrelocated: ${entry.sourcePath} -> ${dependency} (expected ${target})`);
      }
    }
  }
}

// Relocation preserves relative module topology. Missing declared dependencies
// are packaging errors, never an excuse to disable a runtime safety check.
export function copyModuleClosureSync(source, destination, visited = new Set()) {
  source = path.resolve(source);
  destination = path.resolve(destination);
  const key = `${source}\0${destination}`;
  if (visited.has(key)) return;
  visited.add(key);
  const bytes = fs.readFileSync(source);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, bytes);
  if (!/\.[cm]?js$/.test(source)) return;
  const text = bytes.toString('utf8');
  for (const dependency of relativeModuleDependencies(text)) {
    copyModuleClosureSync(path.resolve(path.dirname(source), dependency),
      path.resolve(path.dirname(destination), dependency), visited);
  }
}

export function copyRuntimeClosureSync(sourceDirectory, destinationDirectory) {
  const visited = new Set();
  for (const entry of fs.readdirSync(sourceDirectory, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    copyModuleClosureSync(path.join(sourceDirectory, entry.name), path.join(destinationDirectory, entry.name), visited);
  }
}
