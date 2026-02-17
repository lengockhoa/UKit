"""Validate plan tool - checks plan quality using GPT-5.2."""
from pathlib import Path
import sys
import json

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.sanitizer import sanitize_error
from tools.common import call_llm, load_prompt_template, estimate_tokens


def validate_plan(
    plan: str,
    original_task: str,
    config: dict = None,
    prompts_dir: Path = None
) -> str:
    """
    Validate implementation plan quality.

    Model: GPT-5.2
    Use: Only for plans with > 3 tasks

    Args:
        plan: Plan to validate
        original_task: Original task description

    Returns:
        JSON: {valid: bool, issues: list, improved_plan: str}
    """
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    tracker = TokenTracker()
    factory = AIClientFactory(config)
    router = Router(config)
    model_key = 'unknown'

    try:
        # Route to model
        model_key = router.route('validate_plan')
        router.check_rate_limit(model_key)

        # Load prompt template
        template = load_prompt_template(prompts_dir, 'validate_plan')

        # Build user prompt
        user_prompt = (
            f"Original Task:\n{original_task}\n\n"
            f"Plan to Validate:\n{plan}\n\n"
            "Provide validation result in JSON format:\n"
            "{\"valid\": true/false, \"issues\": [...], \"improved_plan\": \"...\"}"
        )

        # Get client and call
        client = factory.get_client(model_key)
        model_name = factory.get_model_name(model_key)
        max_tokens = factory.get_max_tokens(model_key)
        timeout = factory.get_timeout(model_key)

        response = call_llm(
            client=client,
            model=model_name,
            system_prompt=template,
            user_prompt=user_prompt,
            max_tokens=max_tokens,
            timeout=timeout
        )

        # Try to parse JSON
        try:
            # Extract JSON if wrapped in markdown code blocks
            if '```json' in response:
                json_start = response.find('```json') + 7
                json_end = response.find('```', json_start)
                json_str = response[json_start:json_end].strip()
            elif '```' in response:
                json_start = response.find('```') + 3
                json_end = response.find('```', json_start)
                json_str = response[json_start:json_end].strip()
            else:
                json_str = response.strip()

            result = json.loads(json_str)

            # Format output
            output = ""
            if result.get("valid"):
                output = "Plan validation: PASS\n"
            else:
                output = "Plan validation: ISSUES FOUND\n"
                for issue in result.get("issues", []):
                    output += f"  - {issue}\n"

                if result.get("improved_plan"):
                    output += f"\nImproved Plan:\n{result['improved_plan']}\n"

            tracker.track(
                tool='validate_plan',
                model=model_key,
                success=True,
                input_tokens=estimate_tokens(template + user_prompt),
                output_tokens=estimate_tokens(response)
            )

            return output

        except json.JSONDecodeError:
            # Return raw response if JSON parsing fails
            return f"[VALIDATION_RESULT]\n{response}"

    except TimeoutError:
        tracker.track('validate_plan', model_key, False, error="timeout")
        return "[MCP_TIMEOUT] Validation timed out. Proceed with plan as-is."

    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('validate_plan', model_key, False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Proceed with plan as-is."
