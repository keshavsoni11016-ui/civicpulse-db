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
    from .ai_engine import (
        compute_ai_intelligence,
        evaluate_against_ground_truth,
        find_similar_complaints,
        launch_demo_scenario,
        reset_demo_scenario,
        run_analysis,
    )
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
        DemoLaunchRequest,
        RecommendationCreate,
        RecommendationDecision,
        RootCauseVerify,
        WorkOrderCreate,
        WorkOrderUpdate,
    )
except ImportError:
    from ai_engine import (
        compute_ai_intelligence,
        evaluate_against_ground_truth,
        find_similar_complaints,
        launch_demo_scenario,
        reset_demo_scenario,
        run_analysis,
    )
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
        DemoLaunchRequest,
        RecommendationCreate,
        RecommendationDecision,
        RootCauseVerify,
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


@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response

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
    if payload.fileType not in ("complaints", "ground_truth"):
        raise HTTPException(status_code=400, detail="fileType must be 'complaints' or 'ground_truth'.")
    target_name = "ground_truth.csv" if payload.fileType == "ground_truth" else "complaints.csv"
    target_path = get_writable_output_dir() / target_name
    target_path.write_text(payload.csvContent, encoding="utf-8")
    if target_name == "complaints.csv":
        res = import_complaints_csv(str(DB_PATH), target_path)
        return {"saved_to": f"output/{target_name}", "import_result": res}
    return {"saved_to": f"output/{target_name}", "status": "saved"}


