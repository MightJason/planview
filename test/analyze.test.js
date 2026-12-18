import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzePlan, parsePlan } from "../src/analyze.js";
import { EXAMPLES } from "../src/examples.js";

const titles = (r) => r.issues.map((i) => i.title);
const find = (r, re) => r.issues.find((i) => re.test(i.title));

test("parses plain JSON and psql output with + continuations", () => {
  const json = JSON.stringify(EXAMPLES["Healthy query"]);
  assert.equal(parsePlan(json).root["Node Type"], "Limit");

  const psql = [
    "                QUERY PLAN",
    "------------------------------------------",
    " [                                       +",
    "   {                                     +",
    '     "Plan": {                           +',
    '       "Node Type": "Seq Scan",          +',
    '       "Relation Name": "t",             +',
    '       "Total Cost": 10.5,               +',
    '       "Plan Rows": 100                  +',
    "     }                                   +",
    "   }                                     +",
    " ]",
    "(1 row)",
  ].join("\n");
  const p = parsePlan(psql);
  assert.equal(p.root["Relation Name"], "t");
  assert.equal(p.analyzed, false);
});

test("gives clear errors for bad input", () => {
  assert.throws(() => parsePlan(""), /Paste the output/);
  assert.throws(() => parsePlan("Seq Scan on t  (cost=0.00..1.00)"), /doesn't look like JSON/);
  assert.throws(() => parsePlan('{"foo": 1}'), /Plan/);
});

test("self time multiplies by loops and subtracts children", () => {
  const r = analyzePlan(EXAMPLES["Nested loop gone wrong"]);
  const [loop, users, events] = r.nodes;
  assert.equal(events.loops, 12000);
  assert.ok(Math.abs(events.totalTime - 900) < 1e-6, "0.075 ms x 12000 loops = 900 ms");
  assert.ok(Math.abs(loop.self - (940.2 - 18.4 - 900)) < 1e-6);
  assert.ok(Math.abs(users.self - 18.4) < 1e-6);
  const pctSum = r.nodes.reduce((s, n) => s + n.pct, 0);
  assert.ok(pctSum <= 100.01);
});

test("slow report: finds the seq scan, the spill and the source of the bad estimate", () => {
  const r = analyzePlan(EXAMPLES["Slow report"]);
  const scan = find(r, /Seq Scan on orders .* \d+% of the time/);
  assert.ok(scan, titles(r).join("\n"));
  assert.equal(scan.severity, "high");
  assert.ok(find(r, /throws away 98% of rows/));
  assert.ok(find(r, /Sort spilled to disk/));

  // the estimate is off on Sort, Hash Join and the orders scan; only the scan should be flagged
  const estimates = r.issues.filter((i) => /Row estimate/.test(i.title));
  assert.equal(estimates.length, 1);
  assert.match(estimates[0].title, /orders/);
  assert.match(estimates[0].detail, /ANALYZE orders/);
});

test("nested loop example: flags the loop count and the misestimated outer side", () => {
  const r = analyzePlan(EXAMPLES["Nested loop gone wrong"]);
  const loop = find(r, /Inner side of a Nested Loop ran 12,000 times/);
  assert.ok(loop);
  assert.equal(loop.severity, "high");
  const est = find(r, /Row estimate is 1,200x off on Index Scan on users/);
  assert.ok(est, titles(r).join("\n"));
  assert.equal(r.issues.filter((i) => /Row estimate/.test(i.title)).length, 1);
});

test("a healthy plan produces no findings", () => {
  // 480 rows planned vs 20 read is fine under a LIMIT, and 0.25 ms is not slow
  assert.deepEqual(analyzePlan(EXAMPLES["Healthy query"]).issues, []);
});

test("fewer rows than planned is still flagged when there is no LIMIT", () => {
  const plan = structuredClone(EXAMPLES["Healthy query"]);
  plan[0].Plan = plan[0].Plan.Plans[0];
  assert.ok(find(analyzePlan(plan), /Row estimate is 24x off/));
});

test("plans without ANALYZE fall back to cost and say so", () => {
  const plan = {
    Plan: {
      "Node Type": "Hash Join", "Total Cost": 1000, "Plan Rows": 10,
      Plans: [
        { "Node Type": "Seq Scan", "Relation Name": "a", "Total Cost": 700, "Plan Rows": 1000 },
        { "Node Type": "Hash", "Total Cost": 200, "Plan Rows": 50,
          Plans: [{ "Node Type": "Seq Scan", "Relation Name": "b", "Total Cost": 200, "Plan Rows": 50 }] },
      ],
    },
  };
  const r = analyzePlan([plan]);
  assert.equal(r.analyzed, false);
  assert.ok(r.issues.some((i) => i.severity === "info" && /estimates only/.test(i.title)));
  assert.equal(r.nodes[0].self, 100);
  assert.equal(Math.round(r.nodes[1].pct), 70);
  assert.ok(find(r, /Seq Scan on a is 70% of the cost/));
});

test("hash batches over 1 are flagged", () => {
  const plan = structuredClone(EXAMPLES["Slow report"]);
  plan[0].Plan.Plans[0].Plans[1]["Hash Batches"] = 8;
  assert.ok(find(analyzePlan(plan), /split into 8 batches/));
});
