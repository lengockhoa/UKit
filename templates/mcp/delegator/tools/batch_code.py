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
from tools.common import call_llm_with_fallback, load_prompt_template, estimate_tokens, truncate_output


def batch_code(
    tasks_json: str,
    shared_context: str = "",
    config: dict = None,
    prompts_dir: Path = None,
    conventions_dir: Path = None,
    factory: AIClientFactory = None,
    router: Router = None,
    tracker: TokenTracker = None,
) -> str:
    """Generate code for multiple related tasks in one API call."""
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
        try:
            tasks = json.loads(tasks_json)
        except json.JSONDecodeError as e:
            return f"[MCP_ERROR] Invalid JSON: {e}. Provide tasks as JSON array."

        if not isinstance(tasks, list) or len(tasks) < 2:
            return "[MCP_ERROR] Provide at least 2 tasks in JSON array format."

        complexity = 'simple'
        for task_item in tasks:
            task_desc = task_item.get('task', '')
            if router.estimate_complexity(task_desc) != 'simple':
                complexity = 'complex'
                break

        model_key = router.route('batch_code', complexity)
        router.check_rate_limit(model_key)

        primary_language = tasks[0].get('language', 'typescript')
        template_name = 'gpt_code' if complexity == 'complex' else 'codex_code'
        template = load_prompt_template(prompts_dir, template_name)

        conventions = ""
        if conventions_dir:
            conventions = get_conventions_for_language(primary_language, conventions_dir)
        if conventions:
            template = f"{template}\n\nPROJECT CONVENTIONS:\n{conventions}"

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

        user_prompt += "Provide each code block separated by:\n---SEPARATOR---\n\nNo explanations, just code."

        response, actual_model = call_llm_with_fallback(
            factory=factory, router=router, model_key=model_key,
            system_prompt=template, user_prompt=user_prompt,
        )

        response = truncate_output(response, config['safety']['max_output_tokens'])

        tracker.track(
            tool='batch_code', model=actual_model, success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )
        return response

    except TimeoutError:
        tracker.track('batch_code', model_key or 'unknown', False, error="timeout")
        return "[MCP_TIMEOUT] Batch generation timed out. Implement manually."
    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('batch_code', model_key or 'unknown', False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Implement manually."
