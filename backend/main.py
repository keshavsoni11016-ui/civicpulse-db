"""
CivicPulse AI – Nivaran Intelligence
FastAPI Backend Application (SQLite + SQLAlchemy + Pydantic + Python AI Engine).
"""

from __future__ import annotations

import csv
import io
import json
import sys
import threading
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

try:
    from .ai_engine import evaluate_against_ground_truth, run_analysis
    from .database import Base, DB_PATH, engine, get_db as _raw_get_db
    from .importer import (
        generate_sample_dataset,
        get_writable_output_dir,
        import_complaints_csv,
        inspect_dataset_files,
        resolve_existing_csv,
    )
    from .models import Cluster, Complaint, Department, Recommendation, RootCause, WorkOrder, utc_now_iso
    from .schemas import (
        ComplaintCreate,
        ComplaintUpdate,
        DatasetUpload,
        RecommendationCreate,
        RecommendationDecision,
        WorkOrderCreate,
        WorkOrderUpdate,
    )
except ImportError:
    from ai_engine import evaluate_against_ground_truth, run_analysis
    from database import Base, DB_PATH, engine, get_db as _raw_get_db
    from importer import (
        generate_sample_dataset,
        get_writable_output_dir,
        import_complaints_csv,
        inspect_dataset_files,
        resolve_existing_csv,
    )
    from models import Cluster, Complaint, Department, Recommendation, RootCause, WorkOrder, utc_now_iso
    from schemas import (
        ComplaintCreate,
        ComplaintUpdate,
        DatasetUpload,
        RecommendationCreate,
        RecommendationDecision,
        WorkOrderCreate,
        WorkOrderUpdate,
    )

