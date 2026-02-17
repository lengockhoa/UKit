# MCP Conventions

These convention files are automatically injected into AI model prompts when generating code. This ensures all generated code follows project standards.

## Files

- **sql.txt**: PostgreSQL conventions (data types, naming, function patterns)
- **typescript.txt**: TypeScript/JavaScript conventions (types, exports, style)
- **backend.txt**: Backend API conventions (REST design, validation, structure)
- **frontend.txt**: Frontend conventions (components, state, accessibility)

## Usage

The MCP server automatically:
1. Reads the appropriate convention file based on the `language` parameter
2. Injects it into the system prompt
3. The AI model generates code following these conventions

## Updating Conventions

When project conventions change:
1. Update the relevant `.txt` file
2. No code changes needed - conventions are read from files dynamically
3. Next MCP call will use updated conventions

## Adding New Conventions

To add conventions for a new language/framework:
1. Create `{language}.txt` in this directory
2. Add mapping in `core/conventions.py` (language_map)
3. Follow existing file format
