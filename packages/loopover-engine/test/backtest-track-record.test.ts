import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BACKTEST_COMPARISON_AUDIT_EVENT_TYPE,
  computeRegressedVerdictTrackRecord,
  type BacktestComparison,
  type BacktestScoreReport,
} from "../dist/index.js";

function report(overrides: Partial<BacktestScoreReport> = {}): BacktestScoreReport {
  return {
    ruleId: "missing_linked_issue",
    caseCount: 4,
    truePositive: 1,
    falsePositive: 1,
    trueNegative: 1,
    falseNegative: 1,
    precision: 0.5,
    recall: 0.5,
    ...overrides,
  };
}

function comparison(overrides: Partial<BacktestComparison> = {}): BacktestComparison {
  const ruleId = overrides.ruleId ?? "missing_linked_issue";
  return {
    ruleId,
    baseline: report({ ruleId }),
    candidate: report({ ruleId, precision: 0.75 }),
    regressedAxes: [],
    improvedAxes: ["precision"],
    verdict: "improved",
    ...overrides,
  };
}

test("barrel: the public entrypoint re-exports the track-record aggregator and audit event type (#8140)", () => {
  assert.equal(typeof computeRegressedVerdictTrackRecord, "function");
  assert.equal(BACKTEST_COMPARISON_AUDIT_EVENT_TYPE, "calibration.backtest_comparison");
});

test("computeRegressedVerdictTrackRecord: zero runs yields null rate and an empty byRuleId map", () => {
  const record = computeRegressedVerdictTrackRecord([]);
  assert.equal(record.totalRuns, 0);
  assert.equal(record.regressedCount, 0);
  assert.equal(record.regressedRate, null);
  assert.equal(record.byRuleId.size, 0);
});

test("computeRegressedVerdictTrackRecord: all-clean runs (improved + unchanged) keep regressedCount at 0", () => {
  const record = computeRegressedVerdictTrackRecord([
    comparison({ verdict: "improved", improvedAxes: ["precision"], regressedAxes: [] }),
    comparison({
      verdict: "unchanged",
      improvedAxes: [],
      regressedAxes: [],
      candidate: report(),
    }),
  ]);
  assert.equal(record.totalRuns, 2);
  assert.equal(record.regressedCount, 0);
  assert.equal(record.regressedRate, 0);
  assert.deepEqual(record.byRuleId.get("missing_linked_issue"), {
    total: 2,
    regressed: 0,
    improved: 1,
    unchanged: 1,
  });
});

test("computeRegressedVerdictTrackRecord: some-regressed runs compute rate and per-rule tallies", () => {
  const record = computeRegressedVerdictTrackRecord([
    comparison({
      verdict: "regressed",
      improvedAxes: ["precision"],
      regressedAxes: ["recall"],
      candidate: report({ precision: 0.9, recall: 0.3 }),
    }),
    comparison({ verdict: "improved", improvedAxes: ["precision"], regressedAxes: [] }),
    comparison({
      verdict: "unchanged",
      improvedAxes: [],
      regressedAxes: [],
      candidate: report(),
    }),
  ]);
  assert.equal(record.totalRuns, 3);
  assert.equal(record.regressedCount, 1);
  assert.equal(record.regressedRate, 1 / 3);
  assert.deepEqual(record.byRuleId.get("missing_linked_issue"), {
    total: 3,
    regressed: 1,
    improved: 1,
    unchanged: 1,
  });
});

test("computeRegressedVerdictTrackRecord: per-ruleId breakdown with more than one ruleId present", () => {
  const record = computeRegressedVerdictTrackRecord([
    comparison({
      ruleId: "missing_linked_issue",
      verdict: "regressed",
      improvedAxes: [],
      regressedAxes: ["precision"],
      baseline: report({ ruleId: "missing_linked_issue" }),
      candidate: report({ ruleId: "missing_linked_issue", precision: 0.2 }),
    }),
    comparison({
      ruleId: "missing_linked_issue",
      verdict: "improved",
      improvedAxes: ["recall"],
      regressedAxes: [],
      baseline: report({ ruleId: "missing_linked_issue" }),
      candidate: report({ ruleId: "missing_linked_issue", recall: 0.8 }),
    }),
    comparison({
      ruleId: "ai_review_close_confidence",
      verdict: "unchanged",
      improvedAxes: [],
      regressedAxes: [],
      baseline: report({ ruleId: "ai_review_close_confidence" }),
      candidate: report({ ruleId: "ai_review_close_confidence" }),
    }),
    comparison({
      ruleId: "ai_review_close_confidence",
      verdict: "regressed",
      improvedAxes: [],
      regressedAxes: ["recall"],
      baseline: report({ ruleId: "ai_review_close_confidence" }),
      candidate: report({ ruleId: "ai_review_close_confidence", recall: 0.1 }),
    }),
  ]);
  assert.equal(record.totalRuns, 4);
  assert.equal(record.regressedCount, 2);
  assert.equal(record.regressedRate, 0.5);
  assert.equal(record.byRuleId.size, 2);
  assert.deepEqual(record.byRuleId.get("missing_linked_issue"), {
    total: 2,
    regressed: 1,
    improved: 1,
    unchanged: 0,
  });
  assert.deepEqual(record.byRuleId.get("ai_review_close_confidence"), {
    total: 2,
    regressed: 1,
    improved: 0,
    unchanged: 1,
  });
});