app = FastAPI(
    title="CivicPulse AI – Nivaran Intelligence API",
    description="Grievance Root-Cause Intelligence and Repeat-Complaint Prevention",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

_init_lock = threading.Lock()
_initialized = False


def ensure_initialized() -> None:
    global _initialized
    if _initialized:
        return
    with _init_lock:
        if _initialized:
            return
        Base.metadata.create_all(bind=engine)
        csv_path = resolve_existing_csv("complaints.csv")
        if csv_path.exists():
            import_complaints_csv(str(DB_PATH), csv_path)
        _initialized = True


def get_db():
    ensure_initialized()
    yield from _raw_get_db()


@app.on_event("startup")
def on_startup() -> None:
    ensure_initialized()


@app.get("/")
def root() -> Dict[str, Any]:
    ensure_initialized()
    return {
        "service": "CivicPulse AI – Nivaran Intelligence API",
        "status": "ok",
        "health": "/api/health",
        "docs": "/docs",
    }


def _complaint_to_dict(c: Complaint) -> Dict[str, Any]:
    return {
        "id": c.id,
        "external_id": c.external_id,
        "title": c.title,
        "description": c.description,
        "department_id": c.department_id,
        "department_name": c.department_name,
        "category": c.category,
        "status": c.status,
        "priority": c.priority,
        "location_text": c.location_text,
        "ward": c.ward,
        "latitude": c.latitude,
        "longitude": c.longitude,
        "citizen_name": c.citizen_name,
        "reported_at": c.reported_at,
        "is_recurring": bool(c.is_recurring),
        "cluster_id": c.cluster_id,
        "created_at": c.created_at,
        "updated_at": c.updated_at,
    }


@app.get("/api/health")
def health(db: Session = Depends(get_db)) -> Dict[str, Any]:
    count = db.query(Complaint).count()
    return {
        "status": "ok",
        "database": "sqlite",
        "complaints_count": count,
        "dataset": inspect_dataset_files(),
    }


@app.get("/api/dataset/status")
def dataset_status(db: Session = Depends(get_db)) -> Dict[str, Any]:
    info = inspect_dataset_files()
    info["db_complaints_count"] = db.query(Complaint).count()
    return info


@app.post("/api/dataset/import")
def dataset_import() -> Dict[str, Any]:
    ensure_initialized()
    csv_path = resolve_existing_csv("complaints.csv")
    res = import_complaints_csv(str(DB_PATH), csv_path)
    if res.get("status") == "missing_file":
        raise HTTPException(status_code=404, detail=res["error"])
    return res


@app.post("/api/dataset/seed-sample")
def dataset_seed_sample() -> Dict[str, Any]:
    ensure_initialized()
    return generate_sample_dataset(str(DB_PATH), total=500)


@app.post("/api/dataset/upload")
def dataset_upload(payload: DatasetUpload) -> Dict[str, Any]:
    ensure_initialized()
    target_name = "ground_truth.csv" if payload.fileType == "ground_truth" else "complaints.csv"
    target_path = get_writable_output_dir() / target_name
    target_path.write_text(payload.csvContent, encoding="utf-8")
    if target_name == "complaints.csv":
        res = import_complaints_csv(str(DB_PATH), target_path)
        return {"saved_to": f"output/{target_name}", "import_result": res}
    return {"saved_to": f"output/{target_name}", "status": "saved"}


@app.get("/api/dashboard/summary")
def dashboard_summary(db: Session = Depends(get_db)) -> Dict[str, Any]:
    complaints = db.query(Complaint).order_by(Complaint.id.desc()).all()
    total = len(complaints)
    pending = sum(1 for c in complaints if c.status in ("Pending", "In Progress", "Escalated"))
    resolved = sum(1 for c in complaints if c.status == "Resolved")
    recurring = sum(1 for c in complaints if c.is_recurring)
    clusters_count = db.query(Cluster).count()
    root_causes_count = db.query(RootCause).count()
    open_work_orders = db.query(WorkOrder).filter(WorkOrder.status != "Completed").count()

    dept_counter: Counter[str] = Counter(c.department_name for c in complaints)
    department_wise = [
        {"department": dept, "count": cnt}
        for dept, cnt in dept_counter.most_common()
    ]

    trend_buckets: Dict[str, Dict[str, int]] = defaultdict(lambda: {"total": 0, "recurring": 0})
    for c in complaints:
        day = (c.reported_at or c.created_at)[:10]
        trend_buckets[day]["total"] += 1
        if c.is_recurring:
            trend_buckets[day]["recurring"] += 1

    complaint_trends = [
        {"date": d, "total": v["total"], "recurring": v["recurring"]}
        for d, v in sorted(trend_buckets.items())[-30:]
    ]

    recent = [_complaint_to_dict(c) for c in complaints[:8]]
    return {
        "total_complaints": total,
        "pending_complaints": pending,
        "resolved_complaints": resolved,
        "recurring_complaints": recurring,
        "ai_clusters": clusters_count,
        "root_cause_alerts": root_causes_count,
        "open_work_orders": open_work_orders,
        "department_wise": department_wise,
        "complaint_trends": complaint_trends,
        "recent_complaints": recent,
        "dataset": inspect_dataset_files(),
    }


@app.get("/api/complaints")
def list_complaints(
    search: Optional[str] = None,
    department: Optional[str] = None,
    status: Optional[str] = None,
    recurring: Optional[bool] = None,
    limit: int = Query(default=200, le=1000),
    offset: int = 0,
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    q = db.query(Complaint)
    if department and department != "All":
        q = q.filter(Complaint.department_name == department)
    if status and status != "All":
        q = q.filter(Complaint.status == status)
    if recurring is True:
        q = q.filter(Complaint.is_recurring == 1)

    rows = q.order_by(Complaint.id.desc()).all()
    if search:
        s = search.strip().lower()
        rows = [
            r
            for r in rows
            if s in (r.title or "").lower()
            or s in (r.description or "").lower()
            or s in (r.external_id or "").lower()
            or s in (r.ward or "").lower()
            or s in (r.location_text or "").lower()
        ]

    total = len(rows)
    sliced = rows[offset : offset + limit]
    departments = [d.name for d in db.query(Department).order_by(Department.name.asc()).all()]
    return {
        "total": total,
        "items": [_complaint_to_dict(c) for c in sliced],
        "departments": departments,
    }


@app.post("/api/complaints", status_code=201)
def create_complaint(payload: ComplaintCreate, db: Session = Depends(get_db)) -> Dict[str, Any]:
    now = utc_now_iso()
    dept = db.query(Department).filter(Department.name == payload.department_name.strip()).first()
    if not dept:
        code = "".join(w[0].upper() for w in payload.department_name.split() if w)[:4] or "DEPT"
        dept = Department(name=payload.department_name.strip(), code=code, created_at=now)
        db.add(dept)
        db.flush()

    next_num = (db.query(Complaint).count() or 0) + 1
    ext_id = f"CMP-{next_num:04d}"
    while db.query(Complaint).filter(Complaint.external_id == ext_id).first():
        next_num += 1
        ext_id = f"CMP-{next_num:04d}"

    item = Complaint(
        external_id=ext_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        department_id=dept.id,
        department_name=dept.name,
        category=payload.category,
        status=payload.status,
        priority=payload.priority,
        location_text=payload.location_text,
        ward=payload.ward,
        latitude=payload.latitude,
        longitude=payload.longitude,
        citizen_name=payload.citizen_name,
        reported_at=payload.reported_at or now,
        is_recurring=0,
        created_at=now,
        updated_at=now,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _complaint_to_dict(item)


@app.get("/api/complaints/{complaint_id}")
def get_complaint(complaint_id: int, db: Session = Depends(get_db)) -> Dict[str, Any]:
    item = db.query(Complaint).filter(Complaint.id == complaint_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Complaint not found")
    data = _complaint_to_dict(item)
    if item.cluster_id:
        cluster = db.query(Cluster).filter(Cluster.id == item.cluster_id).first()
        data["cluster"] = (
            {
                "id": cluster.id,
                "cluster_label": cluster.cluster_label,
                "summary": cluster.summary,
            }
            if cluster
            else None
        )
    return data


@app.patch("/api/complaints/{complaint_id}")
def update_complaint(complaint_id: int, payload: ComplaintUpdate, db: Session = Depends(get_db)) -> Dict[str, Any]:
    item = db.query(Complaint).filter(Complaint.id == complaint_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Complaint not found")

    if payload.status is not None:
        item.status = payload.status
    if payload.priority is not None:
        item.priority = payload.priority
    if payload.department_name is not None:
        item.department_name = payload.department_name
    if payload.location_text is not None:
        item.location_text = payload.location_text
    if payload.ward is not None:
        item.ward = payload.ward
    if payload.is_recurring is not None:
        item.is_recurring = payload.is_recurring
    item.updated_at = utc_now_iso()

    db.commit()
    db.refresh(item)
    return _complaint_to_dict(item)


@app.post("/api/analysis/run")
def trigger_analysis() -> Dict[str, Any]:
    ensure_initialized()
    return run_analysis(str(DB_PATH))


@app.get("/api/clusters")
def list_clusters(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    clusters = db.query(Cluster).order_by(Cluster.complaint_count.desc()).all()
    out: List[Dict[str, Any]] = []
    for cl in clusters:
        linked = db.query(Complaint).filter(Complaint.cluster_id == cl.id).limit(10).all()
        out.append({
            "id": cl.id,
            "cluster_label": cl.cluster_label,
            "summary": cl.summary,
            "primary_department": cl.primary_department,
            "related_departments": json.loads(cl.related_departments or "[]"),
            "keywords": json.loads(cl.keywords or "[]"),
            "complaint_count": cl.complaint_count,
            "avg_similarity": cl.avg_similarity,
            "ward_focus": cl.ward_focus,
            "center_lat": cl.center_lat,
            "center_lng": cl.center_lng,
            "time_span_days": cl.time_span_days,
            "created_at": cl.created_at,
            "sample_complaints": [_complaint_to_dict(c) for c in linked],
        })
    return out


@app.get("/api/root-causes")
def list_root_causes(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    rcs = db.query(RootCause).order_by(RootCause.confidence_score.desc()).all()
    out: List[Dict[str, Any]] = []
    for rc in rcs:
        rel_ids = json.loads(rc.related_complaint_ids or "[]")
        linked = db.query(Complaint).filter(Complaint.id.in_(rel_ids[:15])).all() if rel_ids else []
        out.append({
            "id": rc.id,
            "cluster_id": rc.cluster_id,
            "hypothesis_title": rc.hypothesis_title,
            "hypothesis_description": rc.hypothesis_description,
            "departments_involved": json.loads(rc.departments_involved or "[]"),
            "supporting_evidence": json.loads(rc.supporting_evidence or "[]"),
            "related_complaint_ids": rel_ids,
            "related_complaints": [_complaint_to_dict(c) for c in linked],
            "confidence_score": rc.confidence_score,
            "recommended_investigation": rc.recommended_investigation,
            "verification_status": rc.verification_status,
            "created_at": rc.created_at,
        })
    return out


@app.get("/api/recommendations")
def list_recommendations(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    recs = db.query(Recommendation).order_by(Recommendation.id.desc()).all()
    return [
        {
            "id": r.id,
            "root_cause_id": r.root_cause_id,
            "cluster_id": r.cluster_id,
            "title": r.title,
            "action_plan": r.action_plan,
            "target_department": r.target_department,
            "priority": r.priority,
            "estimated_impact": r.estimated_impact,
            "status": r.status,
            "reviewed_at": r.reviewed_at,
            "created_at": r.created_at,
        }
        for r in recs
    ]


@app.post("/api/recommendations", status_code=201)
def create_recommendation(payload: RecommendationCreate, db: Session = Depends(get_db)) -> Dict[str, Any]:
    now = utc_now_iso()
    rec = Recommendation(
        root_cause_id=payload.root_cause_id,
        cluster_id=payload.cluster_id,
        title=payload.title.strip(),
        action_plan=payload.action_plan.strip(),
        target_department=payload.target_department.strip(),
        priority=payload.priority,
        estimated_impact=payload.estimated_impact,
        status="Proposed",
        created_at=now,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {
        "id": rec.id,
        "root_cause_id": rec.root_cause_id,
        "cluster_id": rec.cluster_id,
        "title": rec.title,
        "action_plan": rec.action_plan,
        "target_department": rec.target_department,
        "priority": rec.priority,
        "estimated_impact": rec.estimated_impact,
        "status": rec.status,
        "reviewed_at": rec.reviewed_at,
        "created_at": rec.created_at,
    }


@app.post("/api/recommendations/{rec_id}/approve")
def approve_or_reject_recommendation(
    rec_id: int,
    payload: Optional[RecommendationDecision] = None,
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    rec = db.query(Recommendation).filter(Recommendation.id == rec_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Recommendation not found")
    action = (payload.action if payload else "approve").lower()
    rec.status = "Rejected" if action == "reject" else "Approved"
    rec.reviewed_at = utc_now_iso()
    db.commit()
    db.refresh(rec)
    return {
        "id": rec.id,
        "status": rec.status,
        "reviewed_at": rec.reviewed_at,
    }


@app.get("/api/work-orders")
def list_work_orders(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    items = db.query(WorkOrder).order_by(WorkOrder.id.desc()).all()
    return [
        {
            "id": w.id,
            "work_order_code": w.work_order_code,
            "recommendation_id": w.recommendation_id,
            "root_cause_id": w.root_cause_id,
            "title": w.title,
            "description": w.description,
            "assigned_department": w.assigned_department,
            "priority": w.priority,
            "status": w.status,
            "due_date": w.due_date,
            "notes": w.notes,
            "created_at": w.created_at,
            "updated_at": w.updated_at,
        }
        for w in items
    ]


@app.post("/api/work-orders", status_code=201)
def create_work_order(payload: WorkOrderCreate, db: Session = Depends(get_db)) -> Dict[str, Any]:
    now = utc_now_iso()
    num = (db.query(WorkOrder).count() or 0) + 1
    code = f"WO-{num:04d}"
    while db.query(WorkOrder).filter(WorkOrder.work_order_code == code).first():
        num += 1
        code = f"WO-{num:04d}"

    wo = WorkOrder(
        work_order_code=code,
        recommendation_id=payload.recommendation_id,
        root_cause_id=payload.root_cause_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        assigned_department=payload.assigned_department.strip(),
        priority=payload.priority,
        status="Open",
        due_date=payload.due_date,
        notes=payload.notes,
        created_at=now,
        updated_at=now,
    )
    db.add(wo)
    db.commit()
    db.refresh(wo)
    return {
        "id": wo.id,
        "work_order_code": wo.work_order_code,
        "recommendation_id": wo.recommendation_id,
        "root_cause_id": wo.root_cause_id,
        "title": wo.title,
        "description": wo.description,
        "assigned_department": wo.assigned_department,
        "priority": wo.priority,
        "status": wo.status,
        "due_date": wo.due_date,
        "notes": wo.notes,
        "created_at": wo.created_at,
        "updated_at": wo.updated_at,
    }


@app.patch("/api/work-orders/{wo_id}")
def update_work_order(wo_id: int, payload: WorkOrderUpdate, db: Session = Depends(get_db)) -> Dict[str, Any]:
    wo = db.query(WorkOrder).filter(WorkOrder.id == wo_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")

    if payload.status is not None:
        wo.status = payload.status
    if payload.assigned_department is not None:
        wo.assigned_department = payload.assigned_department
    if payload.priority is not None:
        wo.priority = payload.priority
    if payload.notes is not None:
        wo.notes = payload.notes
    if payload.due_date is not None:
        wo.due_date = payload.due_date
    wo.updated_at = utc_now_iso()

    db.commit()
    db.refresh(wo)
    return {
        "id": wo.id,
        "work_order_code": wo.work_order_code,
        "status": wo.status,
        "assigned_department": wo.assigned_department,
        "priority": wo.priority,
        "notes": wo.notes,
        "due_date": wo.due_date,
        "updated_at": wo.updated_at,
    }


@app.get("/api/reports/summary")
def reports_summary(db: Session = Depends(get_db)) -> Dict[str, Any]:
    complaints = db.query(Complaint).all()
    dept_stats: Dict[str, Dict[str, int]] = defaultdict(
        lambda: {"total": 0, "pending": 0, "resolved": 0, "recurring": 0}
    )
    for c in complaints:
        d = dept_stats[c.department_name]
        d["total"] += 1
        if c.status == "Resolved":
            d["resolved"] += 1
        else:
            d["pending"] += 1
        if c.is_recurring:
            d["recurring"] += 1

    clusters = db.query(Cluster).order_by(Cluster.complaint_count.desc()).all()
    root_causes = db.query(RootCause).order_by(RootCause.confidence_score.desc()).all()
    gt_path = resolve_existing_csv("ground_truth.csv")
    evaluation = evaluate_against_ground_truth(str(DB_PATH), str(gt_path))

    return {
        "department_stats": [
            {"department": k, **v} for k, v in sorted(dept_stats.items(), key=lambda x: x[1]["total"], reverse=True)
        ],
        "recurring_total": sum(1 for c in complaints if c.is_recurring),
        "total_complaints": len(complaints),
        "cluster_summary": [
            {
                "id": cl.id,
                "cluster_label": cl.cluster_label,
                "primary_department": cl.primary_department,
                "complaint_count": cl.complaint_count,
                "avg_similarity": cl.avg_similarity,
                "ward_focus": cl.ward_focus,
            }
            for cl in clusters
        ],
        "root_cause_summary": [
            {
                "id": rc.id,
                "hypothesis_title": rc.hypothesis_title,
                "confidence_score": rc.confidence_score,
                "departments_involved": json.loads(rc.departments_involved or "[]"),
                "verification_status": rc.verification_status,
            }
            for rc in root_causes
        ],
        "ground_truth_evaluation": evaluation,
    }


@app.get("/api/reports/export")
def export_complaints_csv(db: Session = Depends(get_db)):
    complaints = db.query(Complaint).order_by(Complaint.id.asc()).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "id",
        "external_id",
        "title",
        "description",
        "department_name",
        "category",
        "status",
        "priority",
        "location_text",
        "ward",
        "latitude",
        "longitude",
        "citizen_name",
        "reported_at",
        "is_recurring",
        "cluster_id",
    ])
    for c in complaints:
        writer.writerow([
            c.id,
            c.external_id,
            c.title,
            c.description,
            c.department_name,
            c.category or "",
            c.status,
            c.priority,
            c.location_text or "",
            c.ward or "",
            c.latitude if c.latitude is not None else "",
            c.longitude if c.longitude is not None else "",
            c.citizen_name or "",
            c.reported_at,
            c.is_recurring,
            c.cluster_id if c.cluster_id is not None else "",
        ])

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=civicpulse_complaints_report.csv"},
    )
