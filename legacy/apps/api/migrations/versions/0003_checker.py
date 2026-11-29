from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def tables():
    from offertrust.check_models import Check, EmployerRequest, Fingerprint, ScoringWeights
    from offertrust.seal_models import Company  # noqa: F401

    return [row.__table__ for row in (Check, Fingerprint, ScoringWeights, EmployerRequest)]


def upgrade():
    from offertrust.db import Base

    Base.metadata.create_all(op.get_bind(), tables=tables())


def downgrade():
    for table in reversed(tables()):
        op.drop_table(table.name)
