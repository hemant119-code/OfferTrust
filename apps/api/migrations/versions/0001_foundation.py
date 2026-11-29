from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    from offertrust.db import Base
    from offertrust.models import Audit, Notification, SessionRow, Token, User

    connection = op.get_bind()
    if connection.dialect.name == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS citext")
        op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    Base.metadata.create_all(connection, tables=[User.__table__, SessionRow.__table__, Token.__table__,
                                                 Audit.__table__, Notification.__table__])


def downgrade():
    for name in ("notifications", "audit_log", "tokens", "sessions", "users"):
        op.drop_table(name)
