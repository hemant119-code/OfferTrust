import hashlib
import os
from pathlib import Path

DEMO = os.getenv("OFFERTRUST_DEMO") == "1"
PUBLIC_URL = os.getenv("OFFERTRUST_PUBLIC_URL", "http://localhost:3000").rstrip("/")
DB = os.getenv("OFFERTRUST_DB", "sqlite:///offertrust.sqlite3")
REDIS = os.getenv("OFFERTRUST_REDIS")
CLAMAV = os.getenv("OFFERTRUST_CLAMAV")
SMTP = os.getenv("OFFERTRUST_SMTP")
SMTP_PORT = int(os.getenv("OFFERTRUST_SMTP_PORT", "1025"))
S3_ENDPOINT = os.getenv("OFFERTRUST_S3_ENDPOINT")
S3_BUCKET = os.getenv("OFFERTRUST_S3_BUCKET", "offertrust")
OBJECTS = Path(os.getenv("OFFERTRUST_OBJECTS", ".offertrust/objects"))
LIMIT_BYTES = 15 * 1024 * 1024

def master_key() -> bytes:
    value = os.getenv("OFFERTRUST_MASTER_KEY")
    if value:
        result = bytes.fromhex(value)
        if len(result) != 32:
            raise ValueError("Master key must be 32 bytes encoded as hex")
        return result
    if DEMO:
        return hashlib.sha256(b"OfferTrust fictional development data only").digest()
    raise RuntimeError("OFFERTRUST_MASTER_KEY is required")

def validate() -> None:
    master_key()
    if not DEMO and (not PUBLIC_URL.startswith("https://") or not all(
        (REDIS, CLAMAV, SMTP, S3_ENDPOINT, DB.startswith("postgresql"))
    )):
        raise RuntimeError("Configure HTTPS, PostgreSQL, Redis, ClamAV, SMTP and object storage")
