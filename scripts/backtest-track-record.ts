#!/usr/bin/env node
// Read-only ORB D1 → REGRESSED-verdict track-record summary (#8140, epic #8082). Queries audit_events for
// every `calibration.backtest_comparison` row #8138 persists (via recordAuditEvent), reconstructs each
// BacktestComparison from metadata_json, runs computeRegressedVerdictTrackRecord, and prints the summary.
// Pure aggregation lives in @loopover/engine; this file is the thin IO wrapper — mirrors
// scripts/backtest-corpus-export.ts / export-d1-data.ts.
//
//   tsx scripts/backtest-track-record.ts [--remote] [--since-date <iso>] [--db loopover]
//
// --remote reads the deployed D1 (default is the local miniflare DB). --since-date does an INCREMENTAL read
// (rows whose created_at is >= the date); omit it for a full history. NEVER pass a write command.
import { spawnSync } from "node:child_process";
import {
  BACKTEST_COMPARISON_AUDIT_EVENT_TYPE,
  computeRegressedVerdictTrackRecord,
  type BacktestComparison,
} from "@loopover/engine";

type D1Row = Record<string, unknown>;

type Args = {
  remote: boolean;
  sinceDate: string | undefined;
  db: string;
};

function parseArgs(argv: string[]): Args {
  const args: Args = { remote: false, sinceDate: undefined, db: "loopover" };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--remote") args.remote = true;
    else if (flag === "--since-date") args.sinceDate = argv[++i];
    else if (flag === "--db") args.db = argv[++i]!;
  }
  return args;
}

// Run a read-only SQL statement via wrangler and return the result rows. Throws on any wrangler failure so a
// partial/garbled export can never be mistaken for a complete one. Mirrors export-d1-data.ts's d1Query.
function d1Query(db: string, remote: boolean, sql: string): D1Row[] {
  const result = spawnSync("npx", ["wrangler", "d1", "execute", db, remote ? "--remote" : "--local", "--json", "--command", sql], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`wrangler d1 execute failed (${result.status}): ${(result.stderr || result.stdout || "").slice(0, 500)}`);
  }
  const parsed = JSON.parse(result.stdout);
  // wrangler returns [{ results: [...], success, meta }] (one entry per statement).
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  return first?.results ?? [];
}

function sqlStringLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function parseMetadataJson(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    /* corrupt row -- skip (mirrors listAuditEventsByType fail-open) */
  }
  return null;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const sinceClause = args.sinceDate ? ` AND created_at >= ${sqlStringLiteral(args.sinceDate)}` : "";
  const sql =
    `SELECT metadata_json FROM audit_events` +
    ` WHERE event_type = ${sqlStringLiteral(BACKTEST_COMPARISON_AUDIT_EVENT_TYPE)}` +
    sinceClause +
    ` ORDER BY created_at ASC`;

  const rows = d1Query(args.db, args.remote, sql);
  const comparisons: BacktestComparison[] = [];
  for (const row of rows) {
    const metadata = parseMetadataJson(row.metadata_json);
    // #8138 persists the structured BacktestComparison itself in metadata_json.
    if (metadata && typeof metadata.ruleId === "string" && typeof metadata.verdict === "string") {
      comparisons.push(metadata as unknown as BacktestComparison);
    }
  }

  const record = computeRegressedVerdictTrackRecord(comparisons);
  const byRuleId = Object.fromEntries(
    [...record.byRuleId.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  console.log(
    JSON.stringify(
      {
        totalRuns: record.totalRuns,
        regressedCount: record.regressedCount,
        regressedRate: record.regressedRate,
        byRuleId,
      },
      null,
      2,
    ),
  );
}

main();
