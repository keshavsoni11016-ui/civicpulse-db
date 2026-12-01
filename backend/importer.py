"""
CSV Dataset Importer & Sample Municipal Dataset Generator for CivicPulse AI.
- Reads actual CSV column names dynamically.
- Never inserts duplicate records on repeated imports (keyed on external_id).
- Never fabricates coordinates when missing in CSV.
- Uses output/ground_truth.csv strictly for evaluation, never for training/clustering.
"""

from __future__ import annotations

import csv
import datetime as dt
import os
import random
import sqlite3
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = Path(__file__).resolve().parent
IS_SERVERLESS = bool(os.environ.get("VERCEL") or os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))
OUTPUT_DIR = ROOT_DIR / "output"
WRITABLE_OUTPUT_DIR = Path("/tmp/output") if (IS_SERVERLESS or not os.access(ROOT_DIR, os.W_OK)) else OUTPUT_DIR
COMPLAINTS_CSV = OUTPUT_DIR / "complaints.csv"
GROUND_TRUTH_CSV = OUTPUT_DIR / "ground_truth.csv"


def get_writable_output_dir() -> Path:
    WRITABLE_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    return WRITABLE_OUTPUT_DIR


def resolve_existing_csv(filename: str) -> Path:
    for candidate_dir in (WRITABLE_OUTPUT_DIR, OUTPUT_DIR, BACKEND_DIR / "output"):
        candidate = candidate_dir / filename
        if candidate.exists():
            return candidate
    return WRITABLE_OUTPUT_DIR / filename


def _pick_col(headers: List[str], candidates: Tuple[str, ...]) -> Optional[str]:
    lower_map = {h.strip().lower(): h for h in headers}
    for cand in candidates:
        if cand in lower_map:
            return lower_map[cand]
    return None


def _parse_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.lower() in ("nan", "none", "null", "na", "n/a", ""):
        return None
    try:
        num = float(s)
        if num != num:  # NaN check
            return None
        return num
    except ValueError:
        return None


def _normalize_status(raw: Optional[str]) -> str:
    s = (raw or "").strip().lower()
    if s in ("resolved", "closed", "completed", "done"):
        return "Resolved"
    if s in ("in progress", "in_progress", "assigned", "working", "open"):
        return "In Progress"
    if s in ("escalated", "critical", "reopened"):
        return "Escalated"
    return "Pending"


def _normalize_priority(raw: Optional[str]) -> str:
    s = (raw or "").strip().lower()
    if s in ("critical", "urgent", "p1"):
        return "Critical"
    if s in ("high", "p2"):
        return "High"
    if s in ("low", "p4"):
        return "Low"
    return "Medium"


def _dept_code(dept_name: str) -> str:
    parts = [p[0].upper() for p in dept_name.split() if p]
    return ("".join(parts)[:4] or "DEPT").ljust(3, "X")


def inspect_dataset_files() -> Dict[str, Any]:
    complaints_file = resolve_existing_csv("complaints.csv")
    gt_file = resolve_existing_csv("ground_truth.csv")
    complaints_exists = complaints_file.exists()
    gt_exists = gt_file.exists()
    headers: List[str] = []
    csv_rows = 0

    if complaints_exists:
        with open(complaints_file, "r", encoding="utf-8-sig") as f:
            reader = csv.reader(f)
            headers = next(reader, [])
            csv_rows = sum(1 for _ in reader)

    return {
        "complaints_csv_exists": complaints_exists,
        "ground_truth_csv_exists": gt_exists,
        "complaints_csv_path": str(complaints_file),
        "ground_truth_csv_path": str(gt_file),
        "csv_columns": headers,
        "csv_row_count": csv_rows,
        "missing_files": [
            name
            for name, exists in (
                ("output/complaints.csv", complaints_exists),
                ("output/ground_truth.csv", gt_exists),
            )
            if not exists
        ],
    }