@app.get("/api/dashboard/summary")
def dashboard_summary(
    days: Optional[str] = "all",
    department: Optional[str] = "All",
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    import datetime as dt

    days_param = (days or "all").strip().lower()
    dept_param = (department or "All").strip()

    all_complaints = db.query(Complaint).order_by(Complaint.id.desc()).all()
    all_depts_list = sorted({c.department_name for c in all_complaints if c.department_name})

    complaints = all_complaints
    if dept_param and dept_param != "All":
        complaints = [c for c in complaints if c.department_name == dept_param]

    if days_param in ("7", "14", "30") and all_complaints:
        dates = [str(c.reported_at or c.created_at)[:10] for c in all_complaints if (c.reported_at or c.created_at)]
        max_day = max(dates) if dates else dt.datetime.utcnow().strftime("%Y-%m-%d")
        try:
            anchor = dt.datetime.strptime(max_day, "%Y-%m-%d")
        except ValueError:
            anchor = dt.datetime.utcnow()
        cutoff = (anchor - dt.timedelta(days=int(days_param))).strftime("%Y-%m-%d")
        complaints = [c for c in complaints if str(c.reported_at or c.created_at)[:10] >= cutoff]

    total = len(complaints)
    pending = sum(1 for c in complaints if c.status in ("Pending", "In Progress", "Escalated"))
    resolved = sum(1 for c in complaints if c.status == "Resolved")
    recurring = sum(1 for c in complaints if c.is_recurring)
    repeat_pct = round((recurring / total) * 100, 1) if total > 0 else 0.0

    all_clusters = db.query(Cluster).all()
    filtered_clusters = (
        [cl for cl in all_clusters if dept_param in json.loads(cl.related_departments or "[]")]
        if (dept_param and dept_param != "All")
        else all_clusters
    )
    clusters_count = len(filtered_clusters)
    cross_dept_correlations = sum(
        1 for cl in filtered_clusters if len(json.loads(cl.related_departments or "[]")) >= 2
    )

    all_root_causes = db.query(RootCause).order_by(RootCause.confidence_score.desc()).all()
    root_causes = (
        [rc for rc in all_root_causes if dept_param in json.loads(rc.departments_involved or "[]")]
        if (dept_param and dept_param != "All")
        else all_root_causes
    )
    root_causes_count = len(root_causes)
    recommendations = db.query(Recommendation).order_by(Recommendation.id.desc()).limit(5).all()
    work_orders = db.query(WorkOrder).order_by(WorkOrder.id.desc()).all()
    open_work_orders = sum(
        1
        for w in work_orders
        if w.status != "Completed"
        and (not dept_param or dept_param == "All" or dept_param.lower() in (w.assigned_department or "").lower())
    )

    dept_counter: Counter[str] = Counter(c.department_name for c in complaints)
    department_wise = [
        {"department": dept, "count": cnt}
        for dept, cnt in dept_counter.most_common()
    ]

    trend_buckets: Dict[str, Dict[str, int]] = defaultdict(lambda: {"total": 0, "resolved": 0, "recurring": 0})
    ward_stats: Dict[str, Dict[str, Any]] = {}
    for c in complaints:
        day = (c.reported_at or c.created_at)[:10]
        trend_buckets[day]["total"] += 1
        if c.status == "Resolved":
            trend_buckets[day]["resolved"] += 1
        if c.is_recurring:
            trend_buckets[day]["recurring"] += 1

        ward_name = (c.ward or c.location_text or "Unassigned Area").strip()
        if ward_name not in ward_stats:
            ward_stats[ward_name] = {
                "ward": ward_name,
                "total": 0,
                "recurring": 0,
                "resolved": 0,
                "escalated": 0,
                "pending": 0,
                "depts": Counter(),
            }
        ws = ward_stats[ward_name]
        ws["total"] += 1
        if c.is_recurring:
            ws["recurring"] += 1
        if c.status == "Resolved":
            ws["resolved"] += 1
        else:
            ws["pending"] += 1
        if c.status == "Escalated":
            ws["escalated"] += 1
        ws["depts"][c.department_name] += 1

    ward_distribution = [
        {
            "ward": v["ward"],
            "total": v["total"],
            "recurring": v["recurring"],
            "resolved": v["resolved"],
        }
        for v in sorted(ward_stats.values(), key=lambda x: x["total"], reverse=True)[:10]
    ]

    high_risk_areas = []
    for v in ward_stats.values():
        t = v["total"] or 1
        rec_share = v["recurring"] / t
        pend_share = v["pending"] / t
        raw = min(0.45, rec_share * 0.45) + min(0.30, pend_share * 0.30) + min(0.25, v["escalated"] * 0.04)
        if v["recurring"] >= 10:
            raw += 0.1
        risk_score = round(min(0.98, max(0.1, raw)), 2)
        level = "High" if (risk_score >= 0.65 or v["recurring"] >= 12) else ("Medium" if (risk_score >= 0.38 or v["recurring"] >= 4) else "Low")
        high_risk_areas.append({
            "ward": v["ward"],
            "total": v["total"],
            "recurring": v["recurring"],
            "escalated": v["escalated"],
            "risk_level": level,
            "risk_score": risk_score,
            "primary_department": v["depts"].most_common(1)[0][0] if v["depts"] else "Municipal Operations",
        })
    high_risk_areas.sort(key=lambda x: (x["risk_score"], x["recurring"]), reverse=True)

    complaint_trends = [
        {"date": d, "total": v["total"], "resolved": v["resolved"], "recurring": v["recurring"]}
        for d, v in sorted(trend_buckets.items())[-30:]
    ]

    priority_alerts = [
        _complaint_to_dict(c)
        for c in complaints
        if c.status != "Resolved" and (c.priority in ("Critical", "High") or c.status == "Escalated")
    ][:6]

    latest_ai_insights = [
        {
            "id": rc.id,
            "hypothesis_title": rc.hypothesis_title,
            "confidence_score": rc.confidence_score,
            "departments_involved": json.loads(rc.departments_involved or "[]"),
            "verification_status": rc.verification_status,
            "related_count": len(json.loads(rc.related_complaint_ids or "[]")),
        }
        for rc in root_causes[:4]
    ]

    recent_activity: List[Dict[str, Any]] = []
    for wo in work_orders[:4]:
        recent_activity.append({
            "type": "work_order",
            "title": f"{wo.work_order_code}: {wo.title}",
            "detail": f"{wo.assigned_department} · {wo.status}",
            "timestamp": wo.updated_at or wo.created_at,
        })
    for rec in recommendations[:3]:
        recent_activity.append({
            "type": "recommendation",
            "title": rec.title,
            "detail": f"Recommendation {rec.status} · {rec.target_department}",
            "timestamp": rec.reviewed_at or rec.created_at,
        })
    for rc in root_causes[:2]:
        recent_activity.append({
            "type": "root_cause",
            "title": rc.hypothesis_title,
            "detail": f"{int(round(rc.confidence_score * 100))}% confidence hypothesis",
            "timestamp": rc.created_at,
        })
    for c in complaints[:4]:
        recent_activity.append({
            "type": "complaint",
            "title": f"[{c.external_id or c.id}] {c.title}",
            "detail": f"{c.department_name} · {c.status}",
            "timestamp": c.updated_at or c.created_at,
        })
    recent_activity.sort(key=lambda x: x["timestamp"] or "", reverse=True)

    recent = [_complaint_to_dict(c) for c in complaints[:8]]

    all_recs = db.query(Recommendation).all()
    hotspot_clusters = [cl for cl in filtered_clusters if (cl.complaint_count or 0) >= 3]
    rec_by_cluster = {r.cluster_id: r for r in all_recs if r.cluster_id is not None}
    wo_by_rc = {w.root_cause_id: w for w in work_orders if w.root_cause_id is not None}
    rc_by_cluster = {rc.cluster_id: rc for rc in all_root_causes if rc.cluster_id is not None}

    estimated_avoided = 0
    for cl in filtered_clusters:
        cl_size = int(cl.complaint_count or 0)
        linked_rec = rec_by_cluster.get(cl.id)
        linked_rc = rc_by_cluster.get(cl.id)
        has_wo = bool(linked_rc and linked_rc.id in wo_by_rc)
        if has_wo or (linked_rec and linked_rec.status == "Approved"):
            estimated_avoided += int(round(cl_size * 0.72))
        elif linked_rec and linked_rec.status == "Proposed":
            estimated_avoided += int(round(cl_size * 0.45))

    estimated_avoided = min(recurring, estimated_avoided)
    approved_actions = sum(1 for r in all_recs if r.status == "Approved")
    completed_wos = sum(1 for w in work_orders if w.status == "Completed")
    reduction_pct = int(round((estimated_avoided / recurring) * 100)) if recurring > 0 else 0
    high_risk_count = sum(1 for a in high_risk_areas if a["risk_level"] == "High")

    prevention_impact = {
        "repeat_complaints": recurring,
        "recurring_hotspots": len(hotspot_clusters),
        "high_risk_areas": high_risk_count,
        "preventive_actions_total": len(all_recs),
        "approved_preventive_actions": approved_actions,
        "active_work_orders": open_work_orders,
        "completed_work_orders": completed_wos,
        "estimated_complaints_avoided": estimated_avoided,
        "estimated_repeat_reduction_pct": reduction_pct,
        "is_simulated_estimate": True,
        "methodology_note": (
            "Simulated estimate calculated dynamically from SQLite recurring cluster sizes "
            "(72% modeled recurrence interruption for approved/dispatched plans, 45% potential for proposed plans)."
        ),
    }

    return {
        "total_complaints": total,
        "pending_complaints": pending,
        "resolved_complaints": resolved,
        "recurring_complaints": recurring,
        "repeat_complaint_pct": repeat_pct,
        "ai_clusters": clusters_count,
        "cross_department_correlations": cross_dept_correlations,
        "root_cause_alerts": root_causes_count,
        "open_work_orders": open_work_orders,
        "high_risk_count": high_risk_count,
        "departments_list": all_depts_list,
        "active_filters": {
            "days": days_param,
            "department": dept_param,
        },
        "prevention_impact": prevention_impact,
        "department_wise": department_wise,
        "ward_distribution": ward_distribution,
        "high_risk_areas": high_risk_areas[:6],
        "complaint_trends": complaint_trends,
        "recent_complaints": recent,
        "priority_alerts": priority_alerts,
        "recent_activity": recent_activity[:8],
        "latest_ai_insights": latest_ai_insights,
        "dataset": inspect_dataset_files(),
    }


@app.get("/api/complaints")
def list_complaints(
    search: Optional[str] = None,
    department: Optional[str] = None,
    ward: Optional[str] = None,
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
    if ward and ward.strip().lower() != "all":
        w = ward.strip().lower()
        rows = [
            r
            for r in rows
            if w in (r.ward or "").lower() or w in (r.location_text or "").lower()
        ]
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
                "primary_department": cluster.primary_department,
                "avg_similarity": cluster.avg_similarity,
            }
            if cluster
            else None
        )
    data["similar_complaints"] = find_similar_complaints(str(DB_PATH), complaint_id, top_k=5)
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
        clean_dept = payload.department_name.strip()
        if clean_dept != item.department_name:
            dept = db.query(Department).filter(Department.name == clean_dept).first()
            if not dept:
                code = "".join(w[0].upper() for w in clean_dept.split() if w)[:4] or "DEPT"
                dept = Department(name=clean_dept, code=code, created_at=utc_now_iso())
                db.add(dept)
                db.flush()
            item.department_id = dept.id
            item.department_name = dept.name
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


