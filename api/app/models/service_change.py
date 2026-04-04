from datetime import datetime, timezone
from sqlalchemy import DateTime, ForeignKey, Integer, Numeric, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ServiceChange(Base):
    __tablename__ = "service_changes"
    __table_args__ = (UniqueConstraint("commit_sha", "service_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    commit_sha: Mapped[str] = mapped_column(Text, ForeignKey("commits.sha"), nullable=False)
    service_id: Mapped[str] = mapped_column(Text, ForeignKey("services.id"), nullable=False)
    files_changed: Mapped[dict] = mapped_column(JSONB, default=list)
    change_type: Mapped[str] = mapped_column(Text, nullable=False)  # infra/application/config/mixed
    estimated_delta_usd: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    estimation_method: Mapped[str | None] = mapped_column(Text, nullable=True)
    confidence: Mapped[str | None] = mapped_column(Text, nullable=True)  # high/medium/low
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
