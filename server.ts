import express from "express";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const BACKEND_DIR = path.resolve(__dirname, "backend");
const OUTPUT_DIR = path.resolve(__dirname, "output");
const DB_PATH = path.resolve(BACKEND_DIR, "civicpulse.db");
const COMPLAINTS_CSV = path.resolve(OUTPUT_DIR, "complaints.csv");
const GROUND_TRUTH_CSV = path.resolve(OUTPUT_DIR, "ground_truth.csv");

fs.mkdirSync(BACKEND_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      code TEXT NOT NULL,
      head_officer TEXT,
      contact_email TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clusters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cluster_label TEXT NOT NULL,
      summary TEXT NOT NULL,
      primary_department TEXT NOT NULL,
      related_departments TEXT NOT NULL DEFAULT '[]',
      keywords TEXT NOT NULL DEFAULT '[]',
      complaint_count INTEGER NOT NULL DEFAULT 0,
      avg_similarity REAL NOT NULL DEFAULT 0.0,
      ward_focus TEXT,
      center_lat REAL,
      center_lng REAL,
      time_span_days REAL DEFAULT 0.0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id TEXT UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      department_id INTEGER REFERENCES departments(id),
      department_name TEXT NOT NULL,
      category TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      priority TEXT NOT NULL DEFAULT 'Medium',
      location_text TEXT,
      ward TEXT,
      latitude REAL,
      longitude REAL,
      citizen_name TEXT,
      reported_at TEXT NOT NULL,
      is_recurring INTEGER NOT NULL DEFAULT 0,
      cluster_id INTEGER REFERENCES clusters(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS root_causes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cluster_id INTEGER REFERENCES clusters(id),
      hypothesis_title TEXT NOT NULL,
      hypothesis_description TEXT NOT NULL,
      departments_involved TEXT NOT NULL DEFAULT '[]',
      supporting_evidence TEXT NOT NULL DEFAULT '[]',
      related_complaint_ids TEXT NOT NULL DEFAULT '[]',
      confidence_score REAL NOT NULL DEFAULT 0.5,
      recommended_investigation TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'Hypothesis — Requires Human Verification',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recommendations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      root_cause_id INTEGER REFERENCES root_causes(id),
      cluster_id INTEGER REFERENCES clusters(id),
      title TEXT NOT NULL,
      action_plan TEXT NOT NULL,
      target_department TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'High',
      estimated_impact TEXT,
      status TEXT NOT NULL DEFAULT 'Proposed',
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_order_code TEXT UNIQUE NOT NULL,
      recommendation_id INTEGER REFERENCES recommendations(id),
      root_cause_id INTEGER REFERENCES root_causes(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      assigned_department TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'High',
      status TEXT NOT NULL DEFAULT 'Open',
      due_date TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

function utcNowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function runPythonJson(args: string[]): Promise<Record<string, unknown>> {
  const { stdout } = await execFileAsync("python3", args, {
    cwd: __dirname,
    timeout: 60000,
    maxBuffer: 10 * 1024 * 1024,
  });
  return JSON.parse(stdout.trim()) as Record<string, unknown>;
}

async function inspectDatasetFiles() {
  const res = await runPythonJson([
    "-c",
    `import json; from backend.importer import inspect_dataset_files; print(json.dumps(inspect_dataset_files()))`,
  ]);
  return res;
}

async function importExistingCsvIfPresent() {
  if (!fs.existsSync(COMPLAINTS_CSV)) {
    return null;
  }
  return runPythonJson([
    "-c",
    `import json; from backend.importer import import_complaints_csv; print(json.dumps(import_complaints_csv(${JSON.stringify(
      DB_PATH
    )})))`,
  ]);
}

function formatComplaint(row: Record<string, unknown>) {
  return {
    id: row.id,
    external_id: row.external_id,
    title: row.title,
    description: row.description,
    department_id: row.department_id,
    department_name: row.department_name,
    category: row.category,
    status: row.status,
    priority: row.priority,
    location_text: row.location_text,
    ward: row.ward,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    citizen_name: row.citizen_name,
    reported_at: row.reported_at,
    is_recurring: Boolean(row.is_recurring),
    cluster_id: row.cluster_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

const VALID_COMPLAINT_STATUSES = new Set(["Pending", "In Progress", "Resolved", "Escalated"]);
const VALID_PRIORITIES = new Set(["Low", "Medium", "High", "Critical"]);
const VALID_WO_STATUSES = new Set(["Open", "Assigned", "In Progress", "Completed", "Cancelled"]);

async function startServer() {
  initDatabase();

  // Auto-import output/complaints.csv on startup if present (idempotent, no duplicates)
  try {
    await importExistingCsvIfPresent();
  } catch (err) {
    console.error("Startup CSV import warning:", err);
  }

  const app = express();
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: "15mb" }));

  // 1. Health Check
  app.get("/api/health", async (_req, res) => {
    try {
      const countRow = db.prepare("SELECT COUNT(*) AS cnt FROM complaints").get() as { cnt: number };
      const dataset = await inspectDatasetFiles();
      res.json({
        status: "ok",
        database: "sqlite",
        complaints_count: countRow.cnt,
        dataset,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to check system health." });
    }
  });

  // Dataset status & recovery endpoints (when output/complaints.csv is missing or user uploads CSV)
  app.get("/api/dataset/status", async (_req, res) => {
    try {
      const dataset = await inspectDatasetFiles();
      const countRow = db.prepare("SELECT COUNT(*) AS cnt FROM complaints").get() as { cnt: number };
      res.json({ ...dataset, db_complaints_count: countRow.cnt });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to inspect dataset status." });
    }
  });

  app.post("/api/dataset/import", async (_req, res) => {
    try {
      if (!fs.existsSync(COMPLAINTS_CSV)) {
        res.status(404).json({
          error: "output/complaints.csv was not found. Upload a CSV file or load the sample municipal dataset to continue.",
        });
        return;
      }
      const result = await importExistingCsvIfPresent();
      res.json(result);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to import complaints.csv." });
    }
  });

  app.post("/api/dataset/seed-sample", async (_req, res) => {
    try {
      const result = await runPythonJson([
        "-c",
        `import json; from backend.importer import generate_sample_dataset; print(json.dumps(generate_sample_dataset(${JSON.stringify(
          DB_PATH
        )}, 500)))`,
      ]);
      res.json(result);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to generate and import sample dataset." });
    }
  });

  app.post("/api/dataset/upload", async (req, res) => {
    try {
      const { fileType, csvContent } = req.body as { fileType?: string; csvContent?: string };
      if (!csvContent || typeof csvContent !== "string" || csvContent.trim().length < 5) {
        res.status(400).json({ error: "Valid CSV content is required." });
        return;
      }
      const targetName = fileType === "ground_truth" ? "ground_truth.csv" : "complaints.csv";
      const resolvedPath = path.resolve(OUTPUT_DIR, targetName);
      if (!resolvedPath.startsWith(OUTPUT_DIR + path.sep)) {
        res.status(400).json({ error: "Invalid dataset target." });
        return;
      }
      fs.writeFileSync(resolvedPath, csvContent, "utf8");

      if (targetName === "complaints.csv") {
        const importRes = await importExistingCsvIfPresent();
        res.json({ saved_to: `output/${targetName}`, import_result: importRes });
      } else {
        res.json({ saved_to: `output/${targetName}`, status: "saved" });
      }
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to save and import uploaded CSV." });
    }
  });

  // 2. Dashboard Summary
  app.get("/api/dashboard/summary", async (_req, res) => {
    try {
      const counts = db
        .prepare(
          `SELECT
            COUNT(*) AS total_complaints,
            SUM(CASE WHEN status IN ('Pending', 'In Progress', 'Escalated') THEN 1 ELSE 0 END) AS pending_complaints,
            SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved_complaints,
            SUM(CASE WHEN is_recurring = 1 THEN 1 ELSE 0 END) AS recurring_complaints
          FROM complaints`
        )
        .get() as Record<string, number | null>;

      const clustersCount = (db.prepare("SELECT COUNT(*) AS cnt FROM clusters").get() as { cnt: number }).cnt;
      const rootCausesCount = (db.prepare("SELECT COUNT(*) AS cnt FROM root_causes").get() as { cnt: number }).cnt;
      const openWorkOrders = (
        db.prepare("SELECT COUNT(*) AS cnt FROM work_orders WHERE status != 'Completed'").get() as { cnt: number }
      ).cnt;

      const deptRows = db
        .prepare(
          `SELECT department_name AS department, COUNT(*) AS count
           FROM complaints
           GROUP BY department_name
           ORDER BY count DESC`
        )
        .all() as Array<{ department: string; count: number }>;

      const trendRows = db
        .prepare(
          `SELECT substr(reported_at, 1, 10) AS date,
                  COUNT(*) AS total,
                  SUM(CASE WHEN is_recurring = 1 THEN 1 ELSE 0 END) AS recurring
           FROM complaints
           GROUP BY substr(reported_at, 1, 10)
           ORDER BY date ASC`
        )
        .all() as Array<{ date: string; total: number; recurring: number }>;

      const recentRows = db
        .prepare("SELECT * FROM complaints ORDER BY id DESC LIMIT 8")
        .all() as Array<Record<string, unknown>>;

      const dataset = await inspectDatasetFiles();

      res.json({
        total_complaints: counts.total_complaints || 0,
        pending_complaints: counts.pending_complaints || 0,
        resolved_complaints: counts.resolved_complaints || 0,
        recurring_complaints: counts.recurring_complaints || 0,
        ai_clusters: clustersCount,
        root_cause_alerts: rootCausesCount,
        open_work_orders: openWorkOrders,
        department_wise: deptRows,
        complaint_trends: trendRows.slice(-30),
        recent_complaints: recentRows.map(formatComplaint),
        dataset,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to load dashboard summary." });
    }
  });

  // 3. List Complaints
  app.get("/api/complaints", (req, res) => {
    try {
      const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
      const department = typeof req.query.department === "string" ? req.query.department.trim() : "";
      const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
      const recurring = req.query.recurring === "true";
      const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);
      const offset = Math.max(Number(req.query.offset) || 0, 0);

      const conditions: string[] = [];
      const params: Array<string | number> = [];

      if (department && department !== "All") {
        conditions.push("department_name = ?");
        params.push(department);
      }
      if (status && status !== "All") {
        conditions.push("status = ?");
        params.push(status);
      }
      if (recurring) {
        conditions.push("is_recurring = 1");
      }
      if (search) {
        conditions.push(
          "(LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(COALESCE(external_id, '')) LIKE ? OR LOWER(COALESCE(ward, '')) LIKE ? OR LOWER(COALESCE(location_text, '')) LIKE ?)"
        );
        const likeVal = `%${search}%`;
        params.push(likeVal, likeVal, likeVal, likeVal, likeVal);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      const totalRow = db
        .prepare(`SELECT COUNT(*) AS cnt FROM complaints ${whereClause}`)
        .get(...params) as { cnt: number };

      const items = db
        .prepare(`SELECT * FROM complaints ${whereClause} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .all(...params, limit, offset) as Array<Record<string, unknown>>;

      const departments = (
        db.prepare("SELECT DISTINCT department_name FROM complaints ORDER BY department_name ASC").all() as Array<{
          department_name: string;
        }>
      ).map((r) => r.department_name);

      res.json({
        total: totalRow.cnt,
        items: items.map(formatComplaint),
        departments,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to fetch complaints." });
    }
  });

  // 4. Create Complaint
  app.post("/api/complaints", (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const departmentName = typeof body.department_name === "string" ? body.department_name.trim() : "";

      if (title.length < 3) {
        res.status(400).json({ error: "Complaint title must be at least 3 characters." });
        return;
      }
      if (description.length < 5) {
        res.status(400).json({ error: "Complaint description must be at least 5 characters." });
        return;
      }
      if (departmentName.length < 2) {
        res.status(400).json({ error: "Department name is required." });
        return;
      }

      const status =
        typeof body.status === "string" && VALID_COMPLAINT_STATUSES.has(body.status) ? body.status : "Pending";
      const priority = typeof body.priority === "string" && VALID_PRIORITIES.has(body.priority) ? body.priority : "Medium";
      const category = typeof body.category === "string" ? body.category.trim() || null : null;
      const locationText = typeof body.location_text === "string" ? body.location_text.trim() || null : null;
      const ward = typeof body.ward === "string" ? body.ward.trim() || null : null;
      const citizenName = typeof body.citizen_name === "string" ? body.citizen_name.trim() || null : null;

      let latitude: number | null = null;
      let longitude: number | null = null;
      if (body.latitude !== undefined && body.latitude !== null && body.latitude !== "") {
        const latNum = Number(body.latitude);
        if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
          res.status(400).json({ error: "Latitude must be between -90 and 90." });
          return;
        }
        latitude = latNum;
      }
      if (body.longitude !== undefined && body.longitude !== null && body.longitude !== "") {
        const lngNum = Number(body.longitude);
        if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
          res.status(400).json({ error: "Longitude must be between -180 and 180." });
          return;
        }
        longitude = lngNum;
      }

      const now = utcNowIso();
      let deptRow = db.prepare("SELECT id, name FROM departments WHERE name = ?").get(departmentName) as
        | { id: number; name: string }
        | undefined;
      if (!deptRow) {
        const code =
          departmentName
            .split(/\s+/)
            .filter(Boolean)
            .map((w) => w[0].toUpperCase())
            .join("")
            .slice(0, 4) || "DEPT";
        const info = db
          .prepare("INSERT INTO departments (name, code, created_at) VALUES (?, ?, ?)")
          .run(departmentName, code, now);
        deptRow = { id: Number(info.lastInsertRowid), name: departmentName };
      }

      const maxIdRow = db.prepare("SELECT COALESCE(MAX(id), 0) AS max_id FROM complaints").get() as { max_id: number };
      let nextNum = maxIdRow.max_id + 1;
      let extId = `CMP-${String(nextNum).padStart(4, "0")}`;
      while (db.prepare("SELECT 1 FROM complaints WHERE external_id = ?").get(extId)) {
        nextNum += 1;
        extId = `CMP-${String(nextNum).padStart(4, "0")}`;
      }

      const reportedAt = typeof body.reported_at === "string" && body.reported_at.trim() ? body.reported_at.trim() : now;

      const insertInfo = db
        .prepare(
          `INSERT INTO complaints (
            external_id, title, description, department_id, department_name,
            category, status, priority, location_text, ward,
            latitude, longitude, citizen_name, reported_at,
            is_recurring, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(
          extId,
          title,
          description,
          deptRow.id,
          deptRow.name,
          category,
          status,
          priority,
          locationText,
          ward,
          latitude,
          longitude,
          citizenName,
          reportedAt,
          now,
          now
        );

      const created = db
        .prepare("SELECT * FROM complaints WHERE id = ?")
        .get(Number(insertInfo.lastInsertRowid)) as Record<string, unknown>;
      res.status(201).json(formatComplaint(created));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to create complaint." });
    }
  });

  // 5. Get Single Complaint
  app.get("/api/complaints/:id", (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Invalid complaint ID." });
        return;
      }
      const row = db.prepare("SELECT * FROM complaints WHERE id = ?").get(id) as Record<string, unknown> | undefined;
      if (!row) {
        res.status(404).json({ error: "Complaint not found." });
        return;
      }
      const out: Record<string, unknown> = formatComplaint(row);
      if (row.cluster_id) {
        const cl = db
          .prepare("SELECT id, cluster_label, summary, primary_department, avg_similarity FROM clusters WHERE id = ?")
          .get(Number(row.cluster_id)) as Record<string, unknown> | undefined;
        out.cluster = cl || null;
      }
      res.json(out);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to fetch complaint details." });
    }
  });

  // 6. Update Complaint
  app.patch("/api/complaints/:id", (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Invalid complaint ID." });
        return;
      }
      const existing = db.prepare("SELECT * FROM complaints WHERE id = ?").get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: "Complaint not found." });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const status =
        typeof body.status === "string"
          ? VALID_COMPLAINT_STATUSES.has(body.status)
            ? body.status
            : null
          : (existing.status as string);
      if (status === null) {
        res.status(400).json({ error: "Invalid status value." });
        return;
      }

      const priority =
        typeof body.priority === "string"
          ? VALID_PRIORITIES.has(body.priority)
            ? body.priority
            : null
          : (existing.priority as string);
      if (priority === null) {
        res.status(400).json({ error: "Invalid priority value." });
        return;
      }

      const departmentName =
        typeof body.department_name === "string" && body.department_name.trim()
          ? body.department_name.trim()
          : (existing.department_name as string);
      const now = utcNowIso();
      let departmentId = existing.department_id as number | null;
      if (departmentName !== existing.department_name) {
        let deptRow = db.prepare("SELECT id FROM departments WHERE name = ?").get(departmentName) as
          | { id: number }
          | undefined;
        if (!deptRow) {
          const code =
            departmentName
              .split(/\s+/)
              .filter(Boolean)
              .map((w) => w[0].toUpperCase())
              .join("")
              .slice(0, 4) || "DEPT";
          const info = db
            .prepare("INSERT INTO departments (name, code, created_at) VALUES (?, ?, ?)")
            .run(departmentName, code, now);
          deptRow = { id: Number(info.lastInsertRowid) };
        }
        departmentId = deptRow.id;
      }

      const locationText =
        typeof body.location_text === "string" ? body.location_text.trim() || null : (existing.location_text as string | null);
      const ward = typeof body.ward === "string" ? body.ward.trim() || null : (existing.ward as string | null);
      const isRecurring =
        typeof body.is_recurring === "boolean"
          ? body.is_recurring
            ? 1
            : 0
          : typeof body.is_recurring === "number"
          ? body.is_recurring
            ? 1
            : 0
          : (existing.is_recurring as number);

      db.prepare(
        `UPDATE complaints
         SET status = ?, priority = ?, department_id = ?, department_name = ?, location_text = ?, ward = ?, is_recurring = ?, updated_at = ?
         WHERE id = ?`
      ).run(status, priority, departmentId, departmentName, locationText, ward, isRecurring, now, id);

      const updated = db.prepare("SELECT * FROM complaints WHERE id = ?").get(id) as Record<string, unknown>;
      res.json(formatComplaint(updated));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to update complaint." });
    }
  });

  // 7. Run Real Python AI Analysis
  app.post("/api/analysis/run", async (_req, res) => {
    try {
      const result = await runPythonJson([path.resolve(BACKEND_DIR, "ai_engine.py"), "--db", DB_PATH]);
      res.json(result);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "AI analysis execution failed." });
    }
  });

  // 8. List Clusters
  app.get("/api/clusters", (_req, res) => {
    try {
      const clusters = db
        .prepare("SELECT * FROM clusters ORDER BY complaint_count DESC, id ASC")
        .all() as Array<Record<string, unknown>>;

      const getSamples = db.prepare("SELECT * FROM complaints WHERE cluster_id = ? ORDER BY id DESC LIMIT 10");

      const formatted = clusters.map((cl) => {
        const samples = (getSamples.all(Number(cl.id)) as Array<Record<string, unknown>>).map(formatComplaint);
        return {
          id: cl.id,
          cluster_label: cl.cluster_label,
          summary: cl.summary,
          primary_department: cl.primary_department,
          related_departments: safeJsonParse<string[]>(cl.related_departments, []),
          keywords: safeJsonParse<string[]>(cl.keywords, []),
          complaint_count: cl.complaint_count,
          avg_similarity: cl.avg_similarity,
          ward_focus: cl.ward_focus,
          center_lat: cl.center_lat ?? null,
          center_lng: cl.center_lng ?? null,
          time_span_days: cl.time_span_days ?? 0,
          created_at: cl.created_at,
          sample_complaints: samples,
        };
      });

      res.json(formatted);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to load clusters." });
    }
  });

  // 9. List Root Causes
  app.get("/api/root-causes", (_req, res) => {
    try {
      const rows = db
        .prepare("SELECT * FROM root_causes ORDER BY confidence_score DESC, id ASC")
        .all() as Array<Record<string, unknown>>;

      const formatted = rows.map((rc) => {
        const relIds = safeJsonParse<number[]>(rc.related_complaint_ids, []);
        let relatedComplaints: Array<Record<string, unknown>> = [];
        if (relIds.length > 0) {
          const subset = relIds.slice(0, 15).filter((n) => Number.isInteger(n));
          if (subset.length > 0) {
            const placeholders = subset.map(() => "?").join(",");
            const cRows = db
              .prepare(`SELECT * FROM complaints WHERE id IN (${placeholders})`)
              .all(...subset) as Array<Record<string, unknown>>;
            relatedComplaints = cRows.map(formatComplaint);
          }
        }
        return {
          id: rc.id,
          cluster_id: rc.cluster_id,
          hypothesis_title: rc.hypothesis_title,
          hypothesis_description: rc.hypothesis_description,
          departments_involved: safeJsonParse<string[]>(rc.departments_involved, []),
          supporting_evidence: safeJsonParse<string[]>(rc.supporting_evidence, []),
          related_complaint_ids: relIds,
          related_complaints: relatedComplaints,
          confidence_score: rc.confidence_score,
          recommended_investigation: rc.recommended_investigation,
          verification_status: rc.verification_status,
          created_at: rc.created_at,
        };
      });

      res.json(formatted);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to load root-cause hypotheses." });
    }
  });

  // 10. List Recommendations
  app.get("/api/recommendations", (_req, res) => {
    try {
      const rows = db.prepare("SELECT * FROM recommendations ORDER BY id DESC").all() as Array<Record<string, unknown>>;
      res.json(rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to load recommendations." });
    }
  });

  // Generate a preventive recommendation directly for a root cause (customizable or AI-templated)
  app.post("/api/recommendations", (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const actionPlan = typeof body.action_plan === "string" ? body.action_plan.trim() : "";
      const targetDepartment = typeof body.target_department === "string" ? body.target_department.trim() : "";
      const priority = typeof body.priority === "string" && VALID_PRIORITIES.has(body.priority) ? body.priority : "High";
      const estimatedImpact = typeof body.estimated_impact === "string" ? body.estimated_impact.trim() : null;
      const rootCauseId = typeof body.root_cause_id === "number" ? body.root_cause_id : null;
      const clusterId = typeof body.cluster_id === "number" ? body.cluster_id : null;

      if (title.length < 3 || actionPlan.length < 5 || targetDepartment.length < 2) {
        res.status(400).json({ error: "Title, action plan, and target department are required." });
        return;
      }

      const now = utcNowIso();
      const info = db
        .prepare(
          `INSERT INTO recommendations (
            root_cause_id, cluster_id, title, action_plan, target_department,
            priority, estimated_impact, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Proposed', ?)`
        )
        .run(rootCauseId, clusterId, title, actionPlan, targetDepartment, priority, estimatedImpact, now);

      const created = db
        .prepare("SELECT * FROM recommendations WHERE id = ?")
        .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
      res.status(201).json(created);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to create preventive recommendation." });
    }
  });

  // 11. Approve or Reject Recommendation
  app.post("/api/recommendations/:id/approve", (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Invalid recommendation ID." });
        return;
      }
      const existing = db.prepare("SELECT * FROM recommendations WHERE id = ?").get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: "Recommendation not found." });
        return;
      }

      const action = typeof req.body?.action === "string" ? req.body.action.toLowerCase() : "approve";
      const newStatus = action === "reject" ? "Rejected" : "Approved";
      const now = utcNowIso();
      db.prepare("UPDATE recommendations SET status = ?, reviewed_at = ? WHERE id = ?").run(newStatus, now, id);

      const updated = db.prepare("SELECT * FROM recommendations WHERE id = ?").get(id) as Record<string, unknown>;
      res.json(updated);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to update recommendation status." });
    }
  });

  // 12. List Work Orders
  app.get("/api/work-orders", (_req, res) => {
    try {
      const rows = db.prepare("SELECT * FROM work_orders ORDER BY id DESC").all() as Array<Record<string, unknown>>;
      res.json(rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to load work orders." });
    }
  });

  // 13. Create Work Order
  app.post("/api/work-orders", (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const assignedDepartment = typeof body.assigned_department === "string" ? body.assigned_department.trim() : "";
      const priority = typeof body.priority === "string" && VALID_PRIORITIES.has(body.priority) ? body.priority : "High";
      const dueDate = typeof body.due_date === "string" ? body.due_date.trim() || null : null;
      const notes = typeof body.notes === "string" ? body.notes.trim() || null : null;
      const recommendationId = typeof body.recommendation_id === "number" ? body.recommendation_id : null;
      const rootCauseId = typeof body.root_cause_id === "number" ? body.root_cause_id : null;

      if (title.length < 3 || description.length < 5 || assignedDepartment.length < 2) {
        res.status(400).json({ error: "Work order title, description, and assigned department are required." });
        return;
      }

      const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) AS max_id FROM work_orders").get() as { max_id: number };
      let nextNum = maxRow.max_id + 1;
      let code = `WO-${String(nextNum).padStart(4, "0")}`;
      while (db.prepare("SELECT 1 FROM work_orders WHERE work_order_code = ?").get(code)) {
        nextNum += 1;
        code = `WO-${String(nextNum).padStart(4, "0")}`;
      }

      const now = utcNowIso();
      const info = db
        .prepare(
          `INSERT INTO work_orders (
            work_order_code, recommendation_id, root_cause_id, title, description,
            assigned_department, priority, status, due_date, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?, ?)`
        )
        .run(
          code,
          recommendationId,
          rootCauseId,
          title,
          description,
          assignedDepartment,
          priority,
          dueDate,
          notes,
          now,
          now
        );

      const created = db
        .prepare("SELECT * FROM work_orders WHERE id = ?")
        .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
      res.status(201).json(created);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to create work order." });
    }
  });

  // 14. Update Work Order
  app.patch("/api/work-orders/:id", (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Invalid work order ID." });
        return;
      }
      const existing = db.prepare("SELECT * FROM work_orders WHERE id = ?").get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: "Work order not found." });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const status =
        typeof body.status === "string"
          ? VALID_WO_STATUSES.has(body.status)
            ? body.status
            : null
          : (existing.status as string);
      if (status === null) {
        res.status(400).json({ error: "Invalid work order status." });
        return;
      }

      const assignedDepartment =
        typeof body.assigned_department === "string" && body.assigned_department.trim()
          ? body.assigned_department.trim()
          : (existing.assigned_department as string);
      const priority =
        typeof body.priority === "string" && VALID_PRIORITIES.has(body.priority)
          ? body.priority
          : (existing.priority as string);
      const notes = typeof body.notes === "string" ? body.notes.trim() || null : (existing.notes as string | null);
      const dueDate =
        typeof body.due_date === "string" ? body.due_date.trim() || null : (existing.due_date as string | null);

      const now = utcNowIso();
      db.prepare(
        `UPDATE work_orders
         SET status = ?, assigned_department = ?, priority = ?, notes = ?, due_date = ?, updated_at = ?
         WHERE id = ?`
      ).run(status, assignedDepartment, priority, notes, dueDate, now, id);

      const updated = db.prepare("SELECT * FROM work_orders WHERE id = ?").get(id) as Record<string, unknown>;
      res.json(updated);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to update work order." });
    }
  });

  // 15. Reports Summary + Ground-Truth Evaluation
  app.get("/api/reports/summary", async (_req, res) => {
    try {
      const deptStats = db
        .prepare(
          `SELECT department_name AS department,
                  COUNT(*) AS total,
                  SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved,
                  SUM(CASE WHEN status != 'Resolved' THEN 1 ELSE 0 END) AS pending,
                  SUM(CASE WHEN is_recurring = 1 THEN 1 ELSE 0 END) AS recurring
           FROM complaints
           GROUP BY department_name
           ORDER BY total DESC`
        )
        .all();

      const totals = db
        .prepare(
          `SELECT COUNT(*) AS total_complaints,
                  SUM(CASE WHEN is_recurring = 1 THEN 1 ELSE 0 END) AS recurring_total
           FROM complaints`
        )
        .get() as { total_complaints: number; recurring_total: number | null };

      const clusterSummary = db
        .prepare(
          `SELECT id, cluster_label, primary_department, complaint_count, avg_similarity, ward_focus
           FROM clusters
           ORDER BY complaint_count DESC`
        )
        .all();

      const rootCauseRows = db
        .prepare(
          `SELECT id, hypothesis_title, confidence_score, departments_involved, verification_status
           FROM root_causes
           ORDER BY confidence_score DESC`
        )
        .all() as Array<Record<string, unknown>>;

      let groundTruthEval: Record<string, unknown> | null = null;
      if (fs.existsSync(GROUND_TRUTH_CSV)) {
        groundTruthEval = await runPythonJson([
          path.resolve(BACKEND_DIR, "ai_engine.py"),
          "--db",
          DB_PATH,
          "--evaluate",
          GROUND_TRUTH_CSV,
        ]);
      }

      res.json({
        department_stats: deptStats,
        total_complaints: totals.total_complaints || 0,
        recurring_total: totals.recurring_total || 0,
        cluster_summary: clusterSummary,
        root_cause_summary: rootCauseRows.map((r) => ({
          id: r.id,
          hypothesis_title: r.hypothesis_title,
          confidence_score: r.confidence_score,
          departments_involved: safeJsonParse<string[]>(r.departments_involved, []),
          verification_status: r.verification_status,
        })),
        ground_truth_evaluation: groundTruthEval,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to compile reports summary." });
    }
  });

  // 16. Export Complaints to CSV
  app.get("/api/reports/export", (_req, res) => {
    try {
      const rows = db.prepare("SELECT * FROM complaints ORDER BY id ASC").all() as Array<Record<string, unknown>>;
      const headers = [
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
      ];
      const lines = [headers.join(",")];
      for (const r of rows) {
        lines.push(headers.map((h) => csvEscape(r[h])).join(","));
      }
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="civicpulse_complaints_report.csv"');
      res.send(lines.join("\n"));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to export CSV report." });
    }
  });

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV === "production") {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.resolve(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`CivicPulse AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
