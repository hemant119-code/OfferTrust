from datetime import datetime

from sqlalchemy import JSON, ForeignKey, Integer, LargeBinary, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base, Record


class Check(Record, Base):
    __tablename__ = "verification_checks"
    document_sha256: Mapped[str] = mapped_column(index=True)
    mime: Mapped[str]
    size: Mapped[int]
    object_key: Mapped[str | None]
    dek: Mapped[bytes | None] = mapped_column(LargeBinary)
    retained_until: Mapped[datetime | None]
    owner_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[str]
    phase: Mapped[str]
    result: Mapped[dict] = mapped_column(JSON, default=dict)


class Fingerprint(Record, Base):
    __tablename__ = "document_fingerprints"
    digest: Mapped[str] = mapped_column(String(64), unique=True)
    seen: Mapped[int] = mapped_column(Integer, default=1)
    minhash: Mapped[list] = mapped_column(JSON, default=list)
    phash: Mapped[list] = mapped_column(JSON, default=list)
    company: Mapped[str | None]
    template_hash: Mapped[str | None]
    confirmed_fake: Mapped[bool] = mapped_column(default=False)


class ScoringWeights(Record, Base):
    __tablename__ = "scoring_weights"
    version: Mapped[int] = mapped_column(Integer, unique=True)
    weights: Mapped[dict] = mapped_column(JSON)


class EmployerRequest(Record, Base):
    __tablename__ = "employer_confirmation_requests"
    __table_args__ = (UniqueConstraint("check_id", "user_id"),)
    check_id: Mapped[str] = mapped_column(ForeignKey("verification_checks.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id"), index=True)
    status: Mapped[str]
    due_at: Mapped[datetime]
    responded_by: Mapped[str | None]
    responded_at: Mapped[datetime | None]
