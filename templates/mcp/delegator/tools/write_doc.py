"""Write documentation - using GLM-4.7."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.sanitizer import sanitize_error
from tools.common import call_llm_with_fallback, load_prompt_template, estimate_tokens, truncate_output


def write_doc(
    doc_type: str,
    content_brief: str,
    language: str = "en",
    config: dict = None,
    prompts_dir: Path = None,
    factory: AIClientFactory = None,
    router: Router = None,
    tracker: TokenTracker = None,
) -> str:
    """Generate documentation using GLM-4.7 (TEXT ONLY)."""
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    valid_types = ['readme', 'api_doc', 'tech_spec', 'changelog']
    if doc_type not in valid_types:
        return f"[MCP_ERROR] Invalid doc_type. Use: {', '.join(valid_types)}"

    valid_languages = ['en', 'vi']
    if language not in valid_languages:
        return f"[MCP_ERROR] Invalid language. Use: {', '.join(valid_languages)}"

    if factory is None:
        factory = AIClientFactory(config)
    if router is None:
        router = Router(config)
    if tracker is None:
        tracker = TokenTracker()

    model_key = None
    try:
        model_key = router.route('write_doc')
        router.check_image_guard(model_key, content_brief)
        router.check_rate_limit(model_key)

        template = load_prompt_template(prompts_dir, 'write_doc')
        template = f"{template}\n\nDocument Type: {doc_type.upper()}\nLanguage: {language.upper()}"

        user_prompt = f"Content Brief:\n{content_brief}"

        response, actual_model = call_llm_with_fallback(
            factory=factory, router=router, model_key=model_key,
            system_prompt=template, user_prompt=user_prompt,
        )

        response = truncate_output(response, config['safety']['max_output_tokens'])

        tracker.track(
            tool='write_doc', model=actual_model, success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )
        return response

    except TimeoutError:
        tracker.track('write_doc', model_key or 'unknown', False, error="timeout")
        return "[MCP_TIMEOUT] Doc generation timed out. Write manually."
    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('write_doc', model_key or 'unknown', False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Write manually."
