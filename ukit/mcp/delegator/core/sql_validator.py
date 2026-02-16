"""SQL validator - checks generated SQL against project conventions."""
import re
from typing import Dict, List


# Banned SQL types that should never appear
BANNED_SQL_TYPES = [
    "INTEGER", "BIGINT", "SMALLINT", "SERIAL", "BIGSERIAL",
    "TEXT", "JSON", "JSONB", "UUID", "DATE", "TIMESTAMP",
]


def validate_sql(sql: str) -> Dict[str, any]:
    """
    Validate SQL query against project conventions.

    Args:
        sql: SQL query string to validate

    Returns:
        Dictionary with 'valid' (bool) and 'warnings' (list of strings)
    """
    warnings = []
    sql_upper = sql.upper()

    # Check for banned data types
    for banned in BANNED_SQL_TYPES:
        # Use word boundary to avoid false positives
        pattern = rf'\b{banned}\b'
        matches = re.finditer(pattern, sql_upper)

        for match in matches:
            # Exclude false positives
            context = sql_upper[max(0, match.start()-20):min(len(sql_upper), match.end()+20)]

            # Skip if it's part of a column name like "updated_date"
            if banned == "DATE" and ("UPDATED" in context or "CREATED" in context or "_DATE" in context):
                continue

            # Skip TIMESTAMP if it's part of a valid timestamp string conversion
            if banned == "TIMESTAMP" and "TO_TIMESTAMP" in context:
                continue

            warnings.append(
                f"BANNED TYPE '{banned}' found. Use VARCHAR/NUMERIC/BOOLEAN only."
            )
            break  # Only warn once per type

    # Check for RETURNS TABLE pattern
    if re.search(r'RETURNS\s+TABLE\s*\(', sql_upper):
        warnings.append(
            "RETURNS TABLE found. Use 'RETURNS SETOF view_name' instead."
        )

    # Check for missing DROP FUNCTION IF EXISTS
    if 'CREATE FUNCTION' in sql_upper and 'DROP FUNCTION IF EXISTS' not in sql_upper:
        warnings.append(
            "Missing 'DROP FUNCTION IF EXISTS' before CREATE FUNCTION."
        )

    # Check for proper primary key naming (heuristic)
    # Looking for id_<table> pattern
    if 'PRIMARY KEY' in sql_upper:
        # This is a heuristic check - may need refinement
        if not re.search(r'id_\w+\s+VARCHAR', sql_upper):
            warnings.append(
                "Primary key should follow 'id_<table>' naming pattern with VARCHAR type."
            )

    return {
        "valid": len(warnings) == 0,
        "warnings": warnings
    }


def format_validation_output(sql: str, validation: Dict[str, any]) -> str:
    """
    Format SQL with validation warnings for output.

    Args:
        sql: The SQL query
        validation: Validation result from validate_sql()

    Returns:
        Formatted string with warnings (if any) and SQL
    """
    if validation["valid"]:
        return sql

    output = "[SQL_VALIDATION_WARNING]\n"
    for warning in validation["warnings"]:
        output += f"- {warning}\n"

    output += "\nSQL (review carefully before using):\n"
    output += sql

    return output
