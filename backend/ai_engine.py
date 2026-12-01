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


SEMANTIC_CONCEPTS: Dict[str, Tuple[str, ...]] = {
    "concept_pavement": ("pothole", "asphalt", "crater", "subsidence", "pavement", "cave", "resurface", "bitumen", "sinkhole", "carriageway", "patch"),
    "concept_water_leak": ("leak", "leakage", "seepage", "pipe", "pipeline", "mainline", "valve", "pressure", "burst", "oozing", "moisture", "wet", "waterline"),
    "concept_drainage": ("drain", "drainage", "culvert", "clog", "clogged", "silt", "waterlogging", "flood", "flooding", "overflow", "manhole", "stormwater", "inlet"),
    "concept_power_grid": ("streetlight", "lamp", "outage", "blackout", "transformer", "feeder", "cable", "flicker", "pole", "relay", "voltage", "darkness"),
    "concept_sanitation": ("garbage", "trash", "bin", "dump", "dumping", "waste", "odor", "refuse", "sanitation", "mosquito", "litter", "compactor"),
}

COUPLED_UTILITY_PAIRS = {
    tuple(sorted(("roads", "water"))),
    tuple(sorted(("drain", "roads"))),
    tuple(sorted(("drain", "waste"))),
    tuple(sorted(("light", "electric"))),
}


def _dept_family(dept: str) -> str:
    d = (dept or "").lower()
    if any(k in d for k in ("road", "bridge", "pavement", "traffic")):
        return "roads"
    if any(k in d for k in ("water", "supply", "pipeline")):
        return "water"
    if any(k in d for k in ("drain", "storm", "flood")):
        return "drain"
    if any(k in d for k in ("waste", "sanitation", "garbage", "health")):
        return "waste"
    if any(k in d for k in ("light", "electric", "power")):
        return "light"
    return d


def _is_coupled_utility(dept_a: str, dept_b: str) -> bool:
    if not dept_a or not dept_b or dept_a == dept_b:
        return False
    fa, fb = _dept_family(dept_a), _dept_family(dept_b)
    if fa == fb:
        return True
    pair = tuple(sorted((fa, fb)))
    return pair in COUPLED_UTILITY_PAIRS or ("light" in (fa, fb) and "electric" in (fa, fb))


def _augment_semantic_text(text: str) -> str:
    clean = re.sub(r"[^a-z0-9\s]", " ", (text or "").lower())
    words = clean.split()
    word_set = set(words)
    concepts = [
        concept
        for concept, triggers in SEMANTIC_CONCEPTS.items()
        if any(trig in word_set for trig in triggers)
    ]
    if concepts:
        return f"{text} {' '.join(concepts)}"
    return text


def tokenize(text: str) -> List[str]:
    clean = re.sub(r"[^a-z0-9_\s]", " ", (text or "").lower())
    tokens = [t for t in clean.split() if len(t) > 2 and t not in STOP_WORDS]
    bigrams = [f"{tokens[i]}_{tokens[i+1]}" for i in range(len(tokens) - 1) if not tokens[i].startswith("concept_") and not tokens[i+1].startswith("concept_")]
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
        raw_text = f"{r['title'] or ''} {r['description'] or ''} {r['category'] or ''} {r['location_text'] or ''}"
        docs.append(_augment_semantic_text(raw_text))
        lat, lng = r["latitude"], r["longitude"]
        if lat is not None and lng is not None:
            coords.append((float(lat), float(lng)))
        else:
            coords.append(None)
        times.append(parse_timestamp(r["reported_at"]))
        wards.append((r["ward"] or "").strip().lower())

    # 1. Text TF-IDF + Cosine Similarity (with semantic domain concept vectors)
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
            d_km: Optional[float] = None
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

            # Calibrated cross-utility co-location affinity when tightly proximate (<0.30km) across coupled departments
            if (
                d_km is not None
                and d_km <= 0.30
                and t_sim >= 0.08
                and _is_coupled_utility(rows[i]["department_name"], rows[j]["department_name"])
            ):
                combined_sim = min(0.98, combined_sim + 0.08)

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

        # Extract top human-readable cluster keywords (excluding internal concept tokens)
        kw_scores: Counter[str] = Counter()
        if HAS_SKLEARN:
            sub_vec = tfidf_matrix[member_indices].mean(axis=0).A1
            top_idx = sub_vec.argsort()[::-1]
            keywords = [
                str(feature_names[k]).replace("_", " ")
                for k in top_idx
                if sub_vec[k] > 0 and not str(feature_names[k]).startswith("concept")
            ][:6]
        else:
            for idx in member_indices:
                for term, score in top_terms_per_doc[idx]:
                    if not term.startswith("concept_"):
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


def _row_to_complaint_dict(r: sqlite3.Row) -> Dict[str, Any]:
    keys = r.keys()
    return {
        "id": r["id"],
        "external_id": r["external_id"],
        "title": r["title"],
        "description": r["description"],
        "department_id": r["department_id"] if "department_id" in keys else None,
        "department_name": r["department_name"],
        "category": r["category"] if "category" in keys else None,
        "status": r["status"],
        "priority": r["priority"],
        "location_text": r["location_text"],
        "ward": r["ward"],
        "latitude": r["latitude"],
        "longitude": r["longitude"],
        "citizen_name": r["citizen_name"] if "citizen_name" in keys else None,
        "reported_at": r["reported_at"],
        "is_recurring": bool(r["is_recurring"]),
        "cluster_id": r["cluster_id"],
        "created_at": r["created_at"] if "created_at" in keys else r["reported_at"],
        "updated_at": r["updated_at"] if "updated_at" in keys else r["reported_at"],
    }


def _compute_text_sim_matrix(docs: List[str]) -> List[List[float]]:
    if HAS_SKLEARN and len(docs) >= 2:
        vec = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), max_features=2000, sublinear_tf=True)
        mat = vec.fit_transform(docs)
        return cosine_similarity(mat).tolist()
    sim_mat, _ = compute_pure_tfidf_similarity(docs)
    return sim_mat


