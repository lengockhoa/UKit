"""Codex code generation - simple tasks using Codex-mini."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.conventions import get_conventions_for_language
from core.sanitizer import sanitize_error
from tools.common import call_llm_with_fallback, load_prompt_template, estimate_tokens, truncate_output


def codex_code(
    task: str,
    language: str,
    context: str = "",
    config: dict = None,
    prompts_dir: Path = None,
    conventions_dir: Path = None,
    factory: AIClientFactory = None,
    router: Router = None,
    tracker: TokenTracker = None,
) -> str:
    """Generate simple code using Codex for CRUD, boilerplate, utilities."""
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    if factory is None:
        factory = AIClientFactory(config)
    if router is None:
        router = Router(config)
    if tracker is None:
        tracker = TokenTracker()

    model_key = None
    try:
        model_key = router.route('codex_code')
        router.check_rate_limit(model_key)

        template = load_prompt_template(prompts_dir, 'codex_code')

        conventions = ""
        if conventions_dir:
            conventions = get_conventions_for_language(language, conventions_dir)
        if conventions:
            template = f"{template}\n\nPROJECT CONVENTIONS:\n{conventions}"

        user_prompt = f"Language: {language}\nTask: {task}\n"
        if context:
            user_prompt += f"\nContext:\n{context}\n"
        user_prompt += "\nGenerate clean, production-ready code only."

        response, actual_model = call_llm_with_fallback(
            factory=factory, router=router, model_key=model_key,
            system_prompt=template, user_prompt=user_prompt,
        )

        from tools.gpt_code import _clean_code_output
        cleaned = _clean_code_output(response, language)
        cleaned = truncate_output(cleaned, config['safety']['max_output_tokens'])

        tracker.track(
            tool='codex_code', model=actual_model, success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(cleaned)
        )
        return cleaned

    except TimeoutError:
        tracker.track('codex_code', model_key or 'unknown', False, error="timeout")
        return "[MCP_TIMEOUT] Code generation timed out. Implement manually."
    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('codex_code', model_key or 'unknown', False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Implement manually."
