# CivicPulse AI – Nivaran Intelligence

**From Complaints to Preventive Intelligence.**

CivicPulse AI is a full-stack Grievance Root-Cause Intelligence and Repeat-Complaint Prevention platform for municipal operations.

## Project Structure

```text
CivicPulse-AI/
├── backend/
│   ├── ai_engine.py       # Python TF-IDF + Cosine Similarity + DBSCAN + Root-Cause & Evaluation engine
│   ├── database.py        # SQLAlchemy SQLite engine & session setup
│   ├── importer.py        # Idempotent CSV dataset importer & sample 500-complaint generator
│   ├── main.py            # Standalone FastAPI REST API (SQLAlchemy + Pydantic)
│   ├── models.py          # SQLite ORM models (6 tables)
│   ├── requirements.txt   # Python dependencies
│   └── schemas.py         # Pydantic schemas
├── output/
│   ├── complaints.csv     # Module 1 grievance dataset (place or upload here)
│   └── ground_truth.csv   # Optional evaluation-only cluster labels
├── src/
│   ├── components/        # Layout, DatasetBanner, StatusTag
│   ├── pages/             # Dashboard, Complaints, AI Analysis, Root Cause Explorer, Hotspot Map, Preventive Actions, Reports
│   ├── services/api.ts    # Centralized frontend API client
│   └── types/index.ts     # Shared TypeScript interfaces
├── server.ts              # Integrated Express + SQLite + Python AI Runner + Vite server (Port 3000)
└── start.sh               # Convenience startup script
```

## Quick Start (Integrated Full-Stack on Port 3000)

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

- If `output/complaints.csv` is present, it is imported automatically into `backend/civicpulse.db` on startup without creating duplicates.
- If `output/complaints.csv` is missing, the UI displays a clear notice allowing you to upload `complaints.csv` or click **Load 500 Sample Complaints** to generate and import a realistic municipal dataset.

## Running Standalone FastAPI Backend (Optional)

If you want to run the Python FastAPI server directly on port 8000:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```

Or run the convenience script:

```bash
chmod +x start.sh
./start.sh
```

## Deploying to Vercel

- **Single-project full-stack deploy (recommended)**: Deploy the repository root on Vercel. `vercel.json` builds the Vite frontend into `dist/` and routes `/api/*` requests to `api/index.py` (FastAPI + SQLite in `/tmp/civicpulse.db`).
- **Separate backend deploy**: If deploying `backend/` as its own Vercel project, `backend/vercel.json` routes all requests to `backend/main.py`; set `VITE_API_BASE_URL` on the frontend project to your backend URL.