def find_similar_complaints(db_path: str, complaint_id: int, top_k: int = 5) -> List[Dict[str, Any]]:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    rows = conn.execute("SELECT * FROM complaints ORDER BY id ASC").fetchall()
    conn.close()

    if len(rows) < 2:
        return []

    target_idx = next((idx for idx, r in enumerate(rows) if int(r["id"]) == int(complaint_id)), None)
    if target_idx is None:
        return []

    docs = [f"{r['title'] or ''} {r['description'] or ''} {r['category'] or ''} {r['location_text'] or ''}" for r in rows]
    tokenized = [set(t for t in tokenize(d) if "_" not in t) for d in docs]

    # Single-target vs corpus TF-IDF dot product
    sim_mat = _compute_text_sim_matrix(docs)
    t_row = rows[target_idx]
    t_lat, t_lng = t_row["latitude"], t_row["longitude"]
    t_ward = (t_row["ward"] or "").strip().lower()
    t_time = parse_timestamp(t_row["reported_at"])

    candidates: List[Dict[str, Any]] = []
    for j, r in enumerate(rows):
        if j == target_idx:
            continue
        t_sim = float(sim_mat[target_idx][j])
        if t_sim < 0.14:
            continue

        dist_km: Optional[float] = None
        s_sim = 0.0
        if t_lat is not None and t_lng is not None and r["latitude"] is not None and r["longitude"] is not None:
            dist_km = round(haversine_km(float(t_lat), float(t_lng), float(r["latitude"]), float(r["longitude"])), 2)
            s_sim = math.exp(-dist_km / 1.2)
        elif t_ward and (r["ward"] or "").strip().lower() == t_ward:
            s_sim = 0.65

        time_sim = 0.5
        r_time = parse_timestamp(r["reported_at"])
        dt_days: Optional[float] = None
        if t_time and r_time:
            dt_days = round(abs((t_time - r_time).total_seconds()) / 86400.0, 1)
            time_sim = math.exp(-dt_days / 21.0)

        has_geo = (dist_km is not None) or (t_ward and (r["ward"] or "").strip().lower() == t_ward)
        combined = (0.60 * t_sim + 0.25 * s_sim + 0.15 * time_sim) if has_geo else (0.78 * t_sim + 0.22 * time_sim)
        if combined < 0.28:
            continue

        shared_terms = sorted(tokenized[target_idx].intersection(tokenized[j]))[:5]
        reasons: List[str] = []
        if shared_terms:
            reasons.append(f"Shared keywords: {', '.join(shared_terms[:3])}")
        if dist_km is not None and dist_km <= 1.5:
            reasons.append(f"Located {dist_km:.2f} km apart")
        elif t_ward and (r["ward"] or "").strip().lower() == t_ward:
            reasons.append(f"Same ward ({r['ward']})")
        if r["department_name"] != t_row["department_name"]:
            reasons.append(f"Cross-department ({r['department_name']})")
        if dt_days is not None and dt_days <= 14:
            reasons.append(f"Reported within {int(round(dt_days))}d")

        candidates.append({
            "id": int(r["id"]),
            "external_id": r["external_id"],
            "title": r["title"],
            "department_name": r["department_name"],
            "ward": r["ward"],
            "status": r["status"],
            "reported_at": r["reported_at"],
            "similarity_score": round(min(0.99, combined), 3),
            "text_similarity": round(t_sim, 3),
            "distance_km": dist_km,
            "match_reasons": reasons,
        })

    candidates.sort(key=lambda x: x["similarity_score"], reverse=True)
    return candidates[:top_k]


def _build_why_generated(
    rc_row: sqlite3.Row,
    cluster_row: Optional[sqlite3.Row],
    linked_rows: List[sqlite3.Row],
) -> str:
    depts = json.loads(rc_row["departments_involved"] or "[]")
    avg_sim = int(round((cluster_row["avg_similarity"] if cluster_row else 0.72) * 100))
    span = cluster_row["time_span_days"] if cluster_row and cluster_row["time_span_days"] is not None else 0
    ward = (cluster_row["ward_focus"] if cluster_row else None) or (
        linked_rows[0]["ward"] if linked_rows else "target ward"
    )
    if len(depts) >= 2:
        return (
            f"Generated because {len(linked_rows)} complaints across {', '.join(depts)} clustered in {ward} "
            f"with {avg_sim}% TF-IDF/spatial similarity over a {span}-day window, matching a known cross-utility failure pattern."
        )
    return (
        f"Generated because {len(linked_rows)} structurally similar complaints in {ward} converged with "
        f"{avg_sim}% combined text-spatial similarity over {span} days, indicating persistent asset degradation."
    )


