"""MCP health check - verify all models are accessible."""
import time
from typing import Dict, Any
from pathlib import Path
import sys

# Add parent directory to path for imports
sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.sanitizer import sanitize_error


def mcp_health(config: Dict[str, Any]) -> str:
    """
    Check health status of all configured models.

    Returns:
        JSON-formatted status report
    """
    factory = AIClientFactory(config)
    results = {}

    for model_key in config['models'].keys():
        try:
            start_time = time.time()

            # Simple test call
            client = factory.get_client(model_key)
            model_name = factory.get_model_name(model_key)

            response = client.chat.completions.create(
                model=model_name,
                messages=[{"role": "user", "content": "test"}],
                max_tokens=5,
                timeout=10,
            )

            latency_ms = int((time.time() - start_time) * 1000)

            results[model_key] = {
                "status": "ok",
                "latency_ms": latency_ms
            }

        except Exception as e:
            results[model_key] = {
                "status": "error",
                "error": sanitize_error(e)
            }

    # Format as readable string
    output = "MCP Health Status:\n"
    for model_key, status in results.items():
        if status["status"] == "ok":
            output += f"  {model_key}: ✓ ({status['latency_ms']}ms)\n"
        else:
            output += f"  {model_key}: ✗ ({status.get('error', 'unknown error')})\n"

    all_ok = all(s["status"] == "ok" for s in results.values())
    if all_ok:
        output += "\nAll models operational."
    else:
        output += "\nSome models unavailable. Claude will implement manually if needed."

    return output
