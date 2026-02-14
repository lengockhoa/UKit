# Model Provider Compatibility

UKit provider readiness for this project:

- Claude provider configured: {{providers.claude}}
- OpenAI provider configured: {{providers.openai}}
- Gemini provider configured: {{providers.gemini}}
- All providers configured: {{providers.allSupported}}

## Expected Environment Keys
- Claude: `ANTHROPIC_API_KEY` (or `CLAUDE_API_KEY`)
- OpenAI: `OPENAI_API_KEY`
- Gemini: `GEMINI_API_KEY` (or `GOOGLE_API_KEY`)

If any provider is `false`, add keys in `.env` and rerun `install_ukit doctor`.