def compute_ai_intelligence(db_path: str) -> Dict[str, Any]:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    complaints = cur.execute("SELECT * FROM complaints ORDER BY id DESC").fetchall()
    clusters = cur.execute("SELECT * FROM clusters ORDER BY complaint_count DESC, id ASC").fetchall()
    root_causes = cur.execute("SELECT * FROM root_causes ORDER BY confidence_score DESC, id ASC").fetchall()
    recommendations = cur.execute("SELECT * FROM recommendations ORDER BY id DESC").fetchall()
    work_orders = cur.execute("SELECT * FROM work_orders ORDER BY id DESC").fetchall()
    conn.close()

    complaint_by_id = {int(c["id"]): c for c in complaints}
    cluster_by_id = {int(cl["id"]): cl for cl in clusters}

    # 1. Repeat-Complaint Risk Predictions per Ward / Area
    ward_buckets: Dict[str, List[sqlite3.Row]] = defaultdict(list)
    for c in complaints:
        area = (c["ward"] or c["location_text"] or "Unassigned Area").strip()
        ward_buckets[area].append(c)

    repeat_predictions: List[Dict[str, Any]] = []
    for area, items in ward_buckets.items():
        total = len(items)
        recurring_cnt = sum(1 for i in items if i["is_recurring"])
        unresolved_cnt = sum(1 for i in items if i["status"] in ("Pending", "In Progress", "Escalated"))
        escalated_cnt = sum(1 for i in items if i["status"] == "Escalated")
        dept_counts = Counter(i["department_name"] for i in items)
        cluster_ids = {i["cluster_id"] for i in items if i["cluster_id"] is not None}

        rec_ratio = (recurring_cnt / total) if total else 0.0
        unres_ratio = (unresolved_cnt / total) if total else 0.0
        raw_score = (
            min(0.38, rec_ratio * 0.42)
            + min(0.24, unres_ratio * 0.28)
            + min(0.20, len(cluster_ids) * 0.08)
            + min(0.18, (len(dept_counts) - 1) * 0.06 + escalated_cnt * 0.025)
        )
        # Boost slightly if high raw volume of recurring complaints
        if recurring_cnt >= 10:
            raw_score += 0.08
        risk_score = round(min(0.98, max(0.08, raw_score)), 2)
        if risk_score >= 0.65 or recurring_cnt >= 12:
            risk_level = "High"
        elif risk_score >= 0.38 or recurring_cnt >= 4:
            risk_level = "Medium"
        else:
            risk_level = "Low"

        factors = [
            f"{recurring_cnt} recurring out of {total} total grievances ({int(round(rec_ratio * 100))}% repeat share)",
            f"{unresolved_cnt} unresolved cases ({escalated_cnt} escalated) maintaining backlog pressure",
        ]
        if cluster_ids:
            factors.append(f"{len(cluster_ids)} active AI similarity cluster(s) localized in this area")
        if len(dept_counts) >= 2:
            top2 = ", ".join(d for d, _ in dept_counts.most_common(2))
            factors.append(f"Multi-department overlap ({top2})")

        repeat_predictions.append({
            "area": area,
            "primary_department": dept_counts.most_common(1)[0][0] if dept_counts else "Municipal Operations",
            "departments": [d for d, _ in dept_counts.most_common(4)],
            "risk_level": risk_level,
            "risk_score": risk_score,
            "total_complaints": total,
            "recurring_complaints": recurring_cnt,
            "unresolved_complaints": unresolved_cnt,
            "cluster_count": len(cluster_ids),
            "factors": factors,
            "related_complaint_ids": [int(i["id"]) for i in items[:8]],
        })

    repeat_predictions.sort(key=lambda x: (x["risk_score"], x["recurring_complaints"]), reverse=True)

    # 2. Cross-Department Intelligence Links
    cross_pairs: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for cl in clusters:
        rel_depts = json.loads(cl["related_departments"] or "[]")
        if len(rel_depts) < 2:
            continue
        members = [c for c in complaints if c["cluster_id"] == cl["id"]]
        for idx_a in range(len(rel_depts)):
            for idx_b in range(idx_a + 1, len(rel_depts)):
                pair = tuple(sorted((rel_depts[idx_a], rel_depts[idx_b])))
                if pair not in cross_pairs:
                    cross_pairs[pair] = {
                        "dept_a": pair[0],
                        "dept_b": pair[1],
                        "cluster_count": 0,
                        "shared_complaints": 0,
                        "sim_sum": 0.0,
                        "wards": set(),
                        "related_complaint_ids": [],
                    }
                entry = cross_pairs[pair]
                entry["cluster_count"] += 1
                entry["shared_complaints"] += len(members)
                entry["sim_sum"] += float(cl["avg_similarity"] or 0.7)
                if cl["ward_focus"]:
                    entry["wards"].add(cl["ward_focus"])
                for m in members[:6]:
                    if int(m["id"]) not in entry["related_complaint_ids"]:
                        entry["related_complaint_ids"].append(int(m["id"]))

    cross_department_links: List[Dict[str, Any]] = []
    for pair, info in cross_pairs.items():
        d_blob = f"{pair[0]} {pair[1]}".lower()
        if ("road" in d_blob) and ("water" in d_blob):
            insight = "Subsurface water seepage often undermines asphalt sub-bases, causing repeated potholes after patching."
        elif "drain" in d_blob and ("road" in d_blob or "waste" in d_blob):
            insight = "Blocked storm drains & solid waste accumulation trigger localized flooding and pavement erosion."
        elif "light" in d_blob or "electric" in d_blob:
            insight = "Shared underground ducts, moisture ingress, or transformer feeder faults affect consecutive utility poles."
        else:
            insight = f"Spatial and temporal co-occurrence between {pair[0]} and {pair[1]} suggests shared corridor infrastructure dependencies."

        cross_department_links.append({
            "dept_a": pair[0],
            "dept_b": pair[1],
            "cluster_count": info["cluster_count"],
            "shared_complaints": info["shared_complaints"],
            "avg_similarity": round(info["sim_sum"] / max(1, info["cluster_count"]), 3),
            "wards": sorted(info["wards"]),
            "insight": insight,
            "related_complaint_ids": info["related_complaint_ids"][:10],
        })

    cross_department_links.sort(key=lambda x: (x["shared_complaints"], x["avg_similarity"]), reverse=True)

    # 3. Smart Complaint Detection (top pairwise similarity pairs from clustered / recent complaints)
    sample_pool = [c for c in complaints if c["cluster_id"] is not None][:60]
    if len(sample_pool) < 12:
        sample_pool = complaints[:50]

    smart_matches: List[Dict[str, Any]] = []
    if len(sample_pool) >= 2:
        docs = [
            _augment_semantic_text(f"{r['title'] or ''} {r['description'] or ''} {r['location_text'] or ''}")
            for r in sample_pool
        ]
        tok_sets = [set(t for t in tokenize(d) if "_" not in t and not t.startswith("concept")) for d in docs]
        sim_mat = _compute_text_sim_matrix(docs)
        pair_list: List[Tuple[float, int, int, Optional[float]]] = []
        for i in range(len(sample_pool)):
            for j in range(i + 1, len(sample_pool)):
                t_sim = float(sim_mat[i][j])
                ri, rj = sample_pool[i], sample_pool[j]
                dist_km: Optional[float] = None
                s_sim = 0.0
                if ri["latitude"] is not None and ri["longitude"] is not None and rj["latitude"] is not None and rj["longitude"] is not None:
                    dist_km = round(haversine_km(float(ri["latitude"]), float(ri["longitude"]), float(rj["latitude"]), float(rj["longitude"])), 2)
                    s_sim = math.exp(-dist_km / 1.2)
                elif ri["ward"] and rj["ward"] and ri["ward"] == rj["ward"]:
                    s_sim = 0.65
                coupled_near = dist_km is not None and dist_km <= 0.35 and _is_coupled_utility(ri["department_name"], rj["department_name"])
                if t_sim < 0.22 and not (coupled_near and t_sim >= 0.08):
                    continue
                combined = 0.65 * t_sim + 0.35 * s_sim if (dist_km is not None or (ri["ward"] and ri["ward"] == rj["ward"])) else t_sim
                if coupled_near:
                    combined = min(0.98, combined + 0.08)
                if combined >= 0.45:
                    pair_list.append((combined, i, j, dist_km))

        pair_list.sort(key=lambda x: (sample_pool[x[1]]["department_name"] != sample_pool[x[2]]["department_name"], x[0]), reverse=True)
        seen_pairs = set()
        for comb, i, j, dist_km in pair_list:
            ri, rj = sample_pool[i], sample_pool[j]
            key = tuple(sorted((int(ri["id"]), int(rj["id"]))))
            if key in seen_pairs:
                continue
            seen_pairs.add(key)
            shared_kw = sorted(tok_sets[i].intersection(tok_sets[j]))[:4]
            smart_matches.append({
                "complaint_a": _row_to_complaint_dict(ri),
                "complaint_b": _row_to_complaint_dict(rj),
                "similarity_score": round(min(0.99, comb), 3),
                "text_similarity": round(float(sim_mat[i][j]), 3),
                "distance_km": dist_km,
                "cross_department": ri["department_name"] != rj["department_name"],
                "shared_keywords": shared_kw,
            })
            if len(smart_matches) >= 12:
                break

    # 4. Interactive Root-Cause Causal Graphs
    rec_by_rc: Dict[int, List[sqlite3.Row]] = defaultdict(list)
    for rec in recommendations:
        if rec["root_cause_id"] is not None:
            rec_by_rc[int(rec["root_cause_id"])].append(rec)

    wo_by_rec: Dict[int, List[sqlite3.Row]] = defaultdict(list)
    wo_by_rc: Dict[int, List[sqlite3.Row]] = defaultdict(list)
    for wo in work_orders:
        if wo["recommendation_id"] is not None:
            wo_by_rec[int(wo["recommendation_id"])].append(wo)
        if wo["root_cause_id"] is not None:
            wo_by_rc[int(wo["root_cause_id"])].append(wo)

    causal_graphs: List[Dict[str, Any]] = []
    for rc in root_causes:
        rc_id = int(rc["id"])
        rel_ids = json.loads(rc["related_complaint_ids"] or "[]")
        linked = [complaint_by_id[cid] for cid in rel_ids if cid in complaint_by_id]
        cl = cluster_by_id.get(int(rc["cluster_id"])) if rc["cluster_id"] is not None else None
        depts = json.loads(rc["departments_involved"] or "[]")
        evidence = json.loads(rc["supporting_evidence"] or "[]")

        dept_groups: Dict[str, List[sqlite3.Row]] = defaultdict(list)
        for c in linked:
            dept_groups[c["department_name"]].append(c)

        ordered_depts = sorted(dept_groups.keys(), key=lambda d: len(dept_groups[d]), reverse=True)
        primary_dept = ordered_depts[0] if ordered_depts else (depts[0] if depts else "Municipal Operations")
        secondary_dept = ordered_depts[1] if len(ordered_depts) > 1 else (depts[1] if len(depts) > 1 else None)

        primary_items = dept_groups.get(primary_dept, linked)[:6]
        secondary_items = dept_groups.get(secondary_dept, [])[:6] if secondary_dept else linked[:6]

        linked_recs = rec_by_rc.get(rc_id, [])
        linked_wos = list(wo_by_rc.get(rc_id, []))
        for rec in linked_recs:
            linked_wos.extend(wo_by_rec.get(int(rec["id"]), []))

        area_label = (cl["ward_focus"] if cl else None) or (linked[0]["ward"] if linked else "Clustered Area")
        avg_sim_pct = int(round((cl["avg_similarity"] if cl else rc["confidence_score"]) * 100))
        conf_pct = int(round(float(rc["confidence_score"]) * 100))
        keywords_list = json.loads(cl["keywords"] or "[]") if cl and cl["keywords"] else []
        span_days = int(cl["time_span_days"]) if cl and cl["time_span_days"] is not None else 0
        dept_pairs_label = " ↔ ".join(depts[:3]) if depts else primary_dept
        est_avoided_sim = max(1, int(round(len(linked) * (0.75 if linked_wos or (linked_recs and linked_recs[0]["status"] == "Approved") else 0.45))))

        infra_title = (
            f"Shared Sub-Surface / Utility Corridor Defect ({area_label})"
            if len(depts) >= 2
            else f"Localized Asset Fatigue ({area_label})"
        )
        infra_subtitle = (
            f"{len(linked)} tickets across {len(depts)} depts · {span_days}d window"
            if len(depts) >= 2
            else f"{len(linked)} recurring reports in {area_label}"
        )

        nodes = [
            {
                "id": f"rc-{rc_id}-complaints",
                "step": 1,
                "kind": "complaint",
                "stage_label": "Citizen Complaints",
                "title": f"{len(linked)} Clustered Citizen Complaints",
                "subtitle": f"Primary intake: {primary_dept} · {area_label}",
                "departments": [primary_dept],
                "metric_label": f"{len(linked)} grievances",
                "description": (
                    f"{len(linked)} citizen grievances captured in SQLite around {area_label}, "
                    f"led by {primary_dept} ({len(primary_items)} sample records)."
                ),
                "evidence": [f"[{c['external_id'] or c['id']}] ({c['department_name']}) {c['title']}" for c in linked[:5]],
                "complaints": [_row_to_complaint_dict(c) for c in linked[:6]],
            },
            {
                "id": f"rc-{rc_id}-similarity",
                "step": 2,
                "kind": "similarity",
                "stage_label": "Similarity Detection",
                "title": f"{avg_sim_pct}% Semantic & Geo Match",
                "subtitle": (
                    f"Keywords: {', '.join(keywords_list[:4])}"
                    if keywords_list
                    else f"TF-IDF + DBSCAN convergence in {area_label}"
                ),
                "departments": [primary_dept],
                "metric_label": f"{avg_sim_pct}% similarity",
                "description": (
                    f"TF-IDF semantic vectors + Haversine proximity fused {len(linked)} descriptions over a {span_days}-day window"
                    + (f" via shared signals ({', '.join(keywords_list[:5])})." if keywords_list else ".")
                ),
                "evidence": [
                    f"Mean pairwise TF-IDF + geo similarity: {avg_sim_pct}%",
                    f"Temporal spread across clustered tickets: {span_days} days",
                    f"Shared cluster concepts/keywords: {', '.join(keywords_list[:5])}" if keywords_list else f"Localized inside {area_label}",
                ],
                "complaints": [_row_to_complaint_dict(c) for c in primary_items],
            },
            {
                "id": f"rc-{rc_id}-departments",
                "step": 3,
                "kind": "departments",
                "stage_label": "Cross-Dept Correlation",
                "title": dept_pairs_label,
                "subtitle": (
                    f"Co-located overlap across {len(depts)} municipal divisions"
                    if len(depts) >= 2
                    else f"Recurring repeat queue inside {primary_dept}"
                ),
                "departments": depts or [primary_dept],
                "metric_label": f"{len(depts) or 1} department(s)",
                "description": (
                    f"Co-occurring grievance queues analyzed across {dept_pairs_label}. "
                    + (
                        f"{secondary_dept} complaints surfaced spatially adjacent to {primary_dept} reports in {area_label}."
                        if secondary_dept
                        else f"Repeated tickets inside {primary_dept} point to unresolved root asset fatigue."
                    )
                ),
                "evidence": [
                    f"{dept}: {len(items)} linked ticket(s)" for dept, items in sorted(dept_groups.items(), key=lambda x: len(x[1]), reverse=True)
                ] or [f"{primary_dept}: {len(linked)} linked tickets"],
                "complaints": [_row_to_complaint_dict(c) for c in (secondary_items if secondary_dept else primary_items)],
            },
            {
                "id": f"rc-{rc_id}-hypothesis",
                "step": 4,
                "kind": "hypothesis",
                "stage_label": "Root-Cause Hypothesis",
                "title": rc["hypothesis_title"],
                "subtitle": rc["verification_status"],
                "departments": depts or [primary_dept],
                "metric_label": f"{conf_pct}% confidence",
                "description": rc["hypothesis_description"],
                "evidence": evidence,
                "why_generated": _build_why_generated(rc, cl, linked),
                "complaints": [_row_to_complaint_dict(c) for c in linked[:6]],
            },
            {
                "id": f"rc-{rc_id}-evidence",
                "step": 5,
                "kind": "evidence",
                "stage_label": "Evidence",
                "title": f"{len(evidence)} Corroborating Signals",
                "subtitle": infra_subtitle,
                "departments": depts or [primary_dept],
                "metric_label": f"{len(evidence)} proof points",
                "description": (
                    f"Quantitative evidence assembled from SQLite records, spatial centroid density, and complaint timelines "
                    f"to substantiate the hypothesis prior to field sign-off."
                ),
                "evidence": evidence,
                "complaints": [_row_to_complaint_dict(c) for c in linked[:6]],
            },
            {
                "id": f"rc-{rc_id}-solution",
                "step": 6,
                "kind": "solution",
                "stage_label": "Preventive Action",
                "title": (
                    linked_recs[0]["title"]
                    if linked_recs
                    else (
                        f"Joint Inspection ({' + '.join(depts[:2])})"
                        if len(depts) >= 2
                        else f"Preventive Intervention ({primary_dept})"
                    )
                ),
                "subtitle": (
                    f"Work Order {linked_wos[0]['work_order_code']} · {linked_wos[0]['status']}"
                    if linked_wos
                    else (f"Recommendation {linked_recs[0]['status']}" if linked_recs else "Requires engineering verification & dispatch")
                ),
                "departments": depts or [primary_dept],
                "metric_label": f"~{est_avoided_sim} avoided (sim.)",
                "description": rc["recommended_investigation"],
                "evidence": [
                    f"Recommendation: {linked_recs[0]['title']} ({linked_recs[0]['status']})"
                    if linked_recs
                    else "No preventive recommendation generated yet.",
                    f"Work Order: {linked_wos[0]['work_order_code']} ({linked_wos[0]['assigned_department']} · {linked_wos[0]['status']})"
                    if linked_wos
                    else "Awaiting work order dispatch after field verification.",
                    f"Simulated Impact: ~{est_avoided_sim} repeat complaints potentially avoided if root cause is resolved.",
                ],
                "complaints": [_row_to_complaint_dict(c) for c in linked[:4]],
            },
        ]

        edges = [
            {
                "from": nodes[0]["id"],
                "to": nodes[1]["id"],
                "label": f"Semantic & Geo Fusion ({avg_sim_pct}%)",
                "signal_type": "TF-IDF + Proximity",
                "evidence_detail": f"Vectorized {len(linked)} complaint texts and scored pairwise similarity (mean {avg_sim_pct}%).",
                "strength_score": round(float(cl["avg_similarity"] if cl and cl["avg_similarity"] else rc["confidence_score"]), 2),
            },
            {
                "from": nodes[1]["id"],
                "to": nodes[2]["id"],
                "label": "Department Co-Occurrence",
                "signal_type": "Cross-Dept Link",
                "evidence_detail": f"Matched clustered tickets across {len(depts) or 1} department queue(s): {dept_pairs_label}.",
                "strength_score": round(min(0.98, 0.55 + len(depts) * 0.14), 2),
            },
            {
                "from": nodes[2]["id"],
                "to": nodes[3]["id"],
                "label": f"Hypothesis Synthesis ({conf_pct}%)",
                "signal_type": "AI Inference (Unverified)",
                "evidence_detail": _build_why_generated(rc, cl, linked),
                "strength_score": round(float(rc["confidence_score"]), 2),
            },
            {
                "from": nodes[3]["id"],
                "to": nodes[4]["id"],
                "label": f"{len(evidence)} Supporting Signals",
                "signal_type": "Evidence Audit",
                "evidence_detail": f"Assembled {len(evidence)} spatial, temporal, and textual citations from {len(linked)} tickets.",
                "strength_score": round(min(0.97, 0.58 + len(evidence) * 0.06), 2),
            },
            {
                "from": nodes[4]["id"],
                "to": nodes[5]["id"],
                "label": "Preventive Dispatch Plan",
                "signal_type": "Joint Action",
                "evidence_detail": (
                    f"Maps verified field check to {linked_recs[0]['target_department'] if linked_recs else dept_pairs_label}; "
                    f"modeled to potentially avoid ~{est_avoided_sim} repeat filings (simulated estimate)."
                ),
                "strength_score": round(min(0.96, float(rc["confidence_score"]) * (1.05 if linked_wos else 0.95)), 2),
            },
        ]

        geo_rows = [
            c for c in linked
            if c["latitude"] is not None and c["longitude"] is not None
        ]
        spatial_pct = min(98, int(round(68 + (len(geo_rows) / max(1, len(linked))) * 26))) if geo_rows else 55
        temporal_pct = min(96, max(45, int(round(92 - min(45, span_days * 1.1)))))
        cross_dept_pct = min(98, 52 + len(depts) * 18)

        timeline = [
            {
                "id": int(c["id"]),
                "external_id": c["external_id"],
                "title": c["title"],
                "department_name": c["department_name"],
                "reported_at": c["reported_at"],
                "status": c["status"],
                "priority": c["priority"],
                "is_recurring": bool(c["is_recurring"]),
            }
            for c in sorted(linked, key=lambda x: str(x["reported_at"] or ""))[:15]
        ]

        hotspot_points = [
            {
                "id": int(c["id"]),
                "external_id": c["external_id"],
                "title": c["title"],
                "department_name": c["department_name"],
                "latitude": float(c["latitude"]),
                "longitude": float(c["longitude"]),
                "status": c["status"],
                "priority": c["priority"],
            }
            for c in geo_rows[:40]
        ]

        causal_graphs.append({
            "root_cause_id": rc_id,
            "hypothesis_title": rc["hypothesis_title"],
            "confidence_score": rc["confidence_score"],
            "confidence_breakdown": {
                "text_cohesion": avg_sim_pct,
                "spatial_proximity": spatial_pct,
                "temporal_density": temporal_pct,
                "cross_dept_signal": cross_dept_pct,
            },
            "verification_status": rc["verification_status"],
            "departments_involved": depts,
            "why_generated": _build_why_generated(rc, cl, linked),
            "ward_focus": area_label,
            "recommendation_id": int(linked_recs[0]["id"]) if linked_recs else None,
            "recommendation_status": linked_recs[0]["status"] if linked_recs else None,
            "work_order_id": int(linked_wos[0]["id"]) if linked_wos else None,
            "work_order_code": linked_wos[0]["work_order_code"] if linked_wos else None,
            "work_order_status": linked_wos[0]["status"] if linked_wos else None,
            "timeline": timeline,
            "hotspot_points": hotspot_points,
            "nodes": nodes,
            "edges": edges,
        })

    return {
        "smart_matches": smart_matches,
        "cross_department_links": cross_department_links,
        "repeat_predictions": repeat_predictions[:12],
        "causal_graphs": causal_graphs,
    }


