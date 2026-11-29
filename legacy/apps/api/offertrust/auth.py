import hmac
import time
from datetime import timedelta
from typing import Annotated

import pyotp
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from . import audit, config
from .db import dependency, get_by, now, serialize, uid
from .models import SessionRow, Token, User
from .security import random_token, rate, seal, send_mail, sha, unseal

router = APIRouter(prefix="/auth", tags=["account"])
DB = Annotated[Session, Depends(dependency)]
passwords = PasswordHasher()
dummy_password = passwords.hash(random_token())


def account_email(value):
    try:
        return validate_email(value, check_deliverability=False, test_environment=config.DEMO).normalized.lower()
    except EmailNotValidError as exc:
        raise ValueError("Enter a valid email address") from exc


class Credentials(BaseModel):
    email: str
    password: str = Field(min_length=12, max_length=128)
    @field_validator("email")
    @classmethod
    def validate_account_email(cls, value):
        return account_email(value)


class Login(Credentials):
    code: str | None = Field(default=None, pattern=r"^\d{6}$")


class Code(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


class TokenInput(BaseModel):
    token: str = Field(min_length=30, max_length=100)


def create_token(db, purpose, subject, data=None, hours=24):
    secret = random_token()
    db.add(Token(token_hash=sha(secret.encode()), purpose=purpose, subject=subject, data=data or {},
                 expires_at=now() + timedelta(hours=hours)))
    return secret


def use_token(db, secret, purpose):
    serialize(db)
    row = get_by(db, Token, token_hash=sha(secret.encode()), purpose=purpose)
    if not row or row.used or row.expires_at <= now():
        raise HTTPException(410, "This link is no longer available.")
    row.used = True
    return row


def identity(request: Request, db: DB):
    token = request.cookies.get("offertrust")
    if not token:
        return None
    row = get_by(db, SessionRow, token_hash=sha(token.encode()))
    if not row or row.expires_at <= now():
        return None
    user = db.get(User, row.user_id)
    if not user or not user.verified:
        return None
    return user, row


def access(request: Request, db: DB):
    result = identity(request, db)
    if not result:
        raise HTTPException(401, "Sign in to continue.")
    user, row = result
    if request.method not in {"GET", "HEAD"}:
        csrf = request.headers.get("x-csrf-token", "")
        if not hmac.compare_digest(csrf, row.csrf):
            raise HTTPException(403, "Session confirmation failed.")
    return result


Account = Annotated[tuple[User, SessionRow], Depends(access)]


def require_mfa(account):
    user, row = account
    if not user.totp_enabled or not row.mfa_at:
        raise HTTPException(403, "Enable two-factor authentication to continue.")
    return user


def staff(account, role="moderator"):
    user = require_mfa(account)
    if user.role != role:
        raise HTTPException(403, "This action requires an authorized staff account.")
    return user


def check_totp(user, code):
    if not user.totp or not code:
        return False
    key = unseal(user.totp, user.id).decode()
    totp = pyotp.TOTP(key)
    step = int(time.time()) // 30
    if step <= user.totp_step or not hmac.compare_digest(totp.generate_otp(step), code):
        return False
    user.totp_step = step
    return True


@router.post("/signup", status_code=202)
def signup(data: Credentials, request: Request, db: DB):
    rate(request, "signup", 10)
    email = str(data.email).lower()
    serialize(db)
    if not get_by(db, User, email=email):
        user = User(id=uid(), email=email, password=passwords.hash(data.password))
        db.add(user)
        token = create_token(db, "verify-email", user.id)
        send_mail(email, "Confirm your OfferTrust email", f"{config.PUBLIC_URL}/account#verify={token}")
        if config.DEMO and not config.SMTP:
            return {"sent": True, "demo_token": token}
    return {"sent": True}


@router.post("/confirm")
def confirm(data: TokenInput, db: DB):
    token = use_token(db, data.token, "verify-email")
    user = db.get(User, token.subject)
    if not user:
        raise HTTPException(410, "This account is no longer available.")
    user.verified = True
    return {"verified": True}


@router.post("/login")
def login(data: Login, request: Request, response: Response, db: DB):
    rate(request, "login", 12, 900)
    serialize(db)
    user = get_by(db, User, email=str(data.email).lower())
    try:
        passwords.verify(user.password if user else dummy_password, data.password)
    except VerifyMismatchError:
        raise HTTPException(401, "Email or password did not match.") from None
    if not user or not user.verified:
        raise HTTPException(401, "Confirm your email to sign in.")
    mfa_at = None
    if user.totp_enabled:
        if not check_totp(user, data.code):
            raise HTTPException(401, "Enter a fresh six-digit authenticator code.")
        mfa_at = now()
    token = random_token()
    row = SessionRow(token_hash=sha(token.encode()), user_id=user.id, csrf=random_token(),
                     expires_at=now() + timedelta(hours=12), mfa_at=mfa_at)
    db.add(row)
    response.set_cookie("offertrust", token, httponly=True, secure=not config.DEMO,
                        samesite="lax", max_age=43200)
    return {"email": user.email, "role": user.role, "csrf": row.csrf, "mfa": bool(mfa_at)}


@router.get("/me")
def me(account: Account):
    user, row = account
    return {"email": user.email, "role": user.role, "csrf": row.csrf, "mfa": bool(row.mfa_at)}


@router.post("/logout")
def logout(response: Response, db: DB, account: Account):
    db.delete(account[1])
    response.delete_cookie("offertrust")
    return {"signed_out": True}


@router.post("/totp/setup")
def setup(db: DB, account: Account):
    user, _ = account
    serialize(db)
    db.refresh(user)
    if user.totp_enabled:
        raise HTTPException(409, "Two-factor authentication is already enabled.")
    secret = pyotp.random_base32()
    user.totp = seal(secret.encode(), user.id)
    return {"secret": secret, "uri": pyotp.TOTP(secret).provisioning_uri(user.email, issuer_name="OfferTrust")}


@router.post("/totp/confirm")
def enable(data: Code, db: DB, account: Account):
    user, row = account
    serialize(db)
    db.refresh(user)
    if user.totp_enabled or not check_totp(user, data.code):
        raise HTTPException(400, "Enter a fresh code from the setup key.")
    user.totp_enabled = True
    row.mfa_at = now()
    audit.append(db, user.id, "totp.enable", user.id)
    return {"mfa": True}


@router.get("/audit")
def audit_status(account: Account, db: DB):
    staff(account, "admin")
    return audit.verify(db)
