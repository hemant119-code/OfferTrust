from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def tables():
    from offertrust.seal_models import Company, Domain, Key, LogEntry, Member, Offer, OfferEvent, TreeHead

    return [row.__table__ for row in (Company, Domain, Member, Key, Offer, OfferEvent, LogEntry, TreeHead)]


def upgrade():
    from offertrust.db import Base

    Base.metadata.create_all(op.get_bind(), tables=tables())


def downgrade():
    for table in reversed(tables()):
        op.drop_table(table.name)
