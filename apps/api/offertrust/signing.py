import hmac
import json
import secrets

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from sqlalchemy import select

from .db import uid
from .seal_models import Key
from .security import b64, canonical, seal, sha, unb64, unseal


def new_key(db, company_id=None):
    identifier = uid()
    signer = Ed25519PrivateKey.generate()
    row = Key(id=identifier, company_id=company_id, public=b64(signer.public_key().public_bytes_raw()),
              private=seal(signer.private_bytes_raw(), identifier), status="active")
    db.add(row)
    db.flush()
    return row


def active_key(db, company_id=None):
    row = db.scalar(select(Key).filter_by(company_id=company_id, status="active"))
    return row or new_key(db, company_id)


def public_jwk(row):
    return {"kty": "OKP", "crv": "Ed25519", "x": row.public, "kid": row.id, "status": row.status}


def protected(key_id):
    return b64(canonical({"alg": "Ed25519", "kid": key_id}))


def sign(row, data):
    header = protected(row.id)
    payload = b64(canonical(data))
    signer = Ed25519PrivateKey.from_private_bytes(unseal(row.private, row.id))
    return f"{header}..{b64(signer.sign(f'{header}.{payload}'.encode()))}"


def valid(row, data, signature):
    if not row or row.status == "revoked":
        return False
    try:
        header, detached, proof = signature.split(".")
        if detached or not hmac.compare_digest(header, protected(row.id)):
            return False
        Ed25519PublicKey.from_public_bytes(unb64(row.public)).verify(
            unb64(proof), f"{header}.{b64(canonical(data))}".encode()
        )
        return True
    except (InvalidSignature, ValueError):
        return False


def commit_fields(fields):
    salts = {field: b64(secrets.token_bytes(32)) for field in fields}
    return {field: commitment(salts[field], data) for field, data in fields.items()}, salts


def commitment(salt, value):
    return sha(unb64(salt) + canonical(value))


def private_data(offer):
    return json.loads(unseal(offer.private, offer.id))