def import_complaints_csv(db_path: str, csv_path: Optional[Path] = None) -> Dict[str, Any]:
    target = csv_path or resolve_existing_csv("complaints.csv")
    if not target.exists():
        return {
            "status": "missing_file",
            "error": f"Dataset file not found: {target}",
            "imported": 0,
            "skipped_duplicates": 0,
        }

    with open(target, "r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        headers = list(reader.fieldnames or [])
        rows = list(reader)

    if not headers:
        return {
            "status": "error",
            "error": "CSV file has no column headers.",
            "imported": 0,
            "skipped_duplicates": 0,
        }

    col_id = _pick_col(headers, ("complaint_id", "external_id", "grievance_id", "ticket_id", "id"))
    col_title = _pick_col(headers, ("title", "subject", "summary", "issue", "complaint_title"))
    col_desc = _pick_col(headers, ("description", "complaint_text", "text", "details", "grievance", "body"))
    if not col_title and not col_desc:
        return {
            "status": "error",
            "error": f"CSV must include a 'title' or 'description' column. Found headers: {', '.join(headers)}",
            "imported": 0,
            "skipped_duplicates": 0,
        }
    col_dept = _pick_col(headers, ("department", "department_name", "dept", "agency"))
    col_cat = _pick_col(headers, ("category", "sub_category", "issue_type", "type"))
    col_status = _pick_col(headers, ("status", "state", "resolution_status"))
    col_prio = _pick_col(headers, ("priority", "severity", "urgency"))
    col_loc = _pick_col(headers, ("location", "location_text", "address", "landmark", "area"))
    col_ward = _pick_col(headers, ("ward", "zone", "sector", "district"))
    col_lat = _pick_col(headers, ("latitude", "lat", "y"))
    col_lng = _pick_col(headers, ("longitude", "lon", "lng", "long", "x"))
    col_citizen = _pick_col(headers, ("citizen_name", "reporter", "complainant", "name"))
    col_time = _pick_col(headers, ("reported_at", "created_at", "timestamp", "date", "submitted_at"))

    now_iso = dt.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()

    existing_ext = {
        r[0]
        for r in cur.execute("SELECT external_id FROM complaints WHERE external_id IS NOT NULL").fetchall()
    }
    dept_cache = {
        r[1]: r[0] for r in cur.execute("SELECT id, name FROM departments").fetchall()
    }

    imported = 0
    skipped = 0

    for idx, row in enumerate(rows, start=1):
        ext_id = (row.get(col_id) if col_id else None) or f"CSV-{idx:04d}"
        ext_id = str(ext_id).strip()
        if ext_id in existing_ext:
            skipped += 1
            continue

        desc = str((row.get(col_desc) if col_desc else "") or "").strip()
        title = str((row.get(col_title) if col_title else "") or "").strip()
        if not title and desc:
            title = (desc[:72] + "...") if len(desc) > 72 else desc
        if not desc and title:
            desc = title
        if not title and not desc:
            continue

        dept_name = str((row.get(col_dept) if col_dept else "") or "Municipal Operations").strip() or "Municipal Operations"
        if dept_name not in dept_cache:
            cur.execute(
                "INSERT INTO departments (name, code, created_at) VALUES (?, ?, ?)",
                (dept_name, _dept_code(dept_name), now_iso),
            )
            dept_cache[dept_name] = cur.lastrowid

        dept_id = dept_cache[dept_name]
        category = str((row.get(col_cat) if col_cat else "") or "").strip() or None
        status = _normalize_status(row.get(col_status) if col_status else None)
        priority = _normalize_priority(row.get(col_prio) if col_prio else None)
        location_text = str((row.get(col_loc) if col_loc else "") or "").strip() or None
        ward = str((row.get(col_ward) if col_ward else "") or "").strip() or None
        lat = _parse_float(row.get(col_lat)) if col_lat else None
        lng = _parse_float(row.get(col_lng)) if col_lng else None
        citizen_name = str((row.get(col_citizen) if col_citizen else "") or "").strip() or None
        reported_at = str((row.get(col_time) if col_time else "") or now_iso).strip() or now_iso

        cur.execute(
            """
            INSERT INTO complaints (
                external_id, title, description, department_id, department_name,
                category, status, priority, location_text, ward,
                latitude, longitude, citizen_name, reported_at,
                is_recurring, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (
                ext_id,
                title,
                desc,
                dept_id,
                dept_name,
                category,
                status,
                priority,
                location_text,
                ward,
                lat,
                lng,
                citizen_name,
                reported_at,
                now_iso,
                now_iso,
            ),
        )
        existing_ext.add(ext_id)
        imported += 1

    conn.commit()
    conn.close()
    return {
        "status": "ok",
        "columns_detected": headers,
        "imported": imported,
        "skipped_duplicates": skipped,
    }


def generate_sample_dataset(db_path: str, total: int = 500) -> Dict[str, Any]:
    """
    Creates a realistic 500-complaint municipal dataset at output/complaints.csv
    and output/ground_truth.csv (or /tmp/output on read-only serverless filesystems),
    then imports it into SQLite.
    """
    out_dir = get_writable_output_dir()
    complaints_target = out_dir / "complaints.csv"
    gt_target = out_dir / "ground_truth.csv"
    rng = random.Random(42)

    scenarios = [
        {
            "gt_cause": "RC_SUBSURFACE_WATER_LEAK_WARD4",
            "ward": "Ward 4 - Indiranagar Link",
            "lat": 12.9718,
            "lng": 77.6412,
            "location_pool": ["12th Main Junction", "100ft Link Road", "CMH Corner", "ESI Cross"],
            "templates": [
                ("Roads & Bridges", "Pothole & Asphalt Cave-in", "Deep crater pothole reappeared after recent patch work near water valve chamber, asphalt sinking under traffic."),
                ("Roads & Bridges", "Recurring Road Subsidence", "Road surface cracking and caving inward along the curb line despite two repairs last month."),
                ("Water Supply", "Underground Pipe Leakage", "Continuous clean water seepage bubbling through pavement joints and pooling along the road shoulder."),
                ("Water Supply", "Low Pressure & Mainline Leak", "Suspected underground water mainline joint leak causing damp patches on the adjacent road."),
            ],
            "count": 110,
        },
        {
            "gt_cause": "RC_STORMWATER_DRAIN_SILTING_WARD7",
            "ward": "Ward 7 - Koramangala Basin",
            "lat": 12.9352,
            "lng": 77.6245,
            "location_pool": ["80ft Road Drain", "Sony Signal Basin", "4th Block Market", "ST Bed Cross"],
            "templates": [
                ("Stormwater Drainage", "Blocked Storm Drain Overflow", "Stormwater drain choked with silt and plastic debris overflowing onto the carriageway after brief showers."),
                ("Stormwater Drainage", "Clogged Catch Basin & Flooding", "Knee-deep waterlogging at junction due to silted catch basin grating and backed-up culvert."),
                ("Roads & Bridges", "Waterlogged Asphalt Stripping", "Standing drainage water eroding road surface and creating hazardous gravel patches near signal."),
                ("Solid Waste Management", "Drain Inlet Litter Accumulation", "Unsecured commercial waste blowing into storm inlets and obstructing drainage flow."),
            ],
            "count": 105,
        },
        {
            "gt_cause": "RC_STREETLIGHT_FEEDER_FAULT_WARD12",
            "ward": "Ward 12 - Jayanagar Corridor",
            "lat": 12.9299,
            "lng": 77.5838,
            "location_pool": ["4th T Block Avenue", "South End Circle", "11th Main Stretch", "Madhavan Park Lane"],
            "templates": [
                ("Street Lighting", "Consecutive Streetlights Outage", "Twelve LED streetlights along the main avenue dark for four consecutive nights creating safety risk."),
                ("Street Lighting", "Flickering Poles & Feeder Trip", "Entire row of streetlamps flickering and tripping at dusk whenever humidity rises."),
                ("Electrical Maintenance", "Feeder Pillar Moisture Fault", "Corroded feeder pillar junction box sparking intermittently and cutting power to street lighting circuit."),
            ],
            "count": 90,
        },
        {
            "gt_cause": "RC_WASTE_ROUTE_BOTTLENECK_WARD9",
            "ward": "Ward 9 - Shivajinagar Market",
            "lat": 12.9857,
            "lng": 77.6057,
            "location_pool": ["Russell Market Gate", "Broadway Lane", "Commercial Cross", "Bus Stand Perimeter"],
            "templates": [
                ("Solid Waste Management", "Overflowing Community Waste Bin", "Market waste bin overflowing onto footpath every afternoon due to missed afternoon compaction pickup."),
                ("Solid Waste Management", "Uncollected Garbage Pile", "Mixed organic and market refuse piling up for three days causing foul odor and stray animal scavenging."),
                ("Public Health & Sanitation", "Vector Breeding & Drain Odor", "Stagnant leachate from uncollected garbage pile breeding mosquitoes near residential lane."),
            ],
            "count": 95,
        },
    ]

    isolated_templates = [
        ("Parks & Horticulture", "Fallen Tree Branch on Footpath", "Overgrown avenue tree branch obstructing pedestrian walkway after gusty winds.", "Ward 2 - Malleswaram", 13.0031, 77.5643),
        ("Building & Zoning", "Unauthorized Construction Debris", "Construction sand and rubble dumped on public setback blocking driveway access.", "Ward 5 - Whitefield East", 12.9698, 77.7499),
        ("Traffic Engineering", "Damaged Pedestrian Signal Button", "Crosswalk push-button unresponsive at school zone intersection.", "Ward 10 - Rajajinagar", 12.9982, 77.5530),
        ("Water Supply", "Irregular Valve Timing", "Morning water supply delayed by two hours on elevated street.", "Ward 3 - Hebbal", 13.0358, 77.5970),
        ("Roads & Bridges", "Missing Reflective Road Studs", "Lane divider reflectors worn out on curve causing night visibility issue.", "Ward 14 - Banashankari", 12.9255, 77.5468),
        ("Parks & Horticulture", "Broken Park Bench Slats", "Wooden slats cracked on perimeter seating near jogging track.", "Ward 1 - Yelahanka", 13.1007, 77.5963),
        ("Traffic Engineering", "Faded Zebra Crossing Paint", "Pedestrian crosswalk stripes barely visible outside hospital gate.", "Ward 6 - Marathahalli", 12.9591, 77.6974),
        ("Building & Zoning", "Blocked Public Alleyway Encroachment", "Temporary scaffolding extending onto public pedestrian lane.", "Ward 8 - HSR Sector", 12.9121, 77.6446),
        ("Public Health & Sanitation", "Stray Dog Sterilization Request", "Request for municipal animal welfare team inspection near market corner.", "Ward 11 - Vijayanagar", 12.9719, 77.5301),
        ("Electrical Maintenance", "Exposed Meter Box Latch", "Feeder kiosk door latch broken at park entrance requiring padlock replacement.", "Ward 13 - Basavanagudi", 12.9406, 77.5738),
        ("Roads & Bridges", "Damaged Speed Breaker Marker", "Rumble strip yellow paint chipped near residential gate.", "Ward 15 - BTM Layout", 12.9166, 77.6101),
        ("Parks & Horticulture", "Dry Shrubbery Pruning Needed", "Hedge overgrowth blocking corner sightline at minor lane.", "Ward 16 - JP Nagar", 12.9063, 77.5857),
    ]

    statuses = ["Pending", "Pending", "In Progress", "Resolved", "Escalated"]
    priorities = ["Medium", "High", "Critical", "Low"]
    citizens = ["Aarav Sharma", "Priya Nair", "Rohan Kulkarni", "Meera Iyer", "Vikram Desai", "Ananya Rao", "Karthik Menon", "Sneha Joshi"]

    base_date = dt.datetime(2026, 10, 15, 9, 0, 0)
    complaint_rows: List[Dict[str, Any]] = []
    gt_rows: List[Dict[str, Any]] = []

    idx = 1
    for sc in scenarios:
        for _ in range(sc["count"]):
            dept, title, desc = rng.choice(sc["templates"])
            loc = rng.choice(sc["location_pool"])
            # ~10% intentionally missing coordinates to test unavailable-location handling faithfully
            missing_geo = rng.random() < 0.10
            lat = "" if missing_geo else round(sc["lat"] + rng.uniform(-0.0045, 0.0045), 6)
            lng = "" if missing_geo else round(sc["lng"] + rng.uniform(-0.0045, 0.0045), 6)
            rep_dt = (base_date + dt.timedelta(days=rng.randint(0, 44), hours=rng.randint(0, 23))).isoformat() + "Z"

            cid = f"CMP-{idx:04d}"
            complaint_rows.append({
                "complaint_id": cid,
                "title": f"{title} at {loc}",
                "description": f"{desc} Reported near {loc}, {sc['ward']}.",
                "department": dept,
                "category": title,
                "status": rng.choice(statuses),
                "priority": rng.choice(priorities),
                "location": loc,
                "ward": sc["ward"],
                "latitude": lat,
                "longitude": lng,
                "citizen_name": rng.choice(citizens),
                "reported_at": rep_dt,
            })
            gt_rows.append({
                "complaint_id": cid,
                "true_root_cause": sc["gt_cause"],
                "department": dept,
            })
            idx += 1

    while len(complaint_rows) < total:
        dept, title, desc, ward, base_lat, base_lng = rng.choice(isolated_templates)
        missing_geo = rng.random() < 0.12
        lat = "" if missing_geo else round(base_lat + rng.uniform(-0.008, 0.008), 6)
        lng = "" if missing_geo else round(base_lng + rng.uniform(-0.008, 0.008), 6)
        rep_dt = (base_date + dt.timedelta(days=rng.randint(0, 44), hours=rng.randint(0, 23))).isoformat() + "Z"

        cid = f"CMP-{idx:04d}"
        complaint_rows.append({
            "complaint_id": cid,
            "title": title,
            "description": f"{desc} Located in {ward}.",
            "department": dept,
            "category": title,
            "status": rng.choice(statuses),
            "priority": rng.choice(priorities),
            "location": ward.split(" - ")[-1],
            "ward": ward,
            "latitude": lat,
            "longitude": lng,
            "citizen_name": rng.choice(citizens),
            "reported_at": rep_dt,
        })
        gt_rows.append({
            "complaint_id": cid,
            "true_root_cause": f"ISOLATED_{dept.upper().replace(' ', '_')}",
            "department": dept,
        })
        idx += 1

    with open(complaints_target, "w", newline="", encoding="utf-8") as f:
        fieldnames = list(complaint_rows[0].keys())
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(complaint_rows)

    with open(gt_target, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["complaint_id", "true_root_cause", "department"])
        writer.writeheader()
        writer.writerows(gt_rows)

    import_res = import_complaints_csv(db_path, complaints_target)
    return {
        "status": "generated_and_imported",
        "generated_rows": len(complaint_rows),
        "import_result": import_res,
    }
