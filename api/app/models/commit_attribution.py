from datetime import datetime, timezone
from sqlalchemy import DateTime, ForeignKey, Numeric, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class CommitAttribution(Base):
    """Output of the attribution engine. One row per (resource_id, hour, method).

    `method` ∈ {split_cost_allocation, iac_create, deploy_window_single,
                deploy_window_multiple, organic, seeded_*}
    `confidence` ∈ {HIGH, MEDIUM, LOW, N/A}
    `bucket` ∈ {A, B, C, ambiguous}
    """
    __tablename__ = "commit_attributions"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    org_id: Mapped[str | None] = mapped_column(Text, ForeignKey("organizations.id"), nullable=True)
    commit_sha: Mapped[str | None] = mapped_column(Text, ForeignKey("commits.sha"), nullable=True)
    resource_id: Mapped[str] = mapped_column(Text, nullable=False)
    hour: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    cost_delta_usd: Mapped[float] = mapped_column(Numeric(14, 6), nullable=False)
    method: Mapped[str] = mapped_column(Text, nullable=False)
    confidence: Mapped[str] = mapped_column(Text, nullable=False)
    bucket: Mapped[str] = mapped_column(Text, nullable=False)
    plausible_candidates: Mapped[list] = mapped_column(JSONB, default=list)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
