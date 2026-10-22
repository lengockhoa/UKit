import copy

from fixtures.d.merge import merge


def test_nested_dict_merge():
    a = {"x": {"p": 1, "q": 2}}
    b = {"x": {"q": 3}}
    assert merge(a, b) == {"x": {"p": 1, "q": 3}}


def test_list_is_replaced_not_concatenated():
    assert merge({"l": [1, 2]}, {"l": [3]}) == {"l": [3]}


def test_inputs_not_mutated():
    a = {"x": {"p": 1}}
    b = {"x": {"q": 2}}
    a0, b0 = copy.deepcopy(a), copy.deepcopy(b)
    merge(a, b)
    assert a == a0 and b == b0
