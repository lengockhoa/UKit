"""Write documentation - using GLM-4.7 (TEXT ONLY)."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.sanitizer import sanitize_error
from tools.common import call_llm, load_prompt_template, estimate_tokens, truncate_output


def write_doc(
    doc_type: str,
    content_brief: str,
    language: str = "en",
    config: dict = None,
    prompts_dir: Path = None
) -> str:
    """
    Generate documentation using GLM-4.7.

    Model: GLM-4.7 (TEXT ONLY - no images)

    Args:
        doc_type: readme | api_doc | tech_spec | changelog
        content_brief: Brief content description (TEXT ONLY)
        language: vi | en (default: en)

    Returns:
        Formatted documentation
    """
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    valid_doc_types = ['readme', 'api_doc', 'tech_spec', 'changelog']
    if doc_type not in valid_doc_types:
        return f"[MCP_ERROR] Invalid doc_type. Use: {', '.join(valid_doc_types)}"

    tracker = TokenTracker()
    factory = AIClientFactory(config)
    router = Router(config)
    model_key = 'unknown'

    try:
        # Route to model
        model_key = router.route('write_doc')

        # Image guard check (GLM doesn't support images)
        router.check_image_guard(model_key, content_brief)
        router.check_rate_limit(model_key)

        # Load prompt template
        template = load_prompt_template(prompts_dir, 'write_doc')

        # Add doc type specific instructions
        doc_type_instructions = {
            'readme': "Create a comprehensive README with: overview, installation, usage, examples, API reference if applicable.",
            'api_doc': "Document API endpoints with: route, method, parameters, request/response examples, error codes.",
            'tech_spec': "Write technical specification with: architecture, components, data flow, interfaces, constraints.",
            'changelog': "Format as changelog with: version, date, Added/Changed/Fixed/Removed sections."
        }

        template = f"{template}\n\nDoc Type: {doc_type.upper()}\n{doc_type_instructions[doc_type]}"

        if language == 'vi':
            template += "\n\nIMPORTANT: Write the documentation in Vietnamese."

        # Build user prompt
        user_prompt = f"Content Brief:\n{content_brief}\n"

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
            tool='write_doc',
            model=model_key,
            success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )

        return response

    except TimeoutError:
        tracker.track('write_doc', model_key, False, error="timeout")
        return "[MCP_TIMEOUT] Documentation generation timed out. Write manually."

    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('write_doc', model_key, False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Write manually."
