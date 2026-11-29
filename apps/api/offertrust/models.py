from datetime import datetime

from sqlalchemy import JSON, ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.dialects.postgresql import CITEXT
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base, Record


class User(Record, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(254).with_variant(CITEXT(), "postgresql"), unique=True)
    password: Mapped[str]
    verified: Mapped[bool] = mapped_column(default=False)
    role: Mapped[str] = mapped_column(default="candidate")
    totp: Mapped[bytes | None] = mapped_column(LargeBinary)
    totp_enabled: Mapped[bool] = mapped_column(default=False)
    totp_step: Mapped[int] = mapped_column(Integer, default=-1)


class SessionRow(Record, Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(unique=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    csrf: Mapped[str]
    expires_at: Mapped[datetime]
    mfa_at: Mapped[datetime | None]


class Token(Record, Base):
    __tablename__ = "tokens"
    token_hash: Mapped[str] = mapped_column(unique=True)
    purpose: Mapped[str]
    subject: Mapped[str]
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    expires_at: Mapped[datetime]
    used: Mapped[bool] = mapped_column(default=False)


class Audit(Record, Base):
    __tablename__ = "audit_log"
    seq: Mapped[int] = mapped_column(unique=True)
    actor: Mapped[str]
    action: Mapped[str]
    target: Mapped[str]
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    at: Mapped[str]
    prev_hash: Mapped[str]
    digest: Mapped[str]


class Notification(Record, Base):
    __tablename__ = "notifications"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    message: Mapped[str] = mapped_column(Text)
    read: Mapped[bool] = mapped_column(default=False)
