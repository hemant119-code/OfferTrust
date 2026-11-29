import base64
import hashlib
import hmac
import secrets
import smtplib
from email.message import EmailMessage

import rfc8785
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import HTTPException, Request
from redis import Redis

from . import config


def canonical(value) -> bytes:
    return rfc8785.dumps(value)


def sha(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def b64(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode()


def unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def seal(data: bytes, label: str) -> bytes:
    nonce = secrets.token_bytes(12)
    return nonce + AESGCM(config.master_key()).encrypt(nonce, data, label.encode())


def unseal(data: bytes, label: str) -> bytes:
    return AESGCM(config.master_key()).decrypt(data[:12], data[12:], label.encode())


def random_token() -> str:
    return secrets.token_urlsafe(32)


def send_mail(to: str, subject: str, body: str) -> None:
    if not config.SMTP:
        if config.DEMO:
            return
        raise RuntimeError("SMTP unavailable")
    message = EmailMessage()
    message["From"] = "OfferTrust <notifications@offertrust.test>"
    message["To"] = to
    message["Subject"] = subject
    message.set_content(body)
    with smtplib.SMTP(config.SMTP, config.SMTP_PORT, timeout=5) as client:
        client.send_message(message)


def rate(request: Request, action: str, limit: int, window: int = 3600) -> None:
    if not config.REDIS:
        return
    from .db import now

    ip = request.client.host if request.client else "unknown"
    address = hmac.new(config.master_key(), (now().date().isoformat() + ip).encode(), "sha256").hexdigest()
    client = Redis.from_url(config.REDIS)
    hits = client.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
        1, f"offertrust:limit:{action}:{address}", window,
    )
    if hits > limit:
        raise HTTPException(429, "Too many requests. Try again later.")
