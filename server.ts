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

function parseCsvFirstHeaderAndCount(rawText: string): { headers: string[]; rowCount: number } {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  if (!text) return { headers: [], rowCount: 0 };

  const headers: string[] = [];
  let inQuotes = false;
  let field = "";
  let recordIndex = 0;
  let hasContentInRecord = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          if (recordIndex === 0) field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else if (recordIndex === 0) {
        field += ch;
      }
      hasContentInRecord = true;
    } else if (ch === '"') {
      inQuotes = true;
      hasContentInRecord = true;
    } else if (ch === ",") {
      if (recordIndex === 0) {
        headers.push(field);
        field = "";
      }
      hasContentInRecord = true;
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i += 1;
      }
      if (hasContentInRecord) {
        if (recordIndex === 0) {
          headers.push(field);
          field = "";
        }
        recordIndex += 1;
        hasContentInRecord = false;
      }
    } else {
      if (recordIndex === 0) field += ch;
      hasContentInRecord = true;
    }
  }

  if (hasContentInRecord) {
    if (recordIndex === 0) headers.push(field);
    recordIndex += 1;
  }

  return {
    headers,
    rowCount: Math.max(0, recordIndex - 1),
  };
}

async function inspectDatasetFiles() {
  const complaintsExists = fs.existsSync(COMPLAINTS_CSV);
  const gtExists = fs.existsSync(GROUND_TRUTH_CSV);
  let csvColumns: string[] = [];
  let csvRowCount = 0;

  if (complaintsExists) {
    const raw = fs.readFileSync(COMPLAINTS_CSV, "utf8");
    const parsed = parseCsvFirstHeaderAndCount(raw);
    csvColumns = parsed.headers;
    csvRowCount = parsed.rowCount;
  }

  const missingFiles: string[] = [];
  if (!complaintsExists) missingFiles.push("output/complaints.csv");
  if (!gtExists) missingFiles.push("output/ground_truth.csv");

  return {
    complaints_csv_exists: complaintsExists,
    ground_truth_csv_exists: gtExists,
    complaints_csv_path: COMPLAINTS_CSV,
    ground_truth_csv_path: GROUND_TRUTH_CSV,
    csv_columns: csvColumns,
    csv_row_count: csvRowCount,
    missing_files: missingFiles,
  };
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
  if (val === null || val === undefined) return "";
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  let s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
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
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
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
      if (fileType !== "complaints" && fileType !== "ground_truth") {
        res.status(400).json({ error: "fileType must be 'complaints' or 'ground_truth'." });
        return;
      }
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

  // 2. Dashboard Summary (supports optional ?days=7|14|30|all and ?department=...)
  app.get("/api/dashboard/summary", async (req, res) => {
    try {
      const daysParam = typeof req.query.days === "string" ? req.query.days.trim().toLowerCase() : "all";
      const deptParam = typeof req.query.department === "string" ? req.query.department.trim() : "All";

      const allDepartmentsList = (
        db.prepare("SELECT DISTINCT department_name FROM complaints ORDER BY department_name ASC").all() as Array<{
          department_name: string;
        }>
      ).map((r) => r.department_name);

      const conditions: string[] = [];
      const params: Array<string | number> = [];

      if (deptParam && deptParam !== "All") {
        conditions.push("department_name = ?");
        params.push(deptParam);
      }

      if (daysParam === "7" || daysParam === "14" || daysParam === "30") {
        const daysNum = Number(daysParam);
        const maxDateRow = db
          .prepare("SELECT MAX(substr(reported_at, 1, 10)) AS max_d FROM complaints WHERE reported_at IS NOT NULL")
          .get() as { max_d: string | null };
        const anchorMs = maxDateRow?.max_d ? Date.parse(`${maxDateRow.max_d}T23:59:59Z`) : Date.now();
        const cutoffIso = new Date((Number.isFinite(anchorMs) ? anchorMs : Date.now()) - daysNum * 86400 * 1000)
          .toISOString()
          .slice(0, 10);
        conditions.push("substr(reported_at, 1, 10) >= ?");
        params.push(cutoffIso);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const counts = db
        .prepare(
          `SELECT
            COUNT(*) AS total_complaints,
            SUM(CASE WHEN status IN ('Pending', 'In Progress', 'Escalated') THEN 1 ELSE 0 END) AS pending_complaints,
            SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved_complaints,
            SUM(CASE WHEN is_recurring = 1 THEN 1 ELSE 0 END) AS recurring_complaints
          FROM complaints ${whereClause}`
        )
        .get(...params) as Record<string, number | null>;

      const clusterRowsFull = db
        .prepare("SELECT id, complaint_count, related_departments FROM clusters")
        .all() as Array<{ id: number; complaint_count: number; related_departments: string }>;

      const filteredClusters =
        deptParam && deptParam !== "All"
          ? clusterRowsFull.filter((cl) =>
              safeJsonParse<string[]>(cl.related_departments, []).includes(deptParam)
            )
          : clusterRowsFull;

      const clustersCount = filteredClusters.length;
      const crossDeptCorrelations = filteredClusters.filter(
        (cl) => safeJsonParse<string[]>(cl.related_departments, []).length >= 2
      ).length;

      const rootCauseRowsAll = db
        .prepare(
          `SELECT id, cluster_id, hypothesis_title, confidence_score, departments_involved, verification_status, related_complaint_ids, created_at
           FROM root_causes
           ORDER BY confidence_score DESC`
        )
        .all() as Array<Record<string, unknown>>;

      const rootCauseRows =
        deptParam && deptParam !== "All"
          ? rootCauseRowsAll.filter((rc) =>
              safeJsonParse<string[]>(rc.departments_involved, []).includes(deptParam)
            )
          : rootCauseRowsAll;

      const rootCausesCount = rootCauseRows.length;
      const openWorkOrders = (
        db
          .prepare(
            deptParam && deptParam !== "All"
              ? "SELECT COUNT(*) AS cnt FROM work_orders WHERE status != 'Completed' AND LOWER(assigned_department) LIKE ?"
              : "SELECT COUNT(*) AS cnt FROM work_orders WHERE status != 'Completed'"
          )
          .get(...(deptParam && deptParam !== "All" ? [`%${deptParam.toLowerCase()}%`] : [])) as { cnt: number }
      ).cnt;

      const deptRows = db
        .prepare(
          `SELECT department_name AS department, COUNT(*) AS count
           FROM complaints ${whereClause}
           GROUP BY department_name
           ORDER BY count DESC`
        )
        .all(...params) as Array<{ department: string; count: number }>;

      const trendRows = db
        .prepare(
          `SELECT substr(reported_at, 1, 10) AS date,
                  COUNT(*) AS total,
                  SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved,
                  SUM(CASE WHEN is_recurring = 1 THEN 1 ELSE 0 END) AS recurring
           FROM complaints ${whereClause}
           GROUP BY substr(reported_at, 1, 10)
           ORDER BY date ASC`
        )
        .all(...params) as Array<{ date: string; total: number; resolved: number; recurring: number }>;

      const allComplaintRows = db
        .prepare(
          `SELECT ward, location_text, department_name, status, is_recurring FROM complaints ${whereClause}`
        )
        .all(...params) as Array<{
          ward: string | null;
          location_text: string | null;
          department_name: string;
          status: string;
          is_recurring: number;
        }>;

      const wardMap = new Map<
        string,
        {
          ward: string;
          total: number;
          recurring: number;
          resolved: number;
          pending: number;
          escalated: number;
          depts: Map<string, number>;
        }
      >();
      for (const r of allComplaintRows) {
        const wName = (r.ward || r.location_text || "Unassigned Area").trim();
        let entry = wardMap.get(wName);
        if (!entry) {
          entry = {
            ward: wName,
            total: 0,
            recurring: 0,
            resolved: 0,
            pending: 0,
            escalated: 0,
            depts: new Map(),
          };
          wardMap.set(wName, entry);
        }
        entry.total += 1;
        if (r.is_recurring) entry.recurring += 1;
        if (r.status === "Resolved") entry.resolved += 1;
        else entry.pending += 1;
        if (r.status === "Escalated") entry.escalated += 1;
        entry.depts.set(r.department_name, (entry.depts.get(r.department_name) || 0) + 1);
      }

      const wardDistribution = Array.from(wardMap.values())
        .sort((a, b) => b.total - a.total)
        .slice(0, 10)
        .map((w) => ({
          ward: w.ward,
          total: w.total,
          recurring: w.recurring,
          resolved: w.resolved,
        }));

      const highRiskAreas = Array.from(wardMap.values())
        .map((w) => {
          const t = w.total || 1;
          const recShare = w.recurring / t;
          const pendShare = w.pending / t;
          let raw = Math.min(0.45, recShare * 0.45) + Math.min(0.3, pendShare * 0.3) + Math.min(0.25, w.escalated * 0.04);
          if (w.recurring >= 10) raw += 0.1;
          const riskScore = Math.round(Math.min(0.98, Math.max(0.1, raw)) * 100) / 100;
          const riskLevel =
            riskScore >= 0.65 || w.recurring >= 12
              ? "High"
              : riskScore >= 0.38 || w.recurring >= 4
              ? "Medium"
              : "Low";
          const topDept =
            Array.from(w.depts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "Municipal Operations";
          return {
            ward: w.ward,
            total: w.total,
            recurring: w.recurring,
            escalated: w.escalated,
            risk_level: riskLevel,
            risk_score: riskScore,
            primary_department: topDept,
          };
        })
        .sort((a, b) => b.risk_score - a.risk_score || b.recurring - a.recurring);

      const alertConditions = [...conditions, "status != 'Resolved'", "(priority IN ('Critical', 'High') OR status = 'Escalated')"];
      const priorityAlerts = (
        db
          .prepare(
            `SELECT * FROM complaints
             WHERE ${alertConditions.join(" AND ")}
             ORDER BY CASE priority WHEN 'Critical' THEN 0 WHEN 'High' THEN 1 ELSE 2 END, id DESC
             LIMIT 6`
          )
          .all(...params) as Array<Record<string, unknown>>
      ).map(formatComplaint);

      const recentRows = db
        .prepare(`SELECT * FROM complaints ${whereClause} ORDER BY id DESC LIMIT 8`)
        .all(...params) as Array<Record<string, unknown>>;

      const recentWos = db
        .prepare("SELECT work_order_code, title, assigned_department, status, updated_at, created_at FROM work_orders ORDER BY id DESC LIMIT 4")
        .all() as Array<Record<string, string>>;
      const recentRecs = db
        .prepare("SELECT title, target_department, status, reviewed_at, created_at FROM recommendations ORDER BY id DESC LIMIT 3")
        .all() as Array<Record<string, string | null>>;

      const recentActivity: Array<{ type: string; title: string; detail: string; timestamp: string }> = [];
      for (const wo of recentWos) {
        recentActivity.push({
          type: "work_order",
          title: `${wo.work_order_code}: ${wo.title}`,
          detail: `${wo.assigned_department} · ${wo.status}`,
          timestamp: wo.updated_at || wo.created_at,
        });
      }
      for (const rec of recentRecs) {
        recentActivity.push({
          type: "recommendation",
          title: String(rec.title),
          detail: `Recommendation ${rec.status} · ${rec.target_department}`,
          timestamp: String(rec.reviewed_at || rec.created_at || ""),
        });
      }
      for (const rc of rootCauseRows.slice(0, 2)) {
        recentActivity.push({
          type: "root_cause",
          title: String(rc.hypothesis_title),
          detail: `${Math.round(Number(rc.confidence_score) * 100)}% confidence hypothesis`,
          timestamp: String(rc.created_at),
        });
      }
      for (const c of recentRows.slice(0, 4)) {
        recentActivity.push({
          type: "complaint",
          title: `[${c.external_id || c.id}] ${c.title}`,
          detail: `${c.department_name} · ${c.status}`,
          timestamp: String(c.updated_at || c.created_at),
        });
      }
      recentActivity.sort((a, b) => (b.timestamp || "").localeCompare(a.timestamp || ""));

      const latestAiInsights = rootCauseRows.slice(0, 4).map((rc) => ({
        id: rc.id,
        hypothesis_title: rc.hypothesis_title,
        confidence_score: rc.confidence_score,
        departments_involved: safeJsonParse<string[]>(rc.departments_involved, []),
        verification_status: rc.verification_status,
        related_count: safeJsonParse<number[]>(rc.related_complaint_ids, []).length,
      }));

      const dataset = await inspectDatasetFiles();

      const allRecRows = db
        .prepare("SELECT id, root_cause_id, cluster_id, status FROM recommendations")
        .all() as Array<{ id: number; root_cause_id: number | null; cluster_id: number | null; status: string }>;
      const allWoRows = db
        .prepare("SELECT id, root_cause_id, status FROM work_orders")
        .all() as Array<{ id: number; root_cause_id: number | null; status: string }>;

      const hotspotClusters = filteredClusters.filter((cl) => Number(cl.complaint_count || 0) >= 3);
      const recByCluster = new Map<number, { status: string }>();
      for (const r of allRecRows) {
        if (r.cluster_id !== null && !recByCluster.has(Number(r.cluster_id))) {
          recByCluster.set(Number(r.cluster_id), { status: r.status });
        }
      }
      const rcByCluster = new Map<number, number>();
      for (const rc of rootCauseRowsAll) {
        if (rc.cluster_id !== null && !rcByCluster.has(Number(rc.cluster_id))) {
          rcByCluster.set(Number(rc.cluster_id), Number(rc.id));
        }
      }
      const woRcSet = new Set<number>(
        allWoRows.filter((w) => w.root_cause_id !== null).map((w) => Number(w.root_cause_id))
      );

      let estimatedAvoided = 0;
      for (const cl of filteredClusters) {
        const clSize = Number(cl.complaint_count || 0);
        const linkedRec = recByCluster.get(Number(cl.id));
        const linkedRcId = rcByCluster.get(Number(cl.id));
        const hasWo = linkedRcId !== undefined && woRcSet.has(linkedRcId);
        if (hasWo || linkedRec?.status === "Approved") {
          estimatedAvoided += Math.round(clSize * 0.72);
        } else if (linkedRec?.status === "Proposed") {
          estimatedAvoided += Math.round(clSize * 0.45);
        }
      }

      const totalCount = counts.total_complaints || 0;
      const recurringCount = counts.recurring_complaints || 0;
      const repeatPct = totalCount > 0 ? Math.round((recurringCount / totalCount) * 1000) / 10 : 0;
      estimatedAvoided = Math.min(recurringCount, estimatedAvoided);
      const approvedActions = allRecRows.filter((r) => r.status === "Approved").length;
      const completedWos = allWoRows.filter((w) => w.status === "Completed").length;
      const highRiskCount = highRiskAreas.filter((a) => a.risk_level === "High").length;
      const reductionPct = recurringCount > 0 ? Math.round((estimatedAvoided / recurringCount) * 100) : 0;

      const preventionImpact = {
        repeat_complaints: recurringCount,
        recurring_hotspots: hotspotClusters.length,
        high_risk_areas: highRiskCount,
        preventive_actions_total: allRecRows.length,
        approved_preventive_actions: approvedActions,
        active_work_orders: openWorkOrders,
        completed_work_orders: completedWos,
        estimated_complaints_avoided: estimatedAvoided,
        estimated_repeat_reduction_pct: reductionPct,
        is_simulated_estimate: true,
        methodology_note:
          "Simulated estimate calculated dynamically from SQLite recurring cluster sizes (72% modeled recurrence interruption for approved/dispatched plans, 45% potential for proposed plans).",
      };

      res.json({
        total_complaints: totalCount,
        pending_complaints: counts.pending_complaints || 0,
        resolved_complaints: counts.resolved_complaints || 0,
        recurring_complaints: recurringCount,
        repeat_complaint_pct: repeatPct,
        ai_clusters: clustersCount,
        cross_department_correlations: crossDeptCorrelations,
        root_cause_alerts: rootCausesCount,
        open_work_orders: openWorkOrders,
        high_risk_count: highRiskCount,
        departments_list: allDepartmentsList,
        active_filters: {
          days: daysParam,
          department: deptParam,
        },
        prevention_impact: preventionImpact,
        department_wise: deptRows,
        ward_distribution: wardDistribution,
        high_risk_areas: highRiskAreas.slice(0, 6),
        complaint_trends: trendRows.slice(-30),
        recent_complaints: recentRows.map(formatComplaint),
        priority_alerts: priorityAlerts,
        recent_activity: recentActivity.slice(0, 8),
        latest_ai_insights: latestAiInsights,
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
      const ward = typeof req.query.ward === "string" ? req.query.ward.trim().toLowerCase() : "";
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
      if (ward && ward !== "all") {
        conditions.push("(LOWER(COALESCE(ward, '')) LIKE ? OR LOWER(COALESCE(location_text, '')) LIKE ?)");
        const likeWard = `%${ward}%`;
        params.push(likeWard, likeWard);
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

      if (title.length < 3 || title.length > 300) {
        res.status(400).json({ error: "Complaint title must be between 3 and 300 characters." });
        return;
      }
      if (description.length < 5 || description.length > 5000) {
        res.status(400).json({ error: "Complaint description must be between 5 and 5000 characters." });
        return;
      }
      if (departmentName.length < 2 || departmentName.length > 160) {
        res.status(400).json({ error: "Department name must be between 2 and 160 characters." });
        return;
      }

      if (body.status !== undefined && body.status !== "" && (typeof body.status !== "string" || !VALID_COMPLAINT_STATUSES.has(body.status))) {
        res.status(400).json({ error: "Invalid complaint status value." });
        return;
      }
      if (body.priority !== undefined && body.priority !== "" && (typeof body.priority !== "string" || !VALID_PRIORITIES.has(body.priority))) {
        res.status(400).json({ error: "Invalid priority value." });
        return;
      }

      const status =
        typeof body.status === "string" && VALID_COMPLAINT_STATUSES.has(body.status) ? body.status : "Pending";
      const priority = typeof body.priority === "string" && VALID_PRIORITIES.has(body.priority) ? body.priority : "Medium";
      const category = typeof body.category === "string" ? body.category.trim().slice(0, 120) || null : null;
      const locationText = typeof body.location_text === "string" ? body.location_text.trim().slice(0, 300) || null : null;
      const ward = typeof body.ward === "string" ? body.ward.trim().slice(0, 120) || null : null;
      const citizenName = typeof body.citizen_name === "string" ? body.citizen_name.trim().slice(0, 160) || null : null;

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
      if ((latitude === null) !== (longitude === null)) {
        res.status(400).json({ error: "Both latitude and longitude must be provided together." });
        return;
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

  // 5. Get Single Complaint (with live TF-IDF similar matches)
  app.get("/api/complaints/:id", async (req, res) => {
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
      try {
        const similar = await runPythonJson([
          path.resolve(BACKEND_DIR, "ai_engine.py"),
          "--db",
          DB_PATH,
          "--similar",
          String(id),
        ]);
        out.similar_complaints = similar;
      } catch {
        out.similar_complaints = [];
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

  // 7b. Upgraded AI Intelligence (Smart Detection, Cross-Dept Links, Risk Predictions, Causal Graphs)
  app.get("/api/ai/intelligence", async (_req, res) => {
    try {
      const result = await runPythonJson([
        path.resolve(BACKEND_DIR, "ai_engine.py"),
        "--db",
        DB_PATH,
        "--intelligence",
      ]);
      res.json(result);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to compute AI intelligence insights." });
    }
  });

  // 7c. Smart Demo Mode (Clearly Labeled Synthetic Scenario in SQLite)
  app.post("/api/demo/launch", async (req, res) => {
    try {
      const scenarioRaw = typeof req.body?.scenario === "string" ? req.body.scenario.trim().toLowerCase() : "road_water";
      const scenario = scenarioRaw === "drain_waste" ? "drain_waste" : "road_water";
      const result = await runPythonJson([
        path.resolve(BACKEND_DIR, "ai_engine.py"),
        "--db",
        DB_PATH,
        "--demo-launch",
        "--scenario",
        scenario,
      ]);
      res.json(result);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to launch synthetic AI demo scenario." });
    }
  });

  app.post("/api/demo/reset", async (_req, res) => {
    try {
      const result = await runPythonJson([
        path.resolve(BACKEND_DIR, "ai_engine.py"),
        "--db",
        DB_PATH,
        "--demo-reset",
      ]);
      res.json(result);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to clear synthetic demo scenario." });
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

  // 9b. Human Verification Workflow for AI Root-Cause Hypotheses
  app.patch("/api/root-causes/:id/verify", (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Invalid root cause ID." });
        return;
      }
      const existing = db.prepare("SELECT * FROM root_causes WHERE id = ?").get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: "Root-cause hypothesis not found." });
        return;
      }

      const body = (req.body || {}) as { decision?: unknown; note?: unknown };
      const decision = typeof body.decision === "string" ? body.decision.trim().toLowerCase() : "verify";
      if (!["verify", "dispute", "reset"].includes(decision)) {
        res.status(400).json({ error: "decision must be 'verify', 'dispute', or 'reset'." });
        return;
      }
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";

      let nextStatus = "Hypothesis — Requires Human Verification";
      if (decision === "verify") {
        nextStatus = note ? `Verified by Field Engineer — ${note}` : "Verified by Field Engineer";
      } else if (decision === "dispute") {
        nextStatus = note ? `Disputed — Requires Re-Evaluation (${note})` : "Disputed — Requires Re-Evaluation";
      }

      db.prepare("UPDATE root_causes SET verification_status = ? WHERE id = ?").run(nextStatus, id);
      const updated = db.prepare("SELECT * FROM root_causes WHERE id = ?").get(id) as Record<string, unknown>;
      res.json({
        id: updated.id,
        cluster_id: updated.cluster_id,
        hypothesis_title: updated.hypothesis_title,
        hypothesis_description: updated.hypothesis_description,
        departments_involved: safeJsonParse<string[]>(updated.departments_involved, []),
        supporting_evidence: safeJsonParse<string[]>(updated.supporting_evidence, []),
        related_complaint_ids: safeJsonParse<number[]>(updated.related_complaint_ids, []),
        confidence_score: updated.confidence_score,
        recommended_investigation: updated.recommended_investigation,
        verification_status: updated.verification_status,
        created_at: updated.created_at,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to update hypothesis verification status." });
    }
  });

  // 10. List Recommendations (with linked root cause & complaint evidence)
  app.get("/api/recommendations", (_req, res) => {
    try {
      const rows = db.prepare("SELECT * FROM recommendations ORDER BY id DESC").all() as Array<Record<string, unknown>>;
      const rcRows = db
        .prepare("SELECT id, hypothesis_title, confidence_score, related_complaint_ids FROM root_causes")
        .all() as Array<Record<string, unknown>>;
      const rcMap = new Map<number, Record<string, unknown>>();
      for (const rc of rcRows) {
        rcMap.set(Number(rc.id), rc);
      }

      const enriched = rows.map((rec) => {
        const rc = rec.root_cause_id ? rcMap.get(Number(rec.root_cause_id)) : undefined;
        let relatedComplaints: Array<Record<string, unknown>> = [];
        if (rc) {
          const relIds = safeJsonParse<number[]>(rc.related_complaint_ids, [])
            .slice(0, 4)
            .filter((n) => Number.isInteger(n));
          if (relIds.length > 0) {
            const placeholders = relIds.map(() => "?").join(",");
            relatedComplaints = db
              .prepare(`SELECT id, external_id, title, department_name, status FROM complaints WHERE id IN (${placeholders})`)
              .all(...relIds) as Array<Record<string, unknown>>;
          }
        } else if (rec.cluster_id) {
          relatedComplaints = db
            .prepare("SELECT id, external_id, title, department_name, status FROM complaints WHERE cluster_id = ? LIMIT 4")
            .all(Number(rec.cluster_id)) as Array<Record<string, unknown>>;
        }
        return {
          ...rec,
          root_cause_title: rc ? rc.hypothesis_title : null,
          confidence_score: rc ? rc.confidence_score : null,
          related_complaints: relatedComplaints,
        };
      });

      res.json(enriched);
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
      const rootCauseId = body.root_cause_id === undefined || body.root_cause_id === null ? null : Number(body.root_cause_id);
      const clusterId = body.cluster_id === undefined || body.cluster_id === null ? null : Number(body.cluster_id);

      if (title.length < 3 || actionPlan.length < 5 || targetDepartment.length < 2) {
        res.status(400).json({ error: "Title, action plan, and target department are required." });
        return;
      }
      if (rootCauseId !== null) {
        if (!Number.isInteger(rootCauseId) || rootCauseId <= 0 || !db.prepare("SELECT 1 FROM root_causes WHERE id = ?").get(rootCauseId)) {
          res.status(400).json({ error: "Referenced root_cause_id does not exist." });
          return;
        }
      }
      if (clusterId !== null) {
        if (!Number.isInteger(clusterId) || clusterId <= 0 || !db.prepare("SELECT 1 FROM clusters WHERE id = ?").get(clusterId)) {
          res.status(400).json({ error: "Referenced cluster_id does not exist." });
          return;
        }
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
      const recommendationId =
        body.recommendation_id === undefined || body.recommendation_id === null ? null : Number(body.recommendation_id);
      const rootCauseId =
        body.root_cause_id === undefined || body.root_cause_id === null ? null : Number(body.root_cause_id);

      if (title.length < 3 || description.length < 5 || assignedDepartment.length < 2) {
        res.status(400).json({ error: "Work order title, description, and assigned department are required." });
        return;
      }
      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        res.status(400).json({ error: "due_date must be formatted as YYYY-MM-DD." });
        return;
      }
      if (recommendationId !== null) {
        if (
          !Number.isInteger(recommendationId) ||
          recommendationId <= 0 ||
          !db.prepare("SELECT 1 FROM recommendations WHERE id = ?").get(recommendationId)
        ) {
          res.status(400).json({ error: "Referenced recommendation_id does not exist." });
          return;
        }
      }
      if (rootCauseId !== null) {
        if (
          !Number.isInteger(rootCauseId) ||
          rootCauseId <= 0 ||
          !db.prepare("SELECT 1 FROM root_causes WHERE id = ?").get(rootCauseId)
        ) {
          res.status(400).json({ error: "Referenced root_cause_id does not exist." });
          return;
        }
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
      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        res.status(400).json({ error: "due_date must be formatted as YYYY-MM-DD." });
        return;
      }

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
