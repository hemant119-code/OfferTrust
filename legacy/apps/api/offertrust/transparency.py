from functools import lru_cache

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from .auth import DB
from .db import serialize, stamp
from .seal_models import Key, LogEntry, TreeHead
from .security import canonical, sha
from .signing import active_key, public_jwk, sign

router = APIRouter(prefix="/v1/log", tags=["transparency"])


def tree(leaves):
    @lru_cache(maxsize=None)
    def root(start, size):
        if size == 0:
            return sha(b"")
        if size == 1:
            return leaves[start]
        split = 1 << ((size - 1).bit_length() - 1)
        return sha(b"\x01" + bytes.fromhex(root(start, split)) + bytes.fromhex(root(start + split, size - split)))

    return root


def append(db, event, ref):
    serialize(db)
    leaves = list(db.scalars(select(LogEntry.leaf).order_by(LogEntry.seq)))
    seq, at = len(leaves), stamp()
    leaf = sha(b"\x00" + canonical({"index": seq, "event": event, "ref": ref, "at": at}))
    db.add(LogEntry(seq=seq, event=event, ref=ref, at=at, leaf=leaf))
    leaves.append(leaf)
    key = active_key(db)
    body = {"size": len(leaves), "root": tree(leaves)(0, len(leaves)), "at": at, "key_id": key.id}
    db.add(TreeHead(**body, signature=sign(key, body)))
    db.flush()
    return seq


def head_dict(db, row):
    return {
        "size": row.size, "root": row.root, "at": row.at, "key_id": row.key_id,
        "signature": row.signature, "key": public_jwk(db.get(Key, row.key_id)),
    }


@router.get("/head")
def head(db: DB):
    row = db.scalar(select(TreeHead).order_by(TreeHead.size.desc()).limit(1))
    if not row:
        return {"size": 0, "root": sha(b"")}
    return head_dict(db, row)


def proof(index, size, root, start=0):
    if size == 1:
        return []
    split = 1 << ((size - 1).bit_length() - 1)
    if index < split:
        return proof(index, split, root, start) + [root(start + split, size - split)]
    return proof(index - split, size - split, root, start + split) + [root(start, split)]


def consistency(first, size, root, start=0, complete=True):
    if first == size:
        return [] if complete else [root(start, size)]
    split = 1 << ((size - 1).bit_length() - 1)
    if first <= split:
        return consistency(first, split, root, start, complete) + [root(start + split, size - split)]
    return consistency(first - split, size - split, root, start + split, False) + [root(start, split)]


def leaves_at(db, size):
    query = select(LogEntry.leaf).order_by(LogEntry.seq)
    return list(db.scalars(query.limit(size))) if size is not None else list(db.scalars(query))


@router.get("/inclusion/{index}")
def inclusion(index: int, db: DB, size: int | None = None):
    if index < 0 or (size is not None and size < 1):
        raise HTTPException(400, "Invalid log index or tree size.")
    leaves = leaves_at(db, size)
    if index >= len(leaves) or (size is not None and size != len(leaves)):
        raise HTTPException(404, "Log entry unavailable for this tree size.")
    row = db.scalar(select(LogEntry).filter_by(seq=index))
    return {
        "index": index, "size": len(leaves), "leaf": row.leaf, "event": row.event,
        "ref": row.ref, "at": row.at, "proof": proof(index, len(leaves), tree(leaves)),
    }


@router.get("/consistency")
def log_consistency(first: int, size: int, db: DB):
    if not 1 <= first <= size:
        raise HTTPException(400, "Invalid tree sizes.")
    leaves = leaves_at(db, size)
    if len(leaves) != size:
        raise HTTPException(404, "Tree size unavailable.")
    return {"first": first, "size": size, "proof": consistency(first, size, tree(leaves))}
