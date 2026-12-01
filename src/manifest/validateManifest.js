import path from 'node:path';

const VALID_ITEM_TYPES = new Set(['command', 'skill', 'agent', 'hook', 'config', 'link']);
const VALID_MERGE_STRATEGIES = new Set(['overwrite_with_backup', 'skip', 'append', 'prepend', 'merge_env_overwrite_with_backup', 'managed_template']);
const VALID_ITEM_LEVELS = new Set(['project', 'user']);

// Absolute on ANY host: path.isAbsolute is platform-bound, so a Windows drive/UNC
// path slipped through on POSIX (and a POSIX root through on win32).
function isAbsoluteAnyPlatform(rawPath) {
  return path.isAbsolute(rawPath) || /^[A-Za-z]:[\\/]/.test(rawPath) || /^[\\/]{2}/.test(rawPath) || rawPath.startsWith('\\');
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function containsPathTraversal(rawPath) {
  const normalized = path.posix.normalize(rawPath.replaceAll('\\', '/'));
  // Also check for bare '..' — path.posix.normalize('..') returns '..' (no
  // trailing slash), so the startsWith('../') check misses it.
  return normalized === '..' || normalized.startsWith('../') || normalized.includes('/../');
}

export function validateManifest(manifest) {
  const errors = [];

  if (!isPlainObject(manifest)) {
    return { valid: false, errors: ['Manifest root must be an object.'] };
  }

  if (typeof manifest.version !== 'number' && typeof manifest.version !== 'string') {
    errors.push('Manifest `version` must be a number or string.');
  }

  if (typeof manifest.name !== 'string' || manifest.name.trim() === '') {
    errors.push('Manifest `name` must be a non-empty string.');
  }

  if (manifest.level !== undefined && manifest.level !== 'user') {
    errors.push("Manifest `level` must be 'user' when provided.");
  }

  if (!Array.isArray(manifest.items) || manifest.items.length === 0) {
    errors.push('Manifest `items` must be a non-empty array.');
    return { valid: errors.length === 0, errors };
  }

  const seenIds = new Set();

  for (let index = 0; index < manifest.items.length; index += 1) {
    const item = manifest.items[index];
    const prefix = `items[${index}]`;

    if (!isPlainObject(item)) {
      errors.push(`${prefix} must be an object.`);
      continue;
    }

    if (typeof item.id !== 'string' || item.id.trim() === '') {
      errors.push(`${prefix}.id must be a non-empty string.`);
    } else if (seenIds.has(item.id)) {
      errors.push(`${prefix}.id must be unique. Duplicate: ${item.id}`);
    } else {
      seenIds.add(item.id);
    }

    if (!VALID_ITEM_TYPES.has(item.type)) {
      errors.push(`${prefix}.type must be one of: ${Array.from(VALID_ITEM_TYPES).join(', ')}`);
    }

    if (typeof item.sourceTemplate !== 'string' || item.sourceTemplate.trim() === '') {
      errors.push(`${prefix}.sourceTemplate must be a non-empty string.`);
    } else {
      if (isAbsoluteAnyPlatform(item.sourceTemplate)) {
        errors.push(`${prefix}.sourceTemplate must be a relative path.`);
      }

      if (containsPathTraversal(item.sourceTemplate)) {
        errors.push(`${prefix}.sourceTemplate must not contain path traversal segments.`);
      }
    }

    if (typeof item.targetPath !== 'string' || item.targetPath.trim() === '') {
      errors.push(`${prefix}.targetPath must be a non-empty string.`);
    } else {
      if (isAbsoluteAnyPlatform(item.targetPath)) {
        errors.push(`${prefix}.targetPath must be a relative path.`);
      }

      if (containsPathTraversal(item.targetPath)) {
        errors.push(`${prefix}.targetPath must not contain path traversal segments.`);
      }
    }

    if (item.type !== 'link' && !VALID_MERGE_STRATEGIES.has(item.mergeStrategy)) {
      errors.push(
        `${prefix}.mergeStrategy must be one of: ${Array.from(VALID_MERGE_STRATEGIES).join(', ')}`,
      );
    }

    if (item.managedChildStrategies !== undefined) {
      // CR-13: per-child strategies for a directory sourceTemplate. Keys are paths
      // RELATIVE to targetPath (never absolute, never escaping it) and every value
      // must be a real strategy — a typo like `managed_templet` must fail loudly
      // instead of silently behaving like the default (owner-preserving) strategy.
      if (!isPlainObject(item.managedChildStrategies)) {
        errors.push(`${prefix}.managedChildStrategies must be an object of relative child path → strategy.`);
      } else {
        for (const [childKey, strategy] of Object.entries(item.managedChildStrategies)) {
          const childPrefix = `${prefix}.managedChildStrategies["${childKey}"]`;
          if (childKey.trim() === '' || isAbsoluteAnyPlatform(childKey)) {
            errors.push(`${childPrefix} key must be a non-empty relative path.`);
          } else if (containsPathTraversal(childKey)) {
            errors.push(`${childPrefix} key must not contain path traversal segments.`);
          }
          if (!VALID_MERGE_STRATEGIES.has(strategy)) {
            errors.push(
              `${childPrefix} has invalid strategy '${String(strategy)}' — must be one of: ${Array.from(VALID_MERGE_STRATEGIES).join(', ')}`,
            );
          }
        }
      }
    }

    if (item.level !== undefined && !VALID_ITEM_LEVELS.has(item.level)) {
      errors.push(`${prefix}.level must be one of: ${Array.from(VALID_ITEM_LEVELS).join(', ')}`);
    }

    if (manifest.level === 'user' || item.level === 'user') {
      if (item.type === 'link') {
        errors.push(`${prefix}.type must not be 'link' for user-level items.`);
      }

      if (item.mergeStrategy !== 'skip') {
        errors.push(`${prefix}.mergeStrategy must be 'skip' for user-level items.`);
      }
    }

    if (typeof item.enabledByDefault !== 'boolean') {
      errors.push(`${prefix}.enabledByDefault must be a boolean.`);
    }

    if (item.requires !== undefined && !isStringArray(item.requires)) {
      errors.push(`${prefix}.requires must be an array of strings when provided.`);
    }

    if (item.variables !== undefined && !isStringArray(item.variables)) {
      errors.push(`${prefix}.variables must be an array of strings when provided.`);
    }

    if (item.packs !== undefined && !isStringArray(item.packs)) {
      errors.push(`${prefix}.packs must be an array of strings when provided.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
