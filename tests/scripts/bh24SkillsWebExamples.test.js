// The webapp-testing examples save where a user machine can write (bug hunt 24).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/webapp-testing/examples');

describe('webapp-testing examples', () => {
  it.each(['console_logging.py', 'static_html_automation.py'])('%s writes under the temp folder, not a /mnt sandbox path', (name) => {
    const source = fs.readFileSync(path.join(EXAMPLES, name), 'utf8');
    expect(source).not.toContain('/mnt/');
    expect(source).toContain('tempfile.gettempdir()');
  });
});
