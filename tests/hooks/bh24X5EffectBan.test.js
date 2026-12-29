import { describe, expect, it } from 'vitest';
import { commandEffects } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';

const wrong = (commands, want) => commands.filter((command) => commandEffects(command).sort().join() !== want);

describe('what a launcher runs is read for a do-not-push/publish order', () => {
  it('reads the command string of -c and --call', () => {
    expect(wrong([
      'npm exec --call="npm publish"', 'npm x --call="npm publish"', 'npx -c "npm publish"', 'npx --call="npm publish"', 'npm exec -p npm --call="npm publish"',
    ], 'publish')).toEqual([]);
    expect(wrong(["npm exec --call='git push'", 'npx --call "git push origin main"'], 'push')).toEqual([]);
  });

  it('skips the package named with -p or --package', () => {
    expect(wrong([
      'npx -p lerna lerna publish', 'npx --package lerna lerna publish', 'npm exec -p lerna -- lerna publish', 'npm exec --package lerna lerna publish',
      'yarn dlx -p lerna lerna publish', 'npx -y -p @lerna/cli lerna publish', 'npx -p lerna@8 lerna publish from-git',
    ], 'publish')).toEqual([]);
  });

  it('leaves tests, listings and rehearsals alone', () => {
    expect(wrong([
      'npm exec --call="npm test"', 'npm exec --call="npm publish --dry-run"', 'npx -p lerna lerna list', 'npx -p typescript tsc', 'npx -p lerna lerna publish --dry-run',
    ], '')).toEqual([]);
  });
});

describe('the commands that interpreter code runs are read too', () => {
  it('reads -e, -c, eval, exec and a here-document program', () => {
    expect(wrong([
      `node -e "require('child_process').execSync('npm publish')"`,
      `python3 -c "import subprocess; subprocess.run(['npm','publish'])"`,
    ], 'publish')).toEqual([]);
    expect(wrong([
      `node -e "const q=/'/; require('child_process').execSync('git push')"`,
      `node -e "eval(\\"require('child_process').execSync('git push')\\")"`,
      `node -pe "require('child_process').execFileSync('git', ['push'])"`,
      `node <<'JS'\nrequire('child_process').execSync('git push')\nJS`,
      `python3 -c "import os; q=fr'x'; os.system('git push')"`,
      `python3 -c "exec('import os; os.system(\\'git push\\')')"`,
      `python3 - <<'PY'\nimport os\nos.system(f"git push {remote}")\nPY`,
    ], 'push')).toEqual([]);
  });

  it('allows code that only names the command', () => {
    expect(wrong([
      `python3 -c "print('npm publish')"`, `python3 -c 'print(f"run git push later")'`, `node -e "console.log('git push')"`,
      `node -e "// execSync('git push')\n1"`, `node -e "/execSync('git push')/.exec(s)"`,
      `python3 - <<'PY'\nprint(f"os.system('git push')")\nPY`, `cat > x.py <<'EOF'\nimport os\nos.system('git push')\nEOF`,
      `node build.js -e "require('child_process').execSync('git push')"`,
    ], '')).toEqual([]);
  });
});

describe('divisions and substitutions in interpreter code', () => {
  it('reads a call after a division and inside a template or f-string', () => {
    expect(wrong([
      `node <<'JS'\nlet i=1; const h = i++ / 2; require('child_process').execSync('git push'); h / 2\nJS`,
      `node <<'JS'\nconst p = {a:1}/2; require('child_process').execSync('git push'); 1/2\nJS`,
      "node <<'JS'\nconsole.log(`out ${require('child_process').execSync('git push')}`)\nJS",
      `python3 - <<'PY'\nimport os\nprint(f"{os.system('git push')}")\nPY`,
    ], 'push')).toEqual([]);
  });

  it('allows escaped substitutions', () => {
    expect(wrong([
      "node <<'JS'\nconsole.log(`run \\${execSync('git push')}`)\nJS",
      `python3 - <<'PY'\nprint(f"{{os.system('git push')}}")\nPY`,
    ], '')).toEqual([]);
  });
});
