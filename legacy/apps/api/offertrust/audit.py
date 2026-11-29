from sqlalchemy import select

from .db import serialize, stamp
from .models import Audit
from .security import canonical, sha

GENESIS = "0" * 64


def digest(seq, actor, action, target, details, at, previous):
    return sha(canonical([seq, actor, action, target, details, at, previous]))


def append(db, actor, action, target, details=None):
    serialize(db)
    last = db.scalar(select(Audit).order_by(Audit.seq.desc()).limit(1))
    seq, previous = (last.seq + 1, last.digest) if last else (0, GENESIS)
    at, details = stamp(), details or {}
    db.add(Audit(seq=seq, actor=actor, action=action, target=target, details=details, at=at,
                 prev_hash=previous, digest=digest(seq, actor, action, target, details, at, previous)))
    db.flush()


def verify(db):
    previous = GENESIS
    for seq, row in enumerate(db.scalars(select(Audit).order_by(Audit.seq))):
        expected = digest(seq, row.actor, row.action, row.target, row.details, row.at, previous)
        if row.seq != seq or row.prev_hash != previous or row.digest != expected:
            return {"valid": False, "failed_at": seq}
        previous = row.digest
    return {"valid": True, "head": previous}
