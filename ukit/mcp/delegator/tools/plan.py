"""Plan tool - generates implementation plans using GLM-4.7."""
from pathlib import Path
import sys
import re

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.sanitizer import sanitize_error
from tools.common import call_llm_with_fallback, load_prompt_template, estimate_tokens, truncate_output


def plan(
    task: str,
    context: str = "",
    constraints: str = "",
    config: dict = None,
    prompts_dir: Path = None,
    factory: AIClientFactory = None,
    router: Router = None,
    tracker: TokenTracker = None,
) -> str:
    """
    Generate implementation plan for a task.

    Model: GLM-4.7 (TEXT ONLY - no images)
    """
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
        # Route to model
        model_key = router.route('plan')

        # Image guard check
        router.check_image_guard(model_key, context)
        router.check_rate_limit(model_key)

        # Load prompt template
        template = load_prompt_template(prompts_dir, 'plan')

        # Build user prompt
        user_prompt = f"Task: {task}\n"
        if context:
            user_prompt += f"\nContext: {context}\n"
        if constraints:
            user_prompt += f"\nConstraints: {constraints}\n"

        # Call with automatic fallback
        response, actual_model = call_llm_with_fallback(
            factory=factory,
            router=router,
            model_key=model_key,
            system_prompt=template,
            user_prompt=user_prompt,
        )

        # Validate format
        is_valid = _validate_plan_format(response)

        if not is_valid:
            # Retry once
            retry_prompt = (
                f"{user_prompt}\n\n"
                "CRITICAL: Output format invalid. Must have:\n"
                "- '# Implementation Plan:' header\n"
                "- '## Task N:' sections\n"
                "- 'Files:', 'Steps:', 'Verification:' in each task\n"
            )

            response, actual_model = call_llm_with_fallback(
                factory=factory,
                router=router,
                model_key=model_key,
                system_prompt=template,
                user_prompt=retry_prompt,
            )

            is_valid = _validate_plan_format(response)

            if not is_valid:
                response = (
                    "[PLAN_FORMAT_WARNING] Format may not match executing-plans expectations.\n\n"
                    + response
                )

        # Truncate if needed
        response = truncate_output(response, config['safety']['max_output_tokens'])

        # Track success
        tracker.track(
            tool='plan',
            model=actual_model,
            success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )

        return response

    except TimeoutError:
        tracker.track('plan', model_key or 'unknown', False, error="timeout")
        return "[MCP_TIMEOUT] Plan timed out. Implement manually."

    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('plan', model_key or 'unknown', False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Implement manually."


def _validate_plan_format(plan: str) -> bool:
    """Check if plan matches executing-plans format."""
    required_patterns = [
        r'# Implementation Plan:',
        r'## Task \d+:',
        r'- Files:',
        r'- Steps:',
        r'- Verification:',
    ]

    return all(re.search(pattern, plan) for pattern in required_patterns)
