import { describe, it, expect } from 'vitest';
import { renderTemplateString } from '../../src/render/renderTemplate.js';

describe('renderTemplateString', () => {
  it('replaces simple tokens', () => {
    const result = renderTemplateString('Hello {{name}}!', { name: 'UKit' });
    expect(result).toBe('Hello UKit!');
  });

  it('replaces dotted tokens from nested objects', () => {
    const result = renderTemplateString('Project: {{project.name}}', {
      project: { name: 'MyApp' },
    });
    expect(result).toBe('Project: MyApp');
  });

  it('replaces multiple tokens', () => {
    const result = renderTemplateString('{{a}} and {{b}}', { a: 'X', b: 'Y' });
    expect(result).toBe('X and Y');
  });

  it('leaves unknown tokens intact', () => {
    const result = renderTemplateString('{{unknown}} stays', {});
    expect(result).toBe('{{unknown}} stays');
  });

  it('handles null values as empty string', () => {
    const result = renderTemplateString('val={{val}}', { val: null });
    expect(result).toBe('val=');
  });

  it('handles undefined values as empty string', () => {
    const result = renderTemplateString('val={{val}}', { val: undefined });
    expect(result).toBe('val=');
  });

  it('renders boolean true', () => {
    const result = renderTemplateString('{{flag}}', { flag: true });
    expect(result).toBe('true');
  });

  it('renders boolean false', () => {
    const result = renderTemplateString('{{flag}}', { flag: false });
    expect(result).toBe('false');
  });

  it('renders numbers', () => {
    const result = renderTemplateString('v{{version}}', { version: 42 });
    expect(result).toBe('v42');
  });

  it('handles whitespace around tokens', () => {
    const result = renderTemplateString('{{ name }}', { name: 'UKit' });
    expect(result).toBe('UKit');
  });

  it('handles deeply nested variables', () => {
    const result = renderTemplateString('{{a.b.c}}', {
      a: { b: { c: 'deep' } },
    });
    expect(result).toBe('deep');
  });

  it('returns original string when no tokens present', () => {
    const result = renderTemplateString('plain text', { name: 'UKit' });
    expect(result).toBe('plain text');
  });

  it('returns empty string for empty template', () => {
    const result = renderTemplateString('', { name: 'UKit' });
    expect(result).toBe('');
  });
});
