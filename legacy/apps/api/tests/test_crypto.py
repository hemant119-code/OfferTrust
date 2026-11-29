import rfc8785
from hypothesis import given
from hypothesis import strategies as st

from offertrust.db import session
from offertrust.security import sha
from offertrust.signing import commit_fields, commitment, new_key, sign, valid
from offertrust.transparency import consistency, proof, tree


@given(st.dictionaries(st.text(alphabet="abcdefgh123", max_size=8), st.integers(-10**8, 10**8), max_size=10))
def test_canonicalization_is_independent_of_insertion_order(data):
    assert rfc8785.dumps(data) == rfc8785.dumps(dict(reversed(list(data.items()))))


@given(st.integers(1, 10**9))
def test_signature_and_selective_commitment(amount):
    with session() as db:
        key = new_key(db)
        data, salts = commit_fields({"base": amount})
        signature = sign(key, data)
        assert valid(key, data, signature)
        assert not valid(key, {"base": "wrong"}, signature)
        assert data["base"] == commitment(salts["base"], amount)
        assert data["base"] != commitment(salts["base"], amount + 1)
        key.status = "retired"
        assert valid(key, data, signature)
        key.status = "revoked"
        assert not valid(key, data, signature)


def test_merkle_paths():
    leaves = [sha(bytes([0, value])) for value in range(7)]
    root = tree(leaves)
    assert proof(3, 7, root) == [leaves[2], root(0, 2), root(4, 3)]
    assert consistency(4, 7, root) == [root(4, 3)]
    assert consistency(7, 7, root) == []
