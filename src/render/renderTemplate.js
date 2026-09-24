const TOKEN_PATTERN = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

function flattenObject(input, prefix = '', output = Object.create(null)) {
  if (input === null || input === undefined) {
    return output;
  }

  if (typeof input !== 'object' || Array.isArray(input)) {
    output[prefix] = input;
    return output;
  }

  for (const [key, value] of Object.entries(input)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      flattenObject(value, nextKey, output);
    } else {
      output[nextKey] = value;
    }
  }

  return output;
}

export function renderTemplateString(templateString, variables) {
  const flattened = flattenObject(variables);

  return templateString.replace(TOKEN_PATTERN, (fullMatch, token) => {
    if (!(token in flattened)) {
      return fullMatch;
    }

    const value = flattened[token];
    if (value === undefined || value === null) {
      return '';
    }

    if (typeof value === 'boolean') {
      return value ? 'true' : 'false';
    }

    return String(value);
  });
}
