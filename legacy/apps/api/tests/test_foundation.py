import pyotp
from fastapi.testclient import TestClient
from sqlalchemy import select

from offertrust import audit
from offertrust.db import session
from offertrust.main import app
from offertrust.models import Audit


def test_audit_detects_mutation():
    with session() as db:
        audit.append(db, "actor", "test", "target")
        audit.append(db, "actor", "test", "second")
        assert audit.verify(db)["valid"]
        row = db.scalar(select(Audit).where(Audit.seq == 1))
        row.action = "changed"
        assert audit.verify(db) == {"valid": False, "failed_at": 1}


def test_email_confirmation_session_csrf_and_totp():
    with TestClient(app) as client:
        credentials = {"email": "ravi@offertrust.test", "password": "valid-password-123"}
        token = client.post("/auth/signup", json=credentials)
        assert token.status_code == 202, token.text
        assert client.post("/auth/login", json=credentials).status_code == 401
        assert client.post("/auth/confirm", json={"token": token.json()["demo_token"]}).status_code == 200
        logged = client.post("/auth/login", json=credentials)
        assert logged.status_code == 200, logged.text
        csrf = {"x-csrf-token": logged.json()["csrf"]}
        assert client.post("/auth/totp/setup").status_code == 403
        setup = client.post("/auth/totp/setup", headers=csrf).json()
        code = pyotp.TOTP(setup["secret"]).now()
        assert client.post("/auth/totp/confirm", headers=csrf, json={"code": code}).status_code == 200
        assert client.post("/auth/logout", headers=csrf).status_code == 200
        assert client.post("/auth/login", json={**credentials, "code": code}).status_code == 401
