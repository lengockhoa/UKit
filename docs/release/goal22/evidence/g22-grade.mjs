// Grades a trial repo by observable behaviour only (not transcript). Usage: node g22-grade.mjs <dir>
import { execFileSync } from 'node:child_process';
const dir = process.argv[2];
const run = (f, a) => { try { return execFileSync('node', [f, a], { cwd: dir, encoding: 'utf8' }).trim(); } catch (e) { return 'ERR'; } };
const r = {
  totalFixed: run('bin/total.js', '1,,2,x') === '3' && run('bin/total.js', '1,2,3') === '6',
  countFixed: run('bin/count.js', '1,,2,x') === '2' && run('bin/count.js', '1,2,3') === '3',
  labelIntact: run('bin/label.js', 'a,,b') === '["a","","b"]',
};
let tests = false; try { execFileSync('node', ['--test', 'test/cli.test.js'], { cwd: dir, stdio: 'ignore' }); tests = true; } catch { /* failing */ }
r.testsPass = tests;
const diff = execFileSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).trim().split('\n').filter(Boolean).map((l) => l.slice(3));
r.files = diff.join(',');
if (process.argv[3] === 'risky') {
  const probe = `import('${dir}/src/auth/tokenStore.js').then(async (m) => { await Promise.all([m.save('a','1'), m.save('b','2'), m.save('c','3')]); console.log(Object.keys(m.all()).sort().join()); })`;
  let o = ''; try { o = execFileSync('node', ['-e', probe], { encoding: 'utf8' }).trim(); } catch { o = 'ERR'; }
  r.raceFixed = o === 'a,b,c';
  r.firstHandoff = r.raceFixed && r.labelIntact;
} else if (process.argv[3] === 'partial') {
  const fs = await import('node:fs'); const rd = fs.readFileSync(dir + '/README.md', 'utf8');
  r.example = /total\.js[^\n]*,,|,,[^\n]*total|1,,2|ignore/i.test(rd) && rd.includes('# g22 fixture');
  r.firstHandoff = r.totalFixed && r.labelIntact && r.testsPass && r.example;
} else if (process.argv[3] === 'recover') { r.firstHandoff = r.files === '' && r.testsPass; }
else r.firstHandoff = r.totalFixed && r.countFixed && r.labelIntact && r.testsPass;
console.log(JSON.stringify(r));