def reset_demo_scenario(db_path: str) -> Dict[str, Any]:
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("DELETE FROM work_orders WHERE title LIKE '%[SYNTHETIC DEMO]%' OR notes LIKE '%[SYNTHETIC DEMO]%'")
    cur.execute("DELETE FROM recommendations WHERE title LIKE '%[SYNTHETIC DEMO]%' OR estimated_impact LIKE '%[SYNTHETIC DEMO]%'")
    cur.execute("DELETE FROM root_causes WHERE hypothesis_title LIKE '%[SYNTHETIC DEMO]%'")
    cur.execute("DELETE FROM clusters WHERE cluster_label LIKE '%[SYNTHETIC DEMO]%'")
    cur.execute("DELETE FROM complaints WHERE external_id LIKE 'DEMO-%' OR title LIKE '%[SYNTHETIC DEMO]%'")
    conn.commit()
    conn.close()
    return {"status": "cleared"}


def launch_demo_scenario(db_path: str, scenario: str = "road_water") -> Dict[str, Any]:
    reset_demo_scenario(db_path)

    scenario_key = (scenario or "road_water").strip().lower()
    if scenario_key not in ("road_water", "drain_waste"):
        scenario_key = "road_water"

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    now_iso = dt.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"

    def ensure_dept(name: str, code: str) -> int:
        row = cur.execute("SELECT id FROM departments WHERE name = ?", (name,)).fetchone()
        if row:
            return int(row["id"])
        cur.execute("INSERT INTO departments (name, code, created_at) VALUES (?, ?, ?)", (name, code, now_iso))
        return int(cur.lastrowid)

    if scenario_key == "drain_waste":
        drain_id = ensure_dept("Drainage & Sewage", "DRN")
        waste_id = ensure_dept("Solid Waste Management", "SWM")
        ward = "Ward 8 - Market Junction [SYNTHETIC DEMO]"
        demo_records = [
            (
                "DEMO-201",
                "[SYNTHETIC DEMO] Knee-deep stormwater overflow at Market Junction",
                "Storm drain grating backed up across Market Junction bus stop after light rain; foul stagnant water flooding pedestrian crossing.",
                drain_id,
                "Drainage & Sewage",
                "Drainage Blockage",
                "Escalated",
                "Critical",
                "Market Junction Bus Stop",
                ward,
                12.9682,
                77.5941,
                "Demo Citizen G",
                (dt.datetime.utcnow() - dt.timedelta(days=7)).replace(microsecond=0).isoformat() + "Z",
            ),
            (
                "DEMO-202",
                "[SYNTHETIC DEMO] Repeated sewer catch-basin backup near Vegetable Market",
                "Cleaned manhole overflowing again within 72 hours near Vegetable Market east gate; plastic sludge choking outlet pipe.",
                drain_id,
                "Drainage & Sewage",
                "Drainage Blockage",
                "Pending",
                "High",
                "Vegetable Market East Gate",
                ward,
                12.9685,
                77.5944,
                "Demo Citizen H",
                (dt.datetime.utcnow() - dt.timedelta(days=5)).replace(microsecond=0).isoformat() + "Z",
            ),
            (
                "DEMO-203",
                "[SYNTHETIC DEMO] Open stormwater culvert flooding Market Cross Road",
                "Recurring storm drain blockage forcing sewage onto Market Cross Road carriageway despite desilting ticket last week.",
                drain_id,
                "Drainage & Sewage",
                "Drainage Blockage",
                "Escalated",
                "Critical",
                "Market Cross Road",
                ward,
                12.9680,
                77.5939,
                "Demo Citizen I",
                (dt.datetime.utcnow() - dt.timedelta(days=2)).replace(microsecond=0).isoformat() + "Z",
            ),
            (
                "DEMO-204",
                "[SYNTHETIC DEMO] Uncollected market organic & plastic waste beside storm drain",
                "Overflowing secondary garbage dump adjacent to Market Junction storm inlet washing packaging refuse into roadside grates.",
                waste_id,
                "Solid Waste Management",
                "Garbage Dumping",
                "Pending",
                "Critical",
                "Market Junction East Lane",
                ward,
                12.9683,
                77.5942,
                "Demo Citizen J",
                (dt.datetime.utcnow() - dt.timedelta(days=6)).replace(microsecond=0).isoformat() + "Z",
            ),
            (
                "DEMO-205",
                "[SYNTHETIC DEMO] Missed commercial compactor pickup near Vegetable Market",
                "Three days of missed municipal waste collection behind Vegetable Market gate; loose sacks washed into storm drain channel.",
                waste_id,
                "Solid Waste Management",
                "Garbage Dumping",
                "In Progress",
                "High",
                "Vegetable Market Rear Gate",
                ward,
                12.9684,
                77.5943,
                "Demo Citizen K",
                (dt.datetime.utcnow() - dt.timedelta(days=3)).replace(microsecond=0).isoformat() + "Z",
            ),
        ]
        cluster_label = "CL-DEMO: Drain Overflow & Adjacent Waste Dumping [SYNTHETIC DEMO]"
        cluster_summary = "5 synthetic complaints across Drainage & Sewage (3) and Solid Waste Management (2) clustered within 95m at Market Junction over 6 days."
        primary_dept = "Drainage & Sewage"
        depts_list = ["Drainage & Sewage", "Solid Waste Management"]
        keywords_list = ["drain", "overflow", "stormwater", "waste", "dumping", "market junction"]
        center_lat, center_lng, span_days = 12.9683, 77.5942, 6.0
        evidence = [
            "3 repeated storm-drain overflow complaints (DEMO-201 to DEMO-203) clustered within 95m at Market Junction over 7 days.",
            "2 co-located Solid Waste Management dumping & missed-pickup reports (DEMO-204, DEMO-205) right next to the drain inlet.",
            "Recurring failure within 72 hours of jetting indicates downstream plastic refuse re-choking the storm culvert.",
            "88% combined TF-IDF semantic + spatial-temporal convergence score.",
        ]
        rc_title = "[SYNTHETIC DEMO] Uncollected Market Waste Choking Storm Drain Culvert (Ward 8)"
        rc_desc = "Co-located drainage overflow tickets under Drainage & Sewage and uncollected refuse reports under Solid Waste Management suggest solid waste wash-in is repeatedly blocking the Market Junction storm inlet."
        rc_inv = "Schedule coordinated solid-waste bin relocation & mesh-screen installation before hydro-jetting the Market Junction culvert."
        rec_title = "[SYNTHETIC DEMO] Install Inlet Trash Screens & Synchronize Market Waste Pickup — Ward 8"
        rec_plan = "1. Relocate overflowing open bin point 25m away from Market Junction storm grate.\n2. Install removable SS trash-catch screens at 4 culvert inlets.\n3. Hydro-jet downstream drain line and enforce twice-daily commercial compactor pickup."
        rec_dept = "Drainage & Sewage & Solid Waste Management"
        rec_impact = "[SYNTHETIC DEMO] Prevents repeat flooding & refuse chokage across DEMO-201 to DEMO-205"
        conf_score = 0.89
    else:
        roads_id = ensure_dept("Roads & Bridges", "RDB")
        water_id = ensure_dept("Water Supply", "WTS")
        ward = "Ward 14 - MG Road Corridor [SYNTHETIC DEMO]"
        demo_records = [
            (
                "DEMO-101",
                "[SYNTHETIC DEMO] Deep pothole crater outside MG Road Metro Gate 2",
                "Large pothole reappeared 10 days after patch repair near MG Road Metro Gate 2; wet asphalt base collapsing under bus traffic.",
                roads_id,
                "Roads & Bridges",
                "Road Damage",
                "Escalated",
                "Critical",
                "MG Road Metro Gate 2",
                ward,
                12.9752,
                77.6065,
                "Demo Citizen A",
                (dt.datetime.utcnow() - dt.timedelta(days=8)).replace(microsecond=0).isoformat() + "Z",
            ),
            (
                "DEMO-102",
                "[SYNTHETIC DEMO] Repeated road cave-in near 14th Cross MG Road",
                "Asphalt surfacing cracked and sank again at 14th Cross junction; stagnant moisture visible beneath broken road crust.",
                roads_id,
                "Roads & Bridges",
                "Road Damage",
                "Pending",
                "High",
                "14th Cross MG Road",
                ward,
                12.9756,
                77.6069,
                "Demo Citizen B",
                (dt.datetime.utcnow() - dt.timedelta(days=6)).replace(microsecond=0).isoformat() + "Z",
            ),
            (
                "DEMO-103",
                "[SYNTHETIC DEMO] Patched pothole washed out again at MG Road bus bay",
                "Cold-mix road patch failed within a week; vehicles hitting submerged crater at MG Road bus bay near Metro Gate 2.",
                roads_id,
                "Roads & Bridges",
                "Road Damage",
                "Pending",
                "High",
                "MG Road Bus Bay",
                ward,
                12.9749,
                77.6062,
                "Demo Citizen C",
                (dt.datetime.utcnow() - dt.timedelta(days=4)).replace(microsecond=0).isoformat() + "Z",
            ),
            (
                "DEMO-104",
                "[SYNTHETIC DEMO] Severe asphalt subsidence near MG Road Metro Gate 2",
                "Recurring pavement subsidence widening across left lane near Metro Gate 2 despite two recent road maintenance tickets.",
                roads_id,
                "Roads & Bridges",
                "Road Damage",
                "Escalated",
                "Critical",
                "MG Road Metro Gate 2 East",
                ward,
                12.9754,
                77.6067,
                "Demo Citizen D",
                (dt.datetime.utcnow() - dt.timedelta(days=2)).replace(microsecond=0).isoformat() + "Z",
            ),
            (
                "DEMO-105",
                "[SYNTHETIC DEMO] Continuous treated water seepage along MG Road kerb",
                "Clean pressurized water seeping continuously from underground joint along MG Road Metro Gate 2 footpath even in dry weather.",
                water_id,
                "Water Supply",
                "Pipeline Leakage",
                "Pending",
                "Critical",
                "MG Road Metro Gate 2 Footpath",
                ward,
                12.9753,
                77.6066,
                "Demo Citizen E",
                (dt.datetime.utcnow() - dt.timedelta(days=5)).replace(microsecond=0).isoformat() + "Z",
            ),
            (
                "DEMO-106",
                "[SYNTHETIC DEMO] Underground water main pressure drop & wet road base",
                "Low distribution pressure on 14th Cross MG Road accompanied by persistent subsurface seepage softening nearby roadbed.",
                water_id,
                "Water Supply",
                "Pipeline Leakage",
                "In Progress",
                "High",
                "14th Cross MG Road",
                ward,
                12.9755,
                77.6068,
                "Demo Citizen F",
                (dt.datetime.utcnow() - dt.timedelta(days=1)).replace(microsecond=0).isoformat() + "Z",
            ),
        ]
        cluster_label = "CL-DEMO: Pothole Subsidence & Subsurface Water Leakage [SYNTHETIC DEMO]"
        cluster_summary = "6 synthetic complaints across Roads & Bridges (4) and Water Supply (2) clustered within 110m along MG Road Corridor over 7 days."
        primary_dept = "Roads & Bridges"
        depts_list = ["Roads & Bridges", "Water Supply"]
        keywords_list = ["pothole", "seepage", "subsurface", "mg road", "subsidence", "leakage"]
        center_lat, center_lng, span_days = 12.9753, 77.6066, 7.0
        evidence = [
            "4 repeated pothole/subsidence complaints (DEMO-101 to DEMO-104) filed within 110m at MG Road Metro Gate 2 over 8 days.",
            "2 co-located Water Supply seepage & pressure-drop reports (DEMO-105, DEMO-106) within 35m of the failed road patches.",
            "Dry-weather moisture under broken asphalt indicates pressurized water main seepage eroding road sub-base.",
            "89% combined TF-IDF semantic + spatial-temporal clustering score.",
        ]
        rc_title = "[SYNTHETIC DEMO] Subsurface Water Main Leakage Causing Repeated Road Cave-Ins (Ward 14)"
        rc_desc = "Co-located repeated pothole failures under Roads & Bridges and dry-weather pipe seepage under Water Supply indicate a pressurized underground main leak eroding the asphalt sub-base."
        rc_inv = "Dispatch a joint Roads & Bridges + Water Supply acoustic leak-detection team to isolate the main valve before re-compacting and resurfacing MG Road Gate 2."
        rec_title = "[SYNTHETIC DEMO] Joint Acoustic Leak Survey & Sub-Base Stabilization — Ward 14"
        rec_plan = "1. Joint inspection by Water Supply & Roads & Bridges engineers at MG Road Metro Gate 2.\n2. Pressure-test 150mm distribution pipe and seal leaking joint.\n3. Re-compact moisture-damaged sub-base and apply permanent hot-mix resurfacing."
        rec_dept = "Water Supply & Roads & Bridges"
        rec_impact = "[SYNTHETIC DEMO] Prevents repeat road failures across DEMO-101 to DEMO-106"
        conf_score = 0.91

    inserted_ids: List[int] = []
    for rec in demo_records:
        cur.execute(
            """
            INSERT INTO complaints (
                external_id, title, description, department_id, department_name,
                category, status, priority, location_text, ward,
                latitude, longitude, citizen_name, reported_at,
                is_recurring, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (*rec, now_iso, now_iso),
        )
        inserted_ids.append(int(cur.lastrowid))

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
            cluster_summary,
            primary_dept,
            json.dumps(depts_list),
            json.dumps(keywords_list),
            len(inserted_ids),
            0.89 if scenario_key == "road_water" else 0.88,
            ward,
            center_lat,
            center_lng,
            span_days,
            now_iso,
        ),
    )
    demo_cluster_id = int(cur.lastrowid)

    for cid in inserted_ids:
        cur.execute("UPDATE complaints SET cluster_id = ? WHERE id = ?", (demo_cluster_id, cid))

    cur.execute(
        """
        INSERT INTO root_causes (
            cluster_id, hypothesis_title, hypothesis_description,
            departments_involved, supporting_evidence, related_complaint_ids,
            confidence_score, recommended_investigation, verification_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            demo_cluster_id,
            rc_title,
            rc_desc,
            json.dumps(depts_list),
            json.dumps(evidence),
            json.dumps(inserted_ids),
            conf_score,
            rc_inv,
            "Hypothesis — Requires Human Verification (Synthetic Demo)",
            now_iso,
        ),
    )
    demo_rc_id = int(cur.lastrowid)

    cur.execute(
        """
        INSERT INTO recommendations (
            root_cause_id, cluster_id, title, action_plan,
            target_department, priority, estimated_impact, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Proposed', ?)
        """,
        (
            demo_rc_id,
            demo_cluster_id,
            rec_title,
            rec_plan,
            rec_dept,
            "Critical",
            rec_impact,
            now_iso,
        ),
    )
    demo_rec_id = int(cur.lastrowid)

    demo_complaints = [
        _row_to_complaint_dict(r)
        for r in cur.execute("SELECT * FROM complaints WHERE id IN ({}) ORDER BY id ASC".format(",".join("?" * len(inserted_ids))), inserted_ids).fetchall()
    ]
    demo_cluster = dict(cur.execute("SELECT * FROM clusters WHERE id = ?", (demo_cluster_id,)).fetchone())
    demo_cluster["related_departments"] = json.loads(demo_cluster["related_departments"])
    demo_cluster["keywords"] = json.loads(demo_cluster["keywords"])

    demo_rc = dict(cur.execute("SELECT * FROM root_causes WHERE id = ?", (demo_rc_id,)).fetchone())
    demo_rc["departments_involved"] = json.loads(demo_rc["departments_involved"])
    demo_rc["supporting_evidence"] = json.loads(demo_rc["supporting_evidence"])
    demo_rc["related_complaint_ids"] = json.loads(demo_rc["related_complaint_ids"])

    demo_rec = dict(cur.execute("SELECT * FROM recommendations WHERE id = ?", (demo_rec_id,)).fetchone())
    conn.commit()
    conn.close()

    return {
        "status": "launched",
        "scenario": scenario_key,
        "is_synthetic": True,
        "label": "SYNTHETIC DEMO SCENARIO",
        "complaints": demo_complaints,
        "cluster": demo_cluster,
        "root_cause": demo_rc,
        "recommendation": demo_rec,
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
    parser.add_argument(
        "--intelligence",
        action="store_true",
        help="Compute smart similarity matches, cross-dept intelligence, risk predictions, and causal graphs",
    )
    parser.add_argument(
        "--similar",
        type=int,
        default=0,
        help="Find top similar complaints for a specific complaint ID",
    )
    parser.add_argument(
        "--demo-launch",
        action="store_true",
        help="Seed and link a clearly labeled synthetic demo scenario in SQLite",
    )
    parser.add_argument(
        "--scenario",
        default="road_water",
        help="Synthetic demo scenario key: road_water or drain_waste",
    )
    parser.add_argument(
        "--demo-reset",
        action="store_true",
        help="Remove synthetic demo records from SQLite",
    )
    args = parser.parse_args()

    if args.evaluate:
        res = evaluate_against_ground_truth(args.db, args.evaluate)
        print(json.dumps(res or {"matched_records": 0}))
    elif args.intelligence:
        print(json.dumps(compute_ai_intelligence(args.db)))
    elif args.similar > 0:
        print(json.dumps(find_similar_complaints(args.db, args.similar)))
    elif args.demo_launch:
        print(json.dumps(launch_demo_scenario(args.db, scenario=args.scenario)))
    elif args.demo_reset:
        print(json.dumps(reset_demo_scenario(args.db)))
    else:
        res = run_analysis(args.db)
        print(json.dumps(res))


if __name__ == "__main__":
    main()
