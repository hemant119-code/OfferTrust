import os

from sqlalchemy import select

from . import config
from .auth import passwords
from .db import Base, engine, get_by, serialize, session
from .main import app
from .models import User


def seed():
    assert app.title
    if not config.DEMO:
        raise RuntimeError("Demo seed requires OFFERTRUST_DEMO=1")
    if engine.dialect.name == "sqlite":
        Base.metadata.create_all(engine)
    password = os.getenv("OFFERTRUST_DEMO_PASSWORD", "fictional-demo-passphrase")
    with session() as db:
        serialize(db)
        for name, role in (("ravi", "candidate"), ("moderator-a", "moderator"),
                           ("moderator-b", "moderator"), ("moderator-c", "moderator"), ("admin", "admin")):
            email = f"{name}@offertrust.test"
            if not get_by(db, User, email=email):
                db.add(User(email=email, password=passwords.hash(password), verified=True, role=role))
        return len(list(db.scalars(select(User))))


if __name__ == "__main__":
    print(f"Demo accounts present: {seed()}")
