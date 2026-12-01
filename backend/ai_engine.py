"""
CivicPulse AI – Nivaran Intelligence
AI Clustering, Cross-Department Root-Cause Inference, and Ground-Truth Evaluation Engine.

Uses pandas + scikit-learn (TfidfVectorizer, cosine_similarity, DBSCAN) when available,
and falls back cleanly to a pure-Python TF-IDF + Cosine Similarity + Spatial-Temporal DBSCAN
implementation when ML libraries are not installed.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import math
import os
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    import numpy as np  # type: ignore
    import pandas as pd  # type: ignore
    from sklearn.cluster import DBSCAN  # type: ignore
    from sklearn.feature_extraction.text import TfidfVectorizer  # type: ignore
    from sklearn.metrics import adjusted_rand_score  # type: ignore
    from sklearn.metrics.pairwise import cosine_similarity  # type: ignore

    HAS_SKLEARN = True
except Exception:
    HAS_SKLEARN = False


STOP_WORDS = {
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "by", "from", "as", "is", "was", "are", "were", "been", "be", "has",
    "have", "had", "this", "that", "these", "those", "it", "its", "near", "around",
    "since", "days", "week", "weeks", "very", "urgent", "please", "kindly", "issue",
    "problem", "complaint", "reported", "citizens", "residents", "area", "zone",
    "sector", "ward", "road", "street", "causing", "severe", "multiple", "times",
}


def tokenize(text: str) -> List[str]:
    clean = re.sub(r"[^a-z0-9\s]", " ", (text or "").lower())
    tokens = [t for t in clean.split() if len(t) > 2 and t not in STOP_WORDS]
    bigrams = [f"{tokens[i]}_{tokens[i+1]}" for i in range(len(tokens) - 1)]
    return tokens + bigrams


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def parse_timestamp(value: Optional[str]) -> Optional[dt.datetime]:
    if not value:
        return None
    raw = str(value).strip()
    for fmt in (
        "%Y-%m-%dT%H:%M:%S.%fZ",
        "%Y-%m-%dT%H:%M:%SZ",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
    ):
        try:
            return dt.datetime.strptime(raw[:26], fmt)
        except ValueError:
            continue
    try:
        return dt.datetime.fromisoformat(raw.replace("Z", "+00:00")).replace(tzinfo=None)
    except Exception:
        return None


def compute_pure_tfidf_similarity(docs: List[str]) -> Tuple[List[List[float]], List[List[Tuple[str, float]]]]:
    tokenized = [tokenize(d) for d in docs]
    n = len(docs)
    df: Counter[str] = Counter()
    for toks in tokenized:
        for t in set(toks):
            df[t] += 1

    idf: Dict[str, float] = {
        term: math.log((1.0 + n) / (1.0 + freq)) + 1.0
        for term, freq in df.items()
    }

    vectors: List[Dict[str, float]] = []
    top_terms_per_doc: List[List[Tuple[str, float]]] = []
    for toks in tokenized:
        tf = Counter(toks)
        vec: Dict[str, float] = {}
        norm_sq = 0.0
        for term, count in tf.items():
            weight = (1.0 + math.log(count)) * idf.get(term, 1.0)
            vec[term] = weight
            norm_sq += weight * weight
        norm = math.sqrt(norm_sq) or 1.0
        for term in vec:
            vec[term] /= norm
        vectors.append(vec)
        top_terms_per_doc.append(sorted(vec.items(), key=lambda x: x[1], reverse=True)[:10])

    # Inverted index for fast sparse dot products
    inv_idx: Dict[str, List[Tuple[int, float]]] = defaultdict(list)
    for idx, vec in enumerate(vectors):
        for term, val in vec.items():
            inv_idx[term].append((idx, val))

    sim_matrix = [[0.0] * n for _ in range(n)]
    for i, vec in enumerate(vectors):
        sim_matrix[i][i] = 1.0
        scores: Dict[int, float] = defaultdict(float)
        for term, val in vec.items():
            for j, val_j in inv_idx[term]:
                if j > i:
                    scores[j] += val * val_j
        for j, s in scores.items():
            clamped = max(0.0, min(1.0, s))
            sim_matrix[i][j] = clamped
            sim_matrix[j][i] = clamped

    return sim_matrix, top_terms_per_doc


def pure_dbscan(dist_matrix: List[List[float]], eps: float, min_samples: int) -> List[int]:
    n = len(dist_matrix)
    labels = [-2] * n  # -2 unvisited, -1 noise
    cluster_id = 0

    def region_query(idx: int) -> List[int]:
        return [j for j in range(n) if dist_matrix[idx][j] <= eps]

    for i in range(n):
        if labels[i] != -2:
            continue
        neighbors = region_query(i)
        if len(neighbors) < min_samples:
            labels[i] = -1
            continue

        labels[i] = cluster_id
        queue = list(neighbors)
        q_idx = 0
        while q_idx < len(queue):
            nb = queue[q_idx]
            q_idx += 1
            if labels[nb] == -1:
                labels[nb] = cluster_id
            elif labels[nb] == -2:
                labels[nb] = cluster_id
                nb_neighbors = region_query(nb)
                if len(nb_neighbors) >= min_samples:
                    for cand in nb_neighbors:
                        if labels[cand] in (-2, -1) and cand not in queue:
                            queue.append(cand)
        cluster_id += 1

    return labels


def infer_root_cause_pattern(
    depts: List[str],
    keywords: List[str],
    ward_focus: str,
    complaint_count: int,
    avg_sim: float,
    has_geo: bool,
) -> Dict[str, Any]:
    dept_blob = " ".join(depts).lower()
    kw_blob = " ".join(keywords).lower()
    unique_depts = sorted(set(depts))

    has_roads = any(k in dept_blob for k in ("road", "pavement", "public works", "highway", "bridge")) or any(
        k in kw_blob for k in ("pothole", "asphalt", "crater", "subsidence", "pavement", "cave")
    )
    has_water = any(k in dept_blob for k in ("water supply", "pipeline", "utility", "sewer")) or any(
        k in kw_blob for k in ("leak", "leakage", "pipe", "burst", "seepage", "mainline", "valve")
    )
    has_drain = any(k in dept_blob for k in ("drain", "storm", "flood")) or any(
        k in kw_blob for k in ("drain", "clog", "waterlogging", "flood", "silt", "overflow", "manhole", "catch")
    )
    has_power = any(k in dept_blob for k in ("light", "electric", "power", "energy")) or any(
        k in kw_blob for k in ("streetlight", "lamp", "outage", "blackout", "transformer", "cable", "flicker", "feeder")
    )
    has_waste = any(k in dept_blob for k in ("waste", "garbage", "solid", "sanitation", "health")) or any(
        k in kw_blob for k in ("garbage", "dump", "trash", "odor", "mosquito", "waste", "bin", "refuse")
    )

    area_label = ward_focus if ward_focus else "clustered zone"

    if has_roads and has_water:
        return {
            "hypothesis_title": f"Subsurface Water Leakage Weakening Road Sub-Base ({area_label})",
            "hypothesis_description": (
                f"Co-located recurring road surface failures and water utility leakage complaints across "
                f"{area_label} suggest pressurized pipe seepage eroding subgrade soil beneath the asphalt layer."
            ),
            "recommended_investigation": (
                "Conduct joint acoustic leak-detection survey and ground-penetrating moisture scan along the affected "
                "corridor before scheduling permanent asphalt resurfacing."
            ),
            "action_title": f"Joint Subsurface Leak & Sub-Base Stabilization ({area_label})",
            "action_plan": (
                "1. Dispatch Water Supply leak-detection team to pressure-test distribution mains.\n"
                "2. Isolate and repair underground joint seepage.\n"
                "3. Re-compact road sub-base and apply hot-mix resurfacing after moisture clearance."
            ),
            "target_department": unique_depts[0] if unique_depts else "Water Supply & Roads",
            "estimated_impact": f"Prevents repeat patching across ~{complaint_count} linked grievances",
            "pattern_bonus": 0.14,
        }

    if has_drain and (has_roads or has_waste):
        return {
            "hypothesis_title": f"Stormwater Drain Siltation Causing Surface Flooding & Deterioration ({area_label})",
            "hypothesis_description": (
                f"Repeated drainage overflow reports combined with adjacent surface/waste grievances in {area_label} "
                f"indicate downstream culvert obstruction or solid-waste accumulation blocking stormwater discharge."
            ),
            "recommended_investigation": (
                "Perform CCTV drain line inspection at downstream catch-basins and verify street-sweeping waste "
                "containment near storm inlets."
            ),
            "action_title": f"Preventive Desilting & Inlet Grate Retrofit ({area_label})",
            "action_plan": (
                "1. Deploy hydro-jetting desilting unit across primary and secondary storm lines.\n"
                "2. Install debris-trap mesh grates on upstream catch-basins.\n"
                "3. Synchronize solid-waste pickup prior to monsoon/peak flow windows."
            ),
            "target_department": "Stormwater Drainage" if any("drain" in d.lower() for d in unique_depts) else unique_depts[0],
            "estimated_impact": f"Reduces recurring flooding and surface breakdown across {complaint_count} reports",
            "pattern_bonus": 0.12,
        }

    if has_power:
        return {
            "hypothesis_title": f"Shared Feeder Circuit / Transformer Fault Driving Outages ({area_label})",
            "hypothesis_description": (
                f"Clustered illumination and electrical complaints in {area_label} share high textual and temporal "
                f"proximity, pointing to an upstream feeder relay, moisture ingress in junction boxes, or overloaded phase."
            ),
            "recommended_investigation": (
                "Test feeder pillar insulation resistance, timer contactors, and transformer load balance across the "
                "affected pole sequence rather than replacing individual bulbs."
            ),
            "action_title": f"Feeder Line Diagnostics & Weatherproof Junction Upgrade ({area_label})",
            "action_plan": (
                "1. Audit feeder pillar relay and underground cable continuity.\n"
                "2. Replace corroded IP65 junction seals on consecutive poles.\n"
                "3. Balance phase load at distribution transformer."
            ),
            "target_department": "Street Lighting" if any("light" in d.lower() for d in unique_depts) else unique_depts[0],
            "estimated_impact": f"Eliminates recurring multi-pole blackouts ({complaint_count} related reports)",
            "pattern_bonus": 0.10,
        }

    if has_waste:
        return {
            "hypothesis_title": f"Collection Route Bottleneck Creating Secondary Sanitation Hotspot ({area_label})",
            "hypothesis_description": (
                f"Dense repeat grievances involving waste overflow and sanitation hazards in {area_label} suggest "
                f"undersized bin capacity or missed shift handoffs at high-footfall collection points."
            ),
            "recommended_investigation": (
                "Audit GPS route logs and bin fill-rates over the past 14 days to verify collection frequency "
                "and secondary transfer delays."
            ),
            "action_title": f"Route Rebalancing & High-Capacity Bin Deployment ({area_label})",
            "action_plan": (
                "1. Increase compaction pickup frequency at peak commercial/residential nodes.\n"
                "2. Replace damaged open bins with covered twin-bin stations.\n"
                "3. Schedule post-collection sanitization washdown."
            ),
            "target_department": "Solid Waste Management" if any("waste" in d.lower() for d in unique_depts) else unique_depts[0],
            "estimated_impact": f"Addresses recurring sanitation hotspot ({complaint_count} linked reports)",
            "pattern_bonus": 0.10,
        }

    primary_dept = unique_depts[0] if unique_depts else "Municipal Operations"
    kw_summary = ", ".join(keywords[:4]) if keywords else "recurring infrastructure faults"
    return {
        "hypothesis_title": f"Systemic Recurring Defect Pattern: {kw_summary.title()} ({area_label})",
        "hypothesis_description": (
            f"Cluster of {complaint_count} semantically and spatially aligned complaints involving {kw_summary} "
            f"across {', '.join(unique_depts)} indicates an unresolved upstream asset failure rather than isolated incidents."
        ),
        "recommended_investigation": (
            f"Inspect prior closure tickets in {area_label} to determine why temporary repairs failed and verify "
            f"cross-utility dependencies before closing active tickets."
        ),
        "action_title": f"Root-Cause Field Audit & Preventive Maintenance ({area_label})",
        "action_plan": (
            f"1. Assign senior engineer from {primary_dept} for joint site audit.\n"
            f"2. Review past work orders in {area_label} for repeat failure causes.\n"
            "3. Execute durable remediation and schedule 30-day follow-up inspection."
        ),
        "target_department": primary_dept,
        "estimated_impact": f"Targets {complaint_count} recurring complaints in cluster",
        "pattern_bonus": 0.06,
    }


def run_analysis(db_path: str) -> Dict[str, Any]:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    rows = cur.execute(
        """
        SELECT id, external_id, title, description, department_name, category,
               status, priority, location_text, ward, latitude, longitude, reported_at
        FROM complaints
        ORDER BY id ASC
        """
    ).fetchall()

    n = len(rows)
    if n < 2:
        conn.close()
        return {
            "status": "skipped",
            "message": "At least 2 complaints are required to run clustering analysis.",
            "engine": "scikit-learn" if HAS_SKLEARN else "python-stdlib-tfidf-dbscan",
            "complaints_analyzed": n,
            "clusters_detected": 0,
            "root_causes_generated": 0,
            "recommendations_generated": 0,
        }

    docs: List[str] = []
    coords: List[Optional[Tuple[float, float]]] = []
    times: List[Optional[dt.datetime]] = []
    wards: List[str] = []

    for r in rows:
        combined_text = f"{r['title'] or ''} {r['description'] or ''} {r['category'] or ''} {r['location_text'] or ''}"
        docs.append(combined_text)
        lat, lng = r["latitude"], r["longitude"]
        if lat is not None and lng is not None:
            coords.append((float(lat), float(lng)))
        else:
            coords.append(None)
        times.append(parse_timestamp(r["reported_at"]))
        wards.append((r["ward"] or "").strip().lower())

    # 1. Text TF-IDF + Cosine Similarity
    if HAS_SKLEARN:
        vectorizer = TfidfVectorizer(
            stop_words="english",
            ngram_range=(1, 2),
            max_features=2500,
            sublinear_tf=True,
        )
        tfidf_matrix = vectorizer.fit_transform(docs)
        text_sim_np = cosine_similarity(tfidf_matrix)
        feature_names = vectorizer.get_feature_names_out()
        text_sim = text_sim_np.tolist()
    else:
        text_sim, top_terms_per_doc = compute_pure_tfidf_similarity(docs)
        feature_names = []

    # 2. Combined Text + Spatial + Temporal Distance Matrix
    dist_matrix = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            t_sim = text_sim[i][j]

            # Spatial proximity
            s_sim = 0.0
            has_both_coords = coords[i] is not None and coords[j] is not None
            if has_both_coords:
                d_km = haversine_km(coords[i][0], coords[i][1], coords[j][0], coords[j][1])
                s_sim = math.exp(-d_km / 1.2)
            elif wards[i] and wards[j] and wards[i] == wards[j]:
                s_sim = 0.65

            # Temporal proximity
            time_sim = 0.5
            if times[i] is not None and times[j] is not None:
                dt_days = abs((times[i] - times[j]).total_seconds()) / 86400.0
                time_sim = math.exp(-dt_days / 21.0)

            if has_both_coords or (wards[i] and wards[j]):
                combined_sim = 0.60 * t_sim + 0.25 * s_sim + 0.15 * time_sim
            else:
                combined_sim = 0.78 * t_sim + 0.22 * time_sim

            # Allow cross-department complaints at the same spot & similar issue context to link cleanly
            dist = max(0.0, 1.0 - combined_sim)
            dist_matrix[i][j] = dist
            dist_matrix[j][i] = dist

    # 3. DBSCAN Clustering
    eps = 0.48
    min_samples = max(3, min(8, n // 40)) if n >= 50 else (3 if n >= 12 else 2)
    if HAS_SKLEARN:
        dbscan = DBSCAN(eps=eps, min_samples=min_samples, metric="precomputed")
        labels = dbscan.fit_predict(np.array(dist_matrix)).tolist()
    else:
        labels = pure_dbscan(dist_matrix, eps=eps, min_samples=min_samples)

    # Group indices by cluster label (ignore -1 noise)
    grouped: Dict[int, List[int]] = defaultdict(list)
    for idx, lbl in enumerate(labels):
        if lbl >= 0:
            grouped[lbl].append(idx)

    # Sort clusters by size descending, cap extreme fragmentation
    sorted_groups = sorted(grouped.values(), key=len, reverse=True)

    now_iso = dt.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"

    # Reset previous auto-generated analysis state cleanly while preserving Approved/Rejected recommendations
    cur.execute("UPDATE complaints SET cluster_id = NULL, is_recurring = 0")
    cur.execute("DELETE FROM recommendations WHERE status = 'Proposed'")
    cur.execute("UPDATE recommendations SET root_cause_id = NULL, cluster_id = NULL")
    cur.execute("DELETE FROM root_causes")
    cur.execute("DELETE FROM clusters")

    clusters_created = 0
    root_causes_created = 0
    recommendations_created = 0
    recurring_complaint_ids = set()

    for c_num, member_indices in enumerate(sorted_groups, start=1):
        if len(member_indices) < min_samples:
            continue

        member_rows = [rows[i] for i in member_indices]
        depts = [r["department_name"] for r in member_rows if r["department_name"]]
        dept_counts = Counter(depts)
        primary_dept = dept_counts.most_common(1)[0][0] if dept_counts else "General"
        related_depts = [d for d, _ in dept_counts.most_common()]

        ward_list = [r["ward"] for r in member_rows if r["ward"]]
        ward_focus = Counter(ward_list).most_common(1)[0][0] if ward_list else (
            member_rows[0]["location_text"] or "Multi-Ward Area"
        )

        # Extract top cluster keywords
        kw_scores: Counter[str] = Counter()
        if HAS_SKLEARN:
            sub_vec = tfidf_matrix[member_indices].mean(axis=0).A1
            top_idx = sub_vec.argsort()[::-1][:8]
            keywords = [str(feature_names[k]).replace("_", " ") for k in top_idx if sub_vec[k] > 0]
        else:
            for idx in member_indices:
                for term, score in top_terms_per_doc[idx]:
                    kw_scores[term.replace("_", " ")] += score
            keywords = [k for k, _ in kw_scores.most_common(6)]

        # Average pairwise text+spatial similarity inside cluster
        pair_sims: List[float] = []
        for a_i in range(len(member_indices)):
            for b_i in range(a_i + 1, len(member_indices)):
                u, v = member_indices[a_i], member_indices[b_i]
                pair_sims.append(1.0 - dist_matrix[u][v])
        avg_sim = round(sum(pair_sims) / len(pair_sims), 3) if pair_sims else 0.72

        # Center coordinates ONLY from real non-null coordinates
        valid_coords = [coords[i] for i in member_indices if coords[i] is not None]
        center_lat = round(sum(c[0] for c in valid_coords) / len(valid_coords), 6) if valid_coords else None
        center_lng = round(sum(c[1] for c in valid_coords) / len(valid_coords), 6) if valid_coords else None

        valid_times = [times[i] for i in member_indices if times[i] is not None]
        time_span_days = 0.0
        if len(valid_times) >= 2:
            time_span_days = round((max(valid_times) - min(valid_times)).total_seconds() / 86400.0, 1)

        label_kw = ", ".join(keywords[:2]).title() if keywords else primary_dept
        cluster_label = f"CL-{c_num:02d}: {label_kw} ({ward_focus})"
        summary = (
            f"{len(member_rows)} related grievances across {len(set(depts))} department(s) "
            f"centered around {ward_focus} over {time_span_days} days."
        )

        cur.execute(
            """
            INSERT INTO clusters (
                cluster_label, summary, primary_department, related_departments,
                keywords, complaint_count, avg_similarity, ward_focus,
                center_lat, center_lng, time_span_days, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                cluster_label,
                summary,
                primary_dept,
                json.dumps(related_depts),
                json.dumps(keywords),
                len(member_rows),
                avg_sim,
                ward_focus,
                center_lat,
                center_lng,
                time_span_days,
                now_iso,
            ),
        )
        cluster_db_id = cur.lastrowid
        clusters_created += 1

        member_db_ids = [int(r["id"]) for r in member_rows]
        for cid in member_db_ids:
            recurring_complaint_ids.add(cid)
            cur.execute(
                "UPDATE complaints SET cluster_id = ?, is_recurring = 1 WHERE id = ?",
                (cluster_db_id, cid),
            )

        # Generate Root-Cause Hypothesis for recurring or multi-department clusters
        if len(member_rows) >= 3 or len(set(depts)) >= 2:
            rc = infer_root_cause_pattern(
                depts=depts,
                keywords=keywords,
                ward_focus=ward_focus,
                complaint_count=len(member_rows),
                avg_sim=avg_sim,
                has_geo=len(valid_coords) > 0,
            )

            dept_breakdown = ", ".join(f"{d} ({cnt})" for d, cnt in dept_counts.most_common())
            evidence = [
                f"{len(member_rows)} clustered grievances with {int(avg_sim * 100)}% combined similarity score.",
                f"Departments involved: {dept_breakdown}.",
                f"Spatial focus: {ward_focus}" + (
                    f" (centroid {center_lat:.4f}, {center_lng:.4f})" if center_lat is not None else " (coordinates unavailable for some entries)"
                ),
                f"Temporal window: {time_span_days} days between earliest and latest complaint.",
            ]
            for sample in member_rows[:3]:
                evidence.append(f"[{sample['external_id'] or sample['id']}] ({sample['department_name']}) {sample['title']}")

            raw_conf = 0.45 + (avg_sim * 0.35) + min(0.12, len(member_rows) * 0.01) + rc["pattern_bonus"]
            if len(set(depts)) >= 2:
                raw_conf += 0.06
            confidence_score = round(min(0.95, max(0.48, raw_conf)), 2)

            cur.execute(
                """
                INSERT INTO root_causes (
                    cluster_id, hypothesis_title, hypothesis_description,
                    departments_involved, supporting_evidence, related_complaint_ids,
                    confidence_score, recommended_investigation, verification_status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cluster_db_id,
                    rc["hypothesis_title"],
                    rc["hypothesis_description"],
                    json.dumps(related_depts),
                    json.dumps(evidence),
                    json.dumps(member_db_ids),
                    confidence_score,
                    rc["recommended_investigation"],
                    "Hypothesis — Requires Human Verification",
                    now_iso,
                ),
            )
            rc_db_id = cur.lastrowid
            root_causes_created += 1

            priority = "Critical" if len(member_rows) >= 12 or confidence_score >= 0.85 else "High"
            cur.execute(
                """
                INSERT INTO recommendations (
                    root_cause_id, cluster_id, title, action_plan,
                    target_department, priority, estimated_impact, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Proposed', ?)
                """,
                (
                    rc_db_id,
                    cluster_db_id,
                    rc["action_title"],
                    rc["action_plan"],
                    rc["target_department"],
                    priority,
                    rc["estimated_impact"],
                    now_iso,
                ),
            )
            recommendations_created += 1

    conn.commit()
    conn.close()

    return {
        "status": "completed",
        "engine": "scikit-learn (TF-IDF + Cosine + DBSCAN)" if HAS_SKLEARN else "python-stdlib (TF-IDF + Cosine + DBSCAN)",
        "complaints_analyzed": n,
        "recurring_flagged": len(recurring_complaint_ids),
        "clusters_detected": clusters_created,
        "root_causes_generated": root_causes_created,
        "recommendations_generated": recommendations_created,
        "analyzed_at": now_iso,
    }


def evaluate_against_ground_truth(db_path: str, ground_truth_csv: str) -> Optional[Dict[str, Any]]:
    """
    Evaluation-only check comparing discovered clusters against output/ground_truth.csv.
    Never used during clustering or training.
    """
    if not os.path.exists(ground_truth_csv):
        return None

    gt_map: Dict[str, str] = {}
    with open(ground_truth_csv, "r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames:
            return None
        fields = {c.lower().strip(): c for c in reader.fieldnames}
        id_col = next((fields[k] for k in ("complaint_id", "external_id", "id") if k in fields), None)
        lbl_col = next(
            (
                fields[k]
                for k in ("true_root_cause", "root_cause", "ground_truth_cluster", "cluster_id", "label", "cause")
                if k in fields
            ),
            None,
        )
        if not id_col or not lbl_col:
            return None
        for row in reader:
            cid = str(row.get(id_col, "")).strip()
            lbl = str(row.get(lbl_col, "")).strip()
            if cid and lbl:
                gt_map[cid] = lbl

    if not gt_map:
        return None

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    rows = conn.execute("SELECT id, external_id, cluster_id FROM complaints").fetchall()
    conn.close()

    y_true: List[str] = []
    y_pred: List[int] = []
    for r in rows:
        key = str(r["external_id"] or r["id"]).strip()
        if key in gt_map and r["cluster_id"] is not None:
            y_true.append(gt_map[key])
            y_pred.append(int(r["cluster_id"]))

    if len(y_true) < 4:
        return {
            "matched_records": len(y_true),
            "total_ground_truth": len(gt_map),
            "note": "Run AI Analysis first to evaluate predicted clusters against ground_truth.csv.",
        }

    # Cluster Purity
    cluster_to_true: Dict[int, Counter[str]] = defaultdict(Counter)
    for t, p in zip(y_true, y_pred):
        cluster_to_true[p][t] += 1
    purity = sum(cnt.most_common(1)[0][1] for cnt in cluster_to_true.values()) / len(y_true)

    # Pairwise Precision / Recall / F1
    tp = fp = fn = 0
    m = len(y_true)
    for i in range(m):
        for j in range(i + 1, m):
            same_true = y_true[i] == y_true[j]
            same_pred = y_pred[i] == y_pred[j]
            if same_true and same_pred:
                tp += 1
            elif not same_true and same_pred:
                fp += 1
            elif same_true and not same_pred:
                fn += 1

    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0

    ari: Optional[float] = None
    if HAS_SKLEARN:
        ari = round(float(adjusted_rand_score(y_true, y_pred)), 3)
    else:
        total_pairs = m * (m - 1) / 2.0
        if total_pairs > 0:
            expected_index = ((tp + fp) * (tp + fn)) / total_pairs
            max_index = 0.5 * ((tp + fp) + (tp + fn))
            denom = max_index - expected_index
            ari = round((tp - expected_index) / denom, 3) if denom != 0 else 0.0

    return {
        "matched_records": len(y_true),
        "total_ground_truth": len(gt_map),
        "cluster_purity": round(purity, 3),
        "pairwise_precision": round(precision, 3),
        "pairwise_recall": round(recall, 3),
        "pairwise_f1": round(f1, 3),
        "adjusted_rand_index": ari,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="CivicPulse AI Clustering & Root-Cause Engine")
    parser.add_argument(
        "--db",
        default=str(Path(__file__).resolve().parent / "civicpulse.db"),
        help="Path to SQLite database",
    )
    parser.add_argument(
        "--evaluate",
        default="",
        help="Optional path to ground_truth.csv for evaluation-only metrics",
    )
    args = parser.parse_args()

    if args.evaluate:
        res = evaluate_against_ground_truth(args.db, args.evaluate)
        print(json.dumps(res or {"matched_records": 0}))
    else:
        res = run_analysis(args.db)
        print(json.dumps(res))


if __name__ == "__main__":
    main()
