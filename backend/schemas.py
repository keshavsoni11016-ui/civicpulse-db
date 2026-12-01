from __future__ import annotations

from typing import List, Optional
from pydantic import BaseModel, Field


class ComplaintCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=255)
    description: str = Field(..., min_length=5)
    department_name: str = Field(..., min_length=2, max_length=160)
    category: Optional[str] = None
    status: str = Field(default="Pending")
    priority: str = Field(default="Medium")
    location_text: Optional[str] = None
    ward: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    citizen_name: Optional[str] = None
    reported_at: Optional[str] = None


class ComplaintUpdate(BaseModel):
    status: Optional[str] = None
    priority: Optional[str] = None
    department_name: Optional[str] = None
    location_text: Optional[str] = None
    ward: Optional[str] = None
    is_recurring: Optional[int] = None


class RecommendationCreate(BaseModel):
    root_cause_id: Optional[int] = None
    cluster_id: Optional[int] = None
    title: str = Field(..., min_length=3, max_length=255)
    action_plan: str = Field(..., min_length=5)
    target_department: str = Field(..., min_length=2, max_length=160)
    priority: str = Field(default="High")
    estimated_impact: Optional[str] = None


class RecommendationDecision(BaseModel):
    action: str = Field(default="approve")


class DatasetUpload(BaseModel):
    fileType: str = Field(default="complaints")
    csvContent: str = Field(..., min_length=5)


class WorkOrderCreate(BaseModel):
    recommendation_id: Optional[int] = None
    root_cause_id: Optional[int] = None
    title: str = Field(..., min_length=3, max_length=255)
    description: str = Field(..., min_length=5)
    assigned_department: str = Field(..., min_length=2, max_length=160)
    priority: str = Field(default="High")
    due_date: Optional[str] = None
    notes: Optional[str] = None


class WorkOrderUpdate(BaseModel):
    status: Optional[str] = None
    assigned_department: Optional[str] = None
    priority: Optional[str] = None
    notes: Optional[str] = None
    due_date: Optional[str] = None
