"""Routing logic with image guard and rate limiting."""
import re
import time
from collections import defaultdict
from typing import Dict, Any, Optional


class Router:
    """Route tools to appropriate models with safety guards."""

    def __init__(self, config: Dict[str, Any]):
        """Initialize router with configuration."""
        self.config = config
        self.routing = config['routing']
        self.fallback = config.get('fallback', {})
        self.safety = config.get('safety', {})
        self._rate_limits = defaultdict(list)  # model_key -> list of timestamps

    def route(self, tool_name: str, complexity: Optional[str] = None) -> str:
        """
        Determine which model to use for a tool.

        Args:
            tool_name: Name of the tool (e.g., 'gpt_code', 'draft_sql')
            complexity: Optional complexity level for tools with multi-level routing

        Returns:
            Model key (e.g., 'gpt52', 'codex', 'glm')

        Raises:
            ValueError: If tool not found in routing config
        """
        if tool_name not in self.routing:
            raise ValueError(f"Tool {tool_name} not found in routing config")

        route = self.routing[tool_name]

        # Handle multi-level routing (e.g., batch_code, draft_sql)
        if isinstance(route, dict):
            if complexity and complexity in route:
                return route[complexity]
            # Default to first available or 'simple'
            return route.get('simple', list(route.values())[0])

        return route

    def get_fallback(self, model_key: str) -> Optional[str]:
        """
        Get fallback model for a given model.

        Args:
            model_key: Model that failed

        Returns:
            Fallback model key or None
        """
        return self.fallback.get(model_key)

    def check_image_guard(self, model_key: str, input_text: str) -> bool:
        """
        Check if input contains base64 images for models that don't support them.

        Args:
            model_key: Model to check
            input_text: Input text to check

        Returns:
            True if safe to proceed, False if blocked

        Raises:
            ValueError: If image detected for non-image model
        """
        if not self.safety.get('image_guard', True):
            return True

        # Check if model supports images
        model_config = self.config['models'].get(model_key, {})
        if model_config.get('supports_image', False):
            return True

        # Check for base64 image patterns
        base64_patterns = [
            r'data:image/[^;]+;base64,',
            r'iVBORw0KGgo',  # PNG header
            r'/9j/',  # JPEG header
        ]

        for pattern in base64_patterns:
            if re.search(pattern, input_text):
                raise ValueError(
                    f"[IMAGE_GUARD] Model {model_key} does not support images. "
                    "Do not send base64 image data to this model."
                )

        return True

    def check_rate_limit(self, model_key: str) -> bool:
        """
        Check if request would exceed rate limit.

        Args:
            model_key: Model to check

        Returns:
            True if within limit, False if exceeded

        Raises:
            ValueError: If rate limit exceeded
        """
        if not self.safety.get('rate_limit_per_minute'):
            return True

        limit = self.safety['rate_limit_per_minute']
        now = time.time()
        minute_ago = now - 60

        # Clean old timestamps
        self._rate_limits[model_key] = [
            ts for ts in self._rate_limits[model_key] if ts > minute_ago
        ]

        # Check limit
        if len(self._rate_limits[model_key]) >= limit:
            raise ValueError(
                f"[MCP_RATE_LIMIT] Model {model_key} rate limit exceeded "
                f"({limit}/minute). Implement manually."
            )

        # Record this request
        self._rate_limits[model_key].append(now)
        return True

    def estimate_complexity(self, task: str) -> str:
        """
        Estimate task complexity heuristically.

        Args:
            task: Task description

        Returns:
            'simple', 'medium', or 'complex'
        """
        task_lower = task.lower()
        word_count = len(task.split())

        # Keywords indicating complexity
        simple_keywords = ['select', 'insert', 'update', 'delete', 'crud', 'basic', 'list', 'get']
        complex_keywords = [
            'join', 'subquery', 'aggregate', 'window', 'recursive', 'trigger',
            'transaction', 'rollback', 'cte', 'pivot', 'lateral',
            'partition', 'materialized', 'concurren',
        ]

        simple_score = sum(1 for kw in simple_keywords if kw in task_lower)
        complex_score = sum(1 for kw in complex_keywords if kw in task_lower)

        # Count entity references (table-like words: nouns after "from", "join", "table")
        entity_patterns = re.findall(r'\b(?:from|join|table|into)\s+(\w+)', task_lower)
        entity_count = len(set(entity_patterns))

        # Conditional logic indicators
        has_conditionals = any(kw in task_lower for kw in [
            'if ', 'when ', 'case ', 'conditional', 'depending on',
            'multiple conditions', 'dynamic',
        ])

        # Score-based decision
        if complex_score >= 2 or entity_count >= 4 or (complex_score >= 1 and has_conditionals):
            return 'complex'
        elif complex_score == 1 or entity_count >= 2 or word_count > 40 or has_conditionals:
            return 'medium'
        elif simple_score > 0 or word_count < 15:
            return 'simple'
        else:
            return 'medium'
