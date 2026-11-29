import os
import tempfile
from pathlib import Path

import pytest

folder = tempfile.TemporaryDirectory(prefix="offertrust-tests-")
os.environ["OFFERTRUST_DEMO"] = "1"
os.environ["OFFERTRUST_DB"] = "sqlite:///" + (Path(folder.name) / "tests.sqlite3").as_posix()
os.environ["OFFERTRUST_OBJECTS"] = str(Path(folder.name) / "objects")

from offertrust.db import Base, engine  # noqa: E402


@pytest.fixture(autouse=True)
def reset_database():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


def pytest_sessionfinish():
    engine.dispose()
    folder.cleanup()