@app.get("/api/ai/intelligence")
def get_ai_intelligence() -> Dict[str, Any]:
    ensure_initialized()
    return compute_ai_intelligence(str(DB_PATH))


@app.post("/api/demo/launch")
def launch_demo(payload: Optional[DemoLaunchRequest] = None) -> Dict[str, Any]:
    ensure_initialized()
    scenario = payload.scenario if payload else "road_water"
    return launch_demo_scenario(str(DB_PATH), scenario=scenario)


@app.post("/api/demo/reset")
def reset_demo() -> Dict[str, Any]:
    ensure_initialized()
    return reset_demo_scenario(str(DB_PATH))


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


@app.patch("/api/root-causes/{rc_id}/verify")
def verify_root_cause(
    rc_id: int,
    payload: RootCauseVerify,
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    rc = db.query(RootCause).filter(RootCause.id == rc_id).first()
    if not rc:
        raise HTTPException(status_code=404, detail="Root-cause hypothesis not found")
    note = payload.note.strip() if payload.note else ""
    if payload.decision == "verify":
        rc.verification_status = f"Verified by Field Engineer — {note}" if note else "Verified by Field Engineer"
    elif payload.decision == "dispute":
        rc.verification_status = f"Disputed — Requires Re-Evaluation ({note})" if note else "Disputed — Requires Re-Evaluation"
    else:
        rc.verification_status = "Hypothesis — Requires Human Verification"
    db.commit()
    db.refresh(rc)
    return {
        "id": rc.id,
        "cluster_id": rc.cluster_id,
        "hypothesis_title": rc.hypothesis_title,
        "hypothesis_description": rc.hypothesis_description,
        "departments_involved": json.loads(rc.departments_involved or "[]"),
        "supporting_evidence": json.loads(rc.supporting_evidence or "[]"),
        "related_complaint_ids": json.loads(rc.related_complaint_ids or "[]"),
        "confidence_score": rc.confidence_score,
        "recommended_investigation": rc.recommended_investigation,
        "verification_status": rc.verification_status,
        "created_at": rc.created_at,
    }


@app.get("/api/recommendations")
def list_recommendations(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    recs = db.query(Recommendation).order_by(Recommendation.id.desc()).all()
    rc_map = {rc.id: rc for rc in db.query(RootCause).all()}
    out: List[Dict[str, Any]] = []
    for r in recs:
        rc = rc_map.get(r.root_cause_id) if r.root_cause_id else None
        linked_complaints: List[Dict[str, Any]] = []
        if rc and rc.related_complaint_ids:
            rel_ids = json.loads(rc.related_complaint_ids or "[]")[:4]
            if rel_ids:
                linked_complaints = [
                    {
                        "id": c.id,
                        "external_id": c.external_id,
                        "title": c.title,
                        "department_name": c.department_name,
                        "status": c.status,
                    }
                    for c in db.query(Complaint).filter(Complaint.id.in_(rel_ids)).all()
                ]
        elif r.cluster_id:
            linked_complaints = [
                {
                    "id": c.id,
                    "external_id": c.external_id,
                    "title": c.title,
                    "department_name": c.department_name,
                    "status": c.status,
                }
                for c in db.query(Complaint).filter(Complaint.cluster_id == r.cluster_id).limit(4).all()
            ]
        out.append({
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
            "root_cause_title": rc.hypothesis_title if rc else None,
            "confidence_score": rc.confidence_score if rc else None,
            "related_complaints": linked_complaints,
        })
    return out


@app.post("/api/recommendations", status_code=201)
def create_recommendation(payload: RecommendationCreate, db: Session = Depends(get_db)) -> Dict[str, Any]:
    if payload.root_cause_id is not None:
        if not db.query(RootCause).filter(RootCause.id == payload.root_cause_id).first():
            raise HTTPException(status_code=400, detail="Referenced root_cause_id does not exist.")
    if payload.cluster_id is not None:
        if not db.query(Cluster).filter(Cluster.id == payload.cluster_id).first():
            raise HTTPException(status_code=400, detail="Referenced cluster_id does not exist.")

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
    if payload.recommendation_id is not None:
        if not db.query(Recommendation).filter(Recommendation.id == payload.recommendation_id).first():
            raise HTTPException(status_code=400, detail="Referenced recommendation_id does not exist.")
    if payload.root_cause_id is not None:
        if not db.query(RootCause).filter(RootCause.id == payload.root_cause_id).first():
            raise HTTPException(status_code=400, detail="Referenced root_cause_id does not exist.")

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


def _safe_csv_cell(val: Any) -> Any:
    if val is None:
        return ""
    if isinstance(val, (int, float, bool)):
        return val
    s = str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{s}"
    return s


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
            _safe_csv_cell(c.external_id),
            _safe_csv_cell(c.title),
            _safe_csv_cell(c.description),
            _safe_csv_cell(c.department_name),
            _safe_csv_cell(c.category or ""),
            _safe_csv_cell(c.status),
            _safe_csv_cell(c.priority),
            _safe_csv_cell(c.location_text or ""),
            _safe_csv_cell(c.ward or ""),
            c.latitude if c.latitude is not None else "",
            c.longitude if c.longitude is not None else "",
            _safe_csv_cell(c.citizen_name or ""),
            _safe_csv_cell(c.reported_at),
            c.is_recurring,
            c.cluster_id if c.cluster_id is not None else "",
        ])

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=civicpulse_complaints_report.csv"},
    )
