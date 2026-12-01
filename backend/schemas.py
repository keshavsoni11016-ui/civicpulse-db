from __future__ import annotations

import re
from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator, model_validator

VALID_COMPLAINT_STATUSES = {"Pending", "In Progress", "Resolved", "Escalated"}
VALID_PRIORITIES = {"Low", "Medium", "High", "Critical"}
VALID_WO_STATUSES = {"Open", "Assigned", "In Progress", "Completed", "Cancelled"}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class ComplaintCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=300)
    description: str = Field(..., min_length=5, max_length=5000)
    department_name: str = Field(..., min_length=2, max_length=160)
    category: Optional[str] = Field(default=None, max_length=120)
    status: str = Field(default="Pending")
    priority: str = Field(default="Medium")
    location_text: Optional[str] = Field(default=None, max_length=300)
    ward: Optional[str] = Field(default=None, max_length=120)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    citizen_name: Optional[str] = Field(default=None, max_length=160)
    reported_at: Optional[str] = None

    @field_validator("status")
    @classmethod
    def check_status(cls, v: str) -> str:
        if v not in VALID_COMPLAINT_STATUSES:
            raise ValueError("Invalid complaint status")
        return v

    @field_validator("priority")
    @classmethod
    def check_priority(cls, v: str) -> str:
        if v not in VALID_PRIORITIES:
            raise ValueError("Invalid priority")
        return v

    @model_validator(mode="after")
    def check_paired_coordinates(self) -> "ComplaintCreate":
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Both latitude and longitude must be provided together")
        return self


class ComplaintUpdate(BaseModel):
    status: Optional[str] = None
    priority: Optional[str] = None
    department_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    location_text: Optional[str] = Field(default=None, max_length=300)
    ward: Optional[str] = Field(default=None, max_length=120)
    is_recurring: Optional[int] = None

    @field_validator("status")
    @classmethod
    def check_status(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in VALID_COMPLAINT_STATUSES:
            raise ValueError("Invalid complaint status")
        return v

    @field_validator("priority")
    @classmethod
    def check_priority(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in VALID_PRIORITIES:
            raise ValueError("Invalid priority")
        return v


class RecommendationCreate(BaseModel):
    root_cause_id: Optional[int] = Field(default=None, gt=0)
    cluster_id: Optional[int] = Field(default=None, gt=0)
    title: str = Field(..., min_length=3, max_length=255)
    action_plan: str = Field(..., min_length=5, max_length=5000)
    target_department: str = Field(..., min_length=2, max_length=160)
    priority: str = Field(default="High")
    estimated_impact: Optional[str] = Field(default=None, max_length=500)

    @field_validator("priority")
    @classmethod
    def check_priority(cls, v: str) -> str:
        if v not in VALID_PRIORITIES:
            raise ValueError("Invalid priority")
        return v


class RecommendationDecision(BaseModel):
    action: Literal["approve", "reject"] = "approve"


class DatasetUpload(BaseModel):
    fileType: Literal["complaints", "ground_truth"] = "complaints"
    csvContent: str = Field(..., min_length=5)


class WorkOrderCreate(BaseModel):
    recommendation_id: Optional[int] = Field(default=None, gt=0)
    root_cause_id: Optional[int] = Field(default=None, gt=0)
    title: str = Field(..., min_length=3, max_length=255)
    description: str = Field(..., min_length=5, max_length=5000)
    assigned_department: str = Field(..., min_length=2, max_length=160)
    priority: str = Field(default="High")
    due_date: Optional[str] = None
    notes: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("priority")
    @classmethod
    def check_priority(cls, v: str) -> str:
        if v not in VALID_PRIORITIES:
            raise ValueError("Invalid priority")
        return v

    @field_validator("due_date")
    @classmethod
    def check_due_date(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            cleaned = v.strip()
            if not cleaned:
                return None
            if not DATE_RE.match(cleaned):
                raise ValueError("due_date must be YYYY-MM-DD")
            return cleaned
        return None


class WorkOrderUpdate(BaseModel):
    status: Optional[str] = None
    assigned_department: Optional[str] = Field(default=None, min_length=2, max_length=160)
    priority: Optional[str] = None
    notes: Optional[str] = Field(default=None, max_length=2000)
    due_date: Optional[str] = None

    @field_validator("status")
    @classmethod
    def check_status(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in VALID_WO_STATUSES:
            raise ValueError("Invalid work order status")
        return v

    @field_validator("priority")
    @classmethod
    def check_priority(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in VALID_PRIORITIES:
            raise ValueError("Invalid priority")
        return v

    @field_validator("due_date")
    @classmethod
    def check_due_date(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            cleaned = v.strip()
            if not cleaned:
                return None
            if not DATE_RE.match(cleaned):
                raise ValueError("due_date must be YYYY-MM-DD")
            return cleaned
        return None


class RootCauseVerify(BaseModel):
    decision: Literal["verify", "dispute", "reset"] = "verify"
    note: Optional[str] = Field(default=None, max_length=240)


class DemoLaunchRequest(BaseModel):
    scenario: Literal["road_water", "drain_waste"] = "road_water"

