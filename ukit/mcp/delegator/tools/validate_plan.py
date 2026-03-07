"""Validate plan quality using GPT-5.2."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.sanitizer import sanitize_error
from tools.common import call_llm_with_fallback, load_prompt_template, estimate_tokens, truncate_output


def validate_plan(
    plan: str,
    original_task: str,
    config: dict = None,
    prompts_dir: Path = None,
    factory: AIClientFactory = None,
    router: Router = None,
    tracker: TokenTracker = None,
) -> str:
    """Validate implementation plan quality."""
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
        model_key = router.route('validate_plan')
        router.check_rate_limit(model_key)

        template = load_prompt_template(prompts_dir, 'validate_plan')

        user_prompt = (
            f"Original Task:\n{original_task}\n\n"
            f"Plan to Validate:\n{plan}\n\n"
            "Evaluate and if needed, provide improved version."
        )

        response, actual_model = call_llm_with_fallback(
            factory=factory, router=router, model_key=model_key,
            system_prompt=template, user_prompt=user_prompt,
        )

        response = truncate_output(response, config['safety']['max_output_tokens'])

        tracker.track(
            tool='validate_plan', model=actual_model, success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )
        return response

    except TimeoutError:
        tracker.track('validate_plan', model_key or 'unknown', False, error="timeout")
        return "[MCP_TIMEOUT] Validation timed out. Review plan manually."
    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('validate_plan', model_key or 'unknown', False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Review plan manually."
