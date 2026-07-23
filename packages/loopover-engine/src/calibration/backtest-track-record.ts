// REGRESSED-verdict track-record aggregator (#8140, epic #8082) -- rolls individual BacktestComparison
// results (#8086) into the summary #8105 needs to decide whether a REGRESSED advisory should ever gate a
// merge. Pure: no IO, no randomness, no wall-clock. The thin CLI that reads #8138's persisted audit_events
// rows lives in scripts/backtest-track-record.ts.

import type { BacktestComparison } from "./backtest-compare.js";

/**
 * Audit-event type under which #8138 persists each CI `BacktestComparison` via `recordAuditEvent`.
 * #8140's CLI queries this exact string -- keep them in lockstep; do not invent a second name.
 */
export const BACKTEST_COMPARISON_AUDIT_EVENT_TYPE = "calibration.backtest_comparison" as const;

/** Per-rule tally of Pareto-floor verdicts across the aggregated run history. */
export type RuleVerdictTrackRecord = {
  total: number;
  regressed: number;
  improved: number;
  unchanged: number;
};

/** Aggregate REGRESSED-verdict track record across a historical `BacktestComparison[]`. */
export type RegressedVerdictTrackRecord = {
  totalRuns: number;
  regressedCount: number;
  /** `regressedCount / totalRuns`, or null when `totalRuns === 0` (unknown stays unknown). */
  regressedRate: number | null;
  byRuleId: Map<string, RuleVerdictTrackRecord>;
};

/**
 * Aggregate historical {@link BacktestComparison} results into a REGRESSED-verdict track record: overall
 * run count, REGRESSED count/rate, and a per-`ruleId` breakdown of total/regressed/improved/unchanged.
 * An empty input yields `regressedRate: null` (never coerced to 0) and an empty `byRuleId` map.
 */
export function computeRegressedVerdictTrackRecord(
  comparisons: readonly BacktestComparison[],
): RegressedVerdictTrackRecord {
  const byRuleId = new Map<string, RuleVerdictTrackRecord>();
  let regressedCount = 0;
  for (const comparison of comparisons) {
    if (comparison.verdict === "regressed") regressedCount += 1;
    let row = byRuleId.get(comparison.ruleId);
    if (row === undefined) {
      row = { total: 0, regressed: 0, improved: 0, unchanged: 0 };
      byRuleId.set(comparison.ruleId, row);
    }
    row.total += 1;
    if (comparison.verdict === "regressed") row.regressed += 1;
    else if (comparison.verdict === "improved") row.improved += 1;
    else row.unchanged += 1;
  }
  const totalRuns = comparisons.length;
  return {
    totalRuns,
    regressedCount,
    regressedRate: totalRuns > 0 ? regressedCount / totalRuns : null,
    byRuleId,
  };
}
