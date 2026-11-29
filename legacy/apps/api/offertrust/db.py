from contextlib import contextmanager
from datetime import UTC, datetime

from sqlalchemy import DateTime, String, create_engine, event, select, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column
from uuid6 import uuid7

from . import config


def now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def stamp() -> str:
    return now().isoformat(timespec="microseconds") + "Z"


def uid() -> str:
    return str(uuid7())


class Base(DeclarativeBase):
    pass


class Record:
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now, onupdate=now)


engine = create_engine(config.DB, pool_pre_ping=True)

if engine.dialect.name == "sqlite":
    @event.listens_for(engine, "connect")
    def configure_sqlite(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=10000")


@contextmanager
def session():
    with Session(engine, expire_on_commit=False) as db, db.begin():
        yield db


def dependency():
    with session() as db:
        yield db


def serialize(db: Session) -> None:
    # A single transaction lock establishes a consistent order across dependent writes.
    if db.bind.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(1365191185)"))
    elif not db.info.get("serialized"):
        db.execute(text("BEGIN IMMEDIATE"))
        db.info["serialized"] = True


def get_by(db, model, **fields):
    return db.scalar(select(model).filter_by(**fields))
