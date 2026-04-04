from datetime import date
from sqlalchemy import Date, ForeignKey, Integer, Numeric, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class CostRecord(Base):
    __tablename__ = "cost_records"
    __table_args__ = (UniqueConstraint("service_id", "date", "resource_type"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    service_id: Mapped[str] = mapped_column(Text, ForeignKey("services.id"), nullable=False)
    date: Mapped[date] = mapped_column(Date, nullable=False)
    amount_usd: Mapped[float] = mapped_column(Numeric(12, 4), nullable=False)
    resource_type: Mapped[str] = mapped_column(Text, nullable=False)
    usage_qty: Mapped[float | None] = mapped_column(Numeric(16, 4), nullable=True)
    unit_cost: Mapped[float | None] = mapped_column(Numeric(12, 6), nullable=True)
