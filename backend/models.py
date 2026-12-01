from __future__ import annotations

import datetime as dt
from sqlalchemy import Column, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

try:
    from .database import Base
except ImportError:
    from database import Base


def utc_now_iso() -> str:
    return dt.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"


class Department(Base):
    __tablename__ = "departments"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(160), unique=True, nullable=False, index=True)
    code = Column(String(32), nullable=False)
    head_officer = Column(String(160), nullable=True)
    contact_email = Column(String(160), nullable=True)
    created_at = Column(String(40), nullable=False, default=utc_now_iso)

    complaints = relationship("Complaint", back_populates="department")


class Cluster(Base):
    __tablename__ = "clusters"

    id = Column(Integer, primary_key=True, index=True)
    cluster_label = Column(String(255), nullable=False)
    summary = Column(Text, nullable=False)
    primary_department = Column(String(160), nullable=False)
    related_departments = Column(Text, nullable=False, default="[]")
    keywords = Column(Text, nullable=False, default="[]")
    complaint_count = Column(Integer, nullable=False, default=0)
    avg_similarity = Column(Float, nullable=False, default=0.0)
    ward_focus = Column(String(160), nullable=True)
    center_lat = Column(Float, nullable=True)
    center_lng = Column(Float, nullable=True)
    time_span_days = Column(Float, nullable=True, default=0.0)
    created_at = Column(String(40), nullable=False, default=utc_now_iso)

    complaints = relationship("Complaint", back_populates="cluster")
    root_causes = relationship("RootCause", back_populates="cluster")


class Complaint(Base):
    __tablename__ = "complaints"

    id = Column(Integer, primary_key=True, index=True)
    external_id = Column(String(80), unique=True, nullable=True, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True)
    department_name = Column(String(160), nullable=False, index=True)
    category = Column(String(160), nullable=True)
    status = Column(String(40), nullable=False, default="Pending", index=True)
    priority = Column(String(40), nullable=False, default="Medium")
    location_text = Column(String(255), nullable=True)
    ward = Column(String(120), nullable=True, index=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    citizen_name = Column(String(160), nullable=True)
    reported_at = Column(String(40), nullable=False, default=utc_now_iso)
    is_recurring = Column(Integer, nullable=False, default=0)
    cluster_id = Column(Integer, ForeignKey("clusters.id"), nullable=True)
    created_at = Column(String(40), nullable=False, default=utc_now_iso)
    updated_at = Column(String(40), nullable=False, default=utc_now_iso)

    department = relationship("Department", back_populates="complaints")
    cluster = relationship("Cluster", back_populates="complaints")


class RootCause(Base):
    __tablename__ = "root_causes"

    id = Column(Integer, primary_key=True, index=True)
    cluster_id = Column(Integer, ForeignKey("clusters.id"), nullable=True)
    hypothesis_title = Column(String(255), nullable=False)
    hypothesis_description = Column(Text, nullable=False)
    departments_involved = Column(Text, nullable=False, default="[]")
    supporting_evidence = Column(Text, nullable=False, default="[]")
    related_complaint_ids = Column(Text, nullable=False, default="[]")
    confidence_score = Column(Float, nullable=False, default=0.5)
    recommended_investigation = Column(Text, nullable=False)
    verification_status = Column(
        String(120), nullable=False, default="Hypothesis — Requires Human Verification"
    )
    created_at = Column(String(40), nullable=False, default=utc_now_iso)

    cluster = relationship("Cluster", back_populates="root_causes")
    recommendations = relationship("Recommendation", back_populates="root_cause")


class Recommendation(Base):
    __tablename__ = "recommendations"

    id = Column(Integer, primary_key=True, index=True)
    root_cause_id = Column(Integer, ForeignKey("root_causes.id"), nullable=True)
    cluster_id = Column(Integer, ForeignKey("clusters.id"), nullable=True)
    title = Column(String(255), nullable=False)
    action_plan = Column(Text, nullable=False)
    target_department = Column(String(160), nullable=False)
    priority = Column(String(40), nullable=False, default="High")
    estimated_impact = Column(String(255), nullable=True)
    status = Column(String(40), nullable=False, default="Proposed")
    reviewed_at = Column(String(40), nullable=True)
    created_at = Column(String(40), nullable=False, default=utc_now_iso)

    root_cause = relationship("RootCause", back_populates="recommendations")


class WorkOrder(Base):
    __tablename__ = "work_orders"

    id = Column(Integer, primary_key=True, index=True)
    work_order_code = Column(String(80), unique=True, nullable=False)
    recommendation_id = Column(Integer, ForeignKey("recommendations.id"), nullable=True)
    root_cause_id = Column(Integer, ForeignKey("root_causes.id"), nullable=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False)
    assigned_department = Column(String(160), nullable=False)
    priority = Column(String(40), nullable=False, default="High")
    status = Column(String(40), nullable=False, default="Open")
    due_date = Column(String(40), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(String(40), nullable=False, default=utc_now_iso)
    updated_at = Column(String(40), nullable=False, default=utc_now_iso)
