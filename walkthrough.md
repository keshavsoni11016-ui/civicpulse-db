# Security Summary

## Scope & Reviewed Files
- Express API & SQLite data access layer (`server.ts`)
- FastAPI service & Pydantic request schemas (`backend/main.py`, `backend/schemas.py`)
- CSV importer and AI root-cause engine (`backend/importer.py`, `backend/ai_engine.py`)
- Frontend pages and client API wrapper (`src/pages/ComplaintsPage.tsx`, `src/pages/HotspotMapPage.tsx`, `src/services/api.ts`)

## Issues Resolved
| Area | Issue Found | Fix Implemented |
| :--- | :--- | :--- |
| CSV Report Export | Text fields starting with `=`, `+`, `-`, `@`, tab, or carriage return were written raw into exported CSV cells, creating spreadsheet formula execution risk. | Neutralized leading formula characters in string cells with a leading `'` in both `csvEscape()` (`server.ts`) and `_safe_csv_cell()` (`backend/main.py`) while leaving numeric values unquoted. |
| Dataset Upload | `POST /api/dataset/upload` defaulted any unrecognized `fileType` value silently to `complaints.csv`, overwriting the active dataset on malformed input. | Restricted `fileType` strictly to `"complaints"` or `"ground_truth"` in both `server.ts` and `backend/schemas.py` / `backend/main.py`, returning HTTP `400`/`422` otherwise. |
| Foreign-Key Error Handling | `POST /api/recommendations` and `POST /api/work-orders` passed unverified `root_cause_id`, `cluster_id`, and `recommendation_id` values directly to SQLite, triggering unhandled HTTP `500` constraint errors. | Verified referenced parent rows exist in SQLite before insertion in both `server.ts` and `backend/main.py`, returning descriptive HTTP `400` client validation errors. |
| Coordinate Integrity | `POST /api/complaints` allowed submitting latitude without longitude (or vice versa), creating partially missing geospatial records. | Enforced paired coordinate validation in `ComplaintsPage.tsx`, `server.ts`, and `backend/schemas.py` so latitude and longitude must both be provided or both omitted. |
| Map Popup HTML Escaping | Leaflet marker popup rendering in `HotspotMapPage.tsx` escaped `<`, `>`, and `&` but omitted double and single quotes. | Added `&quot;` and `&#39;` escaping to `esc()`. |
| Response Hardening & Latency | Missing `X-Content-Type-Options` / `Referrer-Policy` headers, and `/api/health` / `/api/dashboard/summary` spawned a Python process for every CSV file status read. | Added security response headers in both backends and replaced subprocess CSV header checks with native Node file parsing in `server.ts`. |

## Safeguards Verified
- **Parameterized SQL Queries**: All SQLite queries in `server.ts` use prepared statement placeholders (`?`), and `backend/main.py` uses SQLAlchemy ORM parameter binding.
- **No Exposed Secrets**: Static scan confirmed zero hardcoded API keys or credentials; `.env` is ignored and unused secrets are absent.
- **Dependency Hygiene**: `bun audit` verified `0` known vulnerabilities across `305` dependencies.
- **AI Hypothesis Labeling**: Root-cause hypotheses retain explicit confidence scores, evidence citations, and unverified status markers (`Hypothesis — Requires Human Verification`).

## PoC Verification
Each fix was verified against the live Express server (`http://localhost:3000`) and SQLite database after server restart:

1. **Invalid Dataset Upload Target Rejected (`POST /api/dataset/upload`)**
   - Payload: `{"fileType": "../../evil", "csvContent": "title,description\na,b"}`
   - Result: Returns HTTP `400` (`{"error": "fileType must be 'complaints' or 'ground_truth'."}`); `output/complaints.csv` remains unmodified at 500 rows.
2. **CSV Formula Neutralization (`GET /api/reports/export`)**
   - Input complaint title: `=cmd|' /C calc'!A0`
   - Result: Exported CSV cell starts with `'=cmd|' /C calc'!A0`, preventing automatic spreadsheet formula evaluation.
3. **Half-Missing Coordinates Rejected (`POST /api/complaints`)**
   - Payload with `latitude: 12.9716` and `longitude: null`
   - Result: Returns HTTP `400` (`{"error": "Both latitude and longitude must be provided together."}`); no partial geo row is inserted.
4. **Non-Existent Foreign Keys Rejected Cleanly (`POST /api/recommendations` & `POST /api/work-orders`)**
   - Payloads with `root_cause_id: 999999` or `recommendation_id: 999999`
   - Result: Both endpoints return HTTP `400` with explicit validation messages instead of unhandled SQLite HTTP `500` errors.
