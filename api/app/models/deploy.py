from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Deploy(Base):
    __tablename__ = "deploys"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    org_id: Mapped[str | None] = mapped_column(Text, ForeignKey("organizations.id"), nullable=True)
    commit_sha: Mapped[str] = mapped_column(Text, ForeignKey("commits.sha"), nullable=False)
    repo: Mapped[str] = mapped_column(Text, nullable=False)
    branch: Mapped[str] = mapped_column(Text, nullable=False)
    pr_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    deployed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    services_touched: Mapped[list] = mapped_column(JSONB, default=list)
    iac_changes: Mapped[list] = mapped_column(JSONB, default=list)
    deployed_resources: Mapped[list] = mapped_column(JSONB, default=list)
    bucket_a_estimate_usd: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    tags_applied: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
