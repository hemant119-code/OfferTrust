import io
import os
import secrets
from functools import lru_cache
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from minio import Minio
from minio.error import S3Error

from . import config
from .security import seal, unseal


@lru_cache
def store():
    endpoint = urlsplit(config.S3_ENDPOINT)
    client = Minio(endpoint.netloc, access_key=os.environ["OFFERTRUST_S3_ACCESS"],
                   secret_key=os.environ["OFFERTRUST_S3_SECRET"], secure=endpoint.scheme == "https")
    if not client.bucket_exists(config.S3_BUCKET):
        try:
            client.make_bucket(config.S3_BUCKET)
        except S3Error as exc:
            if exc.code != "BucketAlreadyOwnedByYou":
                raise
    return client


def put(key, data):
    secret = AESGCM.generate_key(bit_length=256)
    nonce = secrets.token_bytes(12)
    encrypted = nonce + AESGCM(secret).encrypt(nonce, data, key.encode())
    if config.S3_ENDPOINT:
        store().put_object(config.S3_BUCKET, key, io.BytesIO(encrypted), len(encrypted))
    else:
        config.OBJECTS.mkdir(parents=True, exist_ok=True)
        with (config.OBJECTS / key).open("xb") as file:
            file.write(encrypted)
    return seal(secret, key)


def read(key, dek):
    if config.S3_ENDPOINT:
        response = store().get_object(config.S3_BUCKET, key)
        try:
            encrypted = response.read()
        finally:
            response.close()
            response.release_conn()
    else:
        encrypted = (config.OBJECTS / key).read_bytes()
    return AESGCM(unseal(dek, key)).decrypt(encrypted[:12], encrypted[12:], key.encode())


def delete(key):
    if config.S3_ENDPOINT:
        store().remove_object(config.S3_BUCKET, key)
    else:
        (config.OBJECTS / key).unlink(missing_ok=True)
