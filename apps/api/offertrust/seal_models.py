from datetime import datetime

from sqlalchemy import JSON, ForeignKey, Integer, LargeBinary, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base, Record


class Company(Record, Base):
    __tablename__ = "companies"
    legal_name: Mapped[str]
    brand_name: Mapped[str]
    website: Mapped[str]
    careers: Mapped[str | None]
    country: Mapped[str]
    registry_id: Mapped[str]
    tier: Mapped[str] = mapped_column(default="Unverified")
    never_charges_fees: Mapped[bool] = mapped_column(default=True)


class Domain(Record, Base):
    __tablename__ = "company_domains"
    __table_args__ = (UniqueConstraint("company_id", "domain"),)
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id"), index=True)
    domain: Mapped[str] = mapped_column(index=True)
    verified_at: Mapped[datetime | None]
    token: Mapped[str]


class Member(Record, Base):
    __tablename__ = "company_members"
    __table_args__ = (UniqueConstraint("company_id", "user_id"),)
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str]
    name: Mapped[str]
    title: Mapped[str]
    active: Mapped[bool] = mapped_column(default=True)


class Key(Record, Base):
    __tablename__ = "signing_keys"
    company_id: Mapped[str | None] = mapped_column(ForeignKey("companies.id"), index=True)
    public: Mapped[str]
    private: Mapped[bytes] = mapped_column(LargeBinary)
    status: Mapped[str] = mapped_column(default="active")


class Offer(Record, Base):
    __tablename__ = "offers"
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id"), index=True)
    issued_by: Mapped[str] = mapped_column(String(36))
    candidate_hash: Mapped[str] = mapped_column(index=True)
    candidate_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    status: Mapped[str]
    credential: Mapped[dict] = mapped_column(JSON)
    signature: Mapped[str]
    key_id: Mapped[str] = mapped_column(ForeignKey("signing_keys.id"))
    pdf_key: Mapped[str]
    dek: Mapped[bytes] = mapped_column(LargeBinary)
    pdf_sha256: Mapped[str] = mapped_column(index=True)
    private: Mapped[bytes] = mapped_column(LargeBinary)
    expires_at: Mapped[datetime]
    log_index: Mapped[int]
    revoked_at: Mapped[datetime | None]


class OfferEvent(Record, Base):
    __tablename__ = "offer_events"
    offer_id: Mapped[str] = mapped_column(ForeignKey("offers.id"), index=True)
    actor_id: Mapped[str | None]
    status: Mapped[str]
    reason: Mapped[str | None]
    log_index: Mapped[int]


class LogEntry(Record, Base):
    __tablename__ = "transparency_log"
    seq: Mapped[int] = mapped_column(Integer, unique=True)
    event: Mapped[str]
    ref: Mapped[str]
    at: Mapped[str]
    leaf: Mapped[str]


class TreeHead(Record, Base):
    __tablename__ = "signed_tree_heads"
    size: Mapped[int] = mapped_column(Integer, unique=True)
    root: Mapped[str]
    at: Mapped[str]
    key_id: Mapped[str] = mapped_column(ForeignKey("signing_keys.id"))
    signature: Mapped[str]
