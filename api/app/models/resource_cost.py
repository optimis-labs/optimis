from datetime import datetime
from sqlalchemy import DateTime, Numeric, PrimaryKeyConstraint, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ResourceCost(Base):
    """Hourly per-resource cost rows ingested from CUR. Composite PK per §4.5."""
    __tablename__ = "resource_costs"
    __table_args__ = (
        PrimaryKeyConstraint("account_id", "region", "resource_id", "hour", "usage_type"),
    )

    account_id: Mapped[str] = mapped_column(Text, nullable=False)
    region: Mapped[str] = mapped_column(Text, nullable=False)
    resource_id: Mapped[str] = mapped_column(Text, nullable=False)
    hour: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    usage_type: Mapped[str] = mapped_column(Text, nullable=False)
    service_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    cost_usd: Mapped[float] = mapped_column(Numeric(14, 6), nullable=False)
    usage_qty: Mapped[float | None] = mapped_column(Numeric(18, 6), nullable=True)
    commit_sha: Mapped[str | None] = mapped_column(Text, nullable=True)
    service_tag: Mapped[str | None] = mapped_column(Text, nullable=True)
    split_cost_usd: Mapped[float | None] = mapped_column(Numeric(14, 6), nullable=True)
    split_resource_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
