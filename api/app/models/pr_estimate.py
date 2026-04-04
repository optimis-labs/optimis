from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, Integer, Numeric, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class PREstimate(Base):
    __tablename__ = "pr_estimates"
    __table_args__ = (UniqueConstraint("repo", "pr_number"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    repo: Mapped[str] = mapped_column(Text, nullable=False)
    pr_number: Mapped[int] = mapped_column(Integer, nullable=False)
    total_delta_usd: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    gate_status: Mapped[str] = mapped_column(Text, nullable=False, default="pass")  # pass/fail/override
    comment_posted: Mapped[bool] = mapped_column(Boolean, default=False)
    estimated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
    actual_delta_usd: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
