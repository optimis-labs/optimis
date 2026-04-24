from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, ForeignKey, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ConnectedAwsAccount(Base):
    __tablename__ = "connected_aws_accounts"
    __table_args__ = (UniqueConstraint("org_id", "aws_account_id"),)

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), nullable=False)
    aws_account_id: Mapped[str] = mapped_column(Text, nullable=False)
    role_arn: Mapped[str | None] = mapped_column(Text, nullable=True)
    cur_bucket: Mapped[str] = mapped_column(Text, nullable=False)
    cur_prefix: Mapped[str] = mapped_column(Text, nullable=False)
    cur_format: Mapped[str] = mapped_column(Text, nullable=False, default="parquet")
    regions: Mapped[list] = mapped_column(JSONB, default=list)
    split_cost_allocation_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    last_ingest_cursor: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_ingest_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="connecting")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
