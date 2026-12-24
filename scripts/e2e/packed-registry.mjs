#!/usr/bin/env node
// Repo-only: the real update and first install of a package that is not on npm yet, on any platform.
//
// A small registry on 127.0.0.1 answers for @ngockhoale/ukit only: the public registry's own document with the packed
// file added as `latest`. Older versions keep their public tarball address, and every other package comes from the
// public registry, so the predecessor and the dependencies are the genuine ones. Then the ordinary consumer script
// runs against it in child processes.
//
//   node scripts/e2e/packed-registry.mjs --package=<file.tgz> -- node scripts/e2e/registry-consumer.mjs --from=5.2.84
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = '@ngockhoale/ukit';
const PUBLIC = 'https://registry.npmjs.org';

/** The package document a client sees once `file` is published: everything already public, plus this version as latest. */
export function withPacked(doc, manifest, buf, base) {
  const { version } = manifest;
  if (doc.versions?.[version]) throw new Error(`${version} is already published: use registry-consumer.mjs directly`);
  const dist = {
    tarball: `${base}/${PKG}/-/ukit-${version}.tgz`,
    integrity: `sha512-${crypto.createHash('sha512').update(buf).digest('base64')}`,
    shasum: crypto.createHash('sha1').update(buf).digest('hex'),
  };
  return { ...doc, 'dist-tags': { ...doc['dist-tags'], latest: version }, versions: { ...doc.versions, [version]: { ...manifest, _id: `${PKG}@${version}`, dist } } };
}

/** A consumer has no Rust compiler: the folders that hold one leave the search path. */
export const withoutRust = (list, has = (f) => fs.existsSync(f)) => list.split(path.delimiter)
  .filter((dir) => !['cargo', 'rustc', 'cargo.exe', 'rustc.exe'].some((name) => has(path.join(dir, name)))).join(path.delimiter);

export function serve(doc, file) {
  const buf = fs.readFileSync(file);
  // tar is started in the folder of the file: a Windows drive letter would be read as a host name.
  const tar = spawnSync('tar', ['-xzOf', path.basename(file), 'package/package.json'], { cwd: path.dirname(path.resolve(file)), encoding: 'utf8', timeout: 120000 });
  const manifest = JSON.parse(tar.stdout);
  const log = [];
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    log.push(`${req.method} ${url}`);
    const base = `http://127.0.0.1:${server.address().port}`;
    if (url === `/${PKG}/-/ukit-${manifest.version}.tgz`) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.end(buf); return; }
    if (url === `/${PKG}`) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(withPacked(doc, manifest, buf, base))); return; }
    res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}');
  });
  withPacked(doc, manifest, buf, ''); // refuses a published version before anything starts
  return new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve({ server, log, version: manifest.version, url: `http://127.0.0.1:${server.address().port}/` })); });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv.find((a) => a.startsWith('--package='))?.slice(10);
  const at = process.argv.indexOf('--');
  if (!file || at < 0 || !process.argv[at + 1]) { console.error('usage: packed-registry.mjs --package=<file.tgz> -- <command> [args]'); process.exit(2); }
  const doc = await (await fetch(`${PUBLIC}/${PKG.replace('/', '%2f')}`, { signal: AbortSignal.timeout(60000) })).json();
  const reg = await serve(doc, file);
  console.log(`local registry ${reg.url} serves ${PKG}@${reg.version} from ${path.basename(file)}`);
  const [cmd, ...args] = process.argv.slice(at + 1);
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^path$/i.test(k)) env[k] = withoutRust(env[k]);
  const child = spawn(cmd === 'node' ? process.execPath : cmd, [...args, `--registry=${reg.url}`], { stdio: 'inherit', env, timeout: 30 * 60_000 });
  child.on('error', (e) => { console.error(e.message); process.exit(1); });
  child.on('close', (code) => {
    const sent = reg.log.filter((l) => l.endsWith('.tgz')).length;
    console.log(`the packed file was downloaded ${sent} time(s)`);
    reg.server.close(); reg.server.closeAllConnections?.();
    process.exit(code === 0 && sent > 0 ? 0 : code || 1);
  });
}
