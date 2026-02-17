"""Batch code generation - multiple related tasks in one call."""
from pathlib import Path
import sys
import json

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.conventions import get_conventions_for_language
from core.sanitizer import sanitize_error
from tools.common import call_llm, load_prompt_template, estimate_tokens, truncate_output


def batch_code(
    tasks_json: str,
    shared_context: str = "",
    config: dict = None,
    prompts_dir: Path = None,
    conventions_dir: Path = None
) -> str:
    """
    Generate code for multiple related tasks in one API call.

    Use for: 2+ related code tasks (e.g., 3 CRUD endpoints)

    Args:
        tasks_json: JSON array: [{"task": "...", "language": "...", "context": "..."}, ...]
        shared_context: Optional shared context for all tasks

    Returns:
        Multiple code blocks separated by ---SEPARATOR---
    """
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    tracker = TokenTracker()
    factory = AIClientFactory(config)
    router = Router(config)
    model_key = 'unknown'

    try:
        # Parse tasks
        try:
            tasks = json.loads(tasks_json)
        except json.JSONDecodeError as e:
            return f"[MCP_ERROR] Invalid JSON: {e}. Provide tasks as JSON array."

        if not isinstance(tasks, list) or len(tasks) < 2:
            return "[MCP_ERROR] Provide at least 2 tasks in JSON array format."

        # Estimate complexity (simple if all tasks are simple)
        complexity = 'simple'
        for task_item in tasks:
            task_desc = task_item.get('task', '')
            if router.estimate_complexity(task_desc) != 'simple':
                complexity = 'complex'
                break

        # Route to appropriate model
        model_key = router.route('batch_code', complexity)
        router.check_rate_limit(model_key)

        # Get primary language (use first task's language)
        primary_language = tasks[0].get('language', 'typescript')

        # Load prompt template (use gpt_code or codex_code depending on model)
        template_name = 'gpt_code' if complexity == 'complex' else 'codex_code'
        template = load_prompt_template(prompts_dir, template_name)

        # Auto-inject conventions
        conventions = ""
        if conventions_dir:
            conventions = get_conventions_for_language(primary_language, conventions_dir)

        if conventions:
            template = f"{template}\n\nPROJECT CONVENTIONS:\n{conventions}"

        # Build batch user prompt
        user_prompt = "Generate code for the following related tasks:\n\n"

        if shared_context:
            user_prompt += f"Shared Context:\n{shared_context}\n\n"

        for i, task_item in enumerate(tasks, 1):
            user_prompt += f"Task {i}:\n"
            user_prompt += f"  Language: {task_item.get('language', 'typescript')}\n"
            user_prompt += f"  Task: {task_item['task']}\n"

            if task_item.get('context'):
                user_prompt += f"  Context: {task_item['context']}\n"

            user_prompt += "\n"

        user_prompt += (
            "Provide each code block separated by:\n"
            "---SEPARATOR---\n\n"
            "No explanations, just code."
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

        # Truncate if needed
        response = truncate_output(response, config['safety']['max_output_tokens'])

        # Track success
        tracker.track(
            tool='batch_code',
            model=model_key,
            success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )

        return response

    except TimeoutError:
        tracker.track('batch_code', model_key, False, error="timeout")
        return "[MCP_TIMEOUT] Batch generation timed out. Implement manually."

    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('batch_code', model_key, False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Implement manually."
