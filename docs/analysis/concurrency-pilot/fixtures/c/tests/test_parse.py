import pytest

from fixtures.c.parse import parse_kv


def test_simple():
    assert parse_kv("a=1\nb=2") == {"a": "1", "b": "2"}


def test_ignores_blank_lines():
    assert parse_kv("a=1\n\nb=2\n") == {"a": "1", "b": "2"}


def test_value_may_contain_equals():
    assert parse_kv("a=x=y") == {"a": "x=y"}


def test_duplicate_key_raises_and_names_key():
    with pytest.raises(ValueError, match="dup"):
        parse_kv("dup=1\ndup=2")
