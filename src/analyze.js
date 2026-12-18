// Parsing and analysis for PostgreSQL EXPLAIN (FORMAT JSON) output.
// No DOM code in here so it can be tested with plain Node.

const HEADER_LINE = /^\s*(QUERY PLAN|-+|\(\d+ rows?\))\s*$/;

// Accepts a JSON string (including psql's "+"-continued output) or an already-parsed object.
export function parsePlan(input) {
  let data = input;
  if (typeof input === "string") {
    const text = input.trim();
    if (!text) throw new Error("Paste the output of EXPLAIN (ANALYZE, FORMAT JSON) first.");
    try {
      data = JSON.parse(text);
    } catch {
      const cleaned = text
        .split(/\r?\n/)
        .filter((line) => !HEADER_LINE.test(line))
        .map((line) => line.replace(/\s*\+\s*$/, ""))
        .join("\n");
      try {
        data = JSON.parse(cleaned);
      } catch {
        throw new Error("That doesn't look like JSON. Run EXPLAIN with FORMAT JSON and paste the whole result.");
      }
    }
  }
  if (Array.isArray(data)) data = data[0];
  if (!data || typeof data !== "object" || !data.Plan) {
    throw new Error("Couldn't find a \"Plan\" key. Make sure you used FORMAT JSON.");
  }
  return {
    root: data.Plan,
    planningTime: data["Planning Time"] ?? null,
    executionTime: data["Execution Time"] ?? null,
    analyzed: "Actual Total Time" in data.Plan,
  };
}

function label(p) {
  const type = p["Node Type"];
  if (p["Relation Name"]) {
    const alias = p.Alias && p.Alias !== p["Relation Name"] ? ` ${p.Alias}` : "";
    const idx = p["Index Name"] ? ` using ${p["Index Name"]}` : "";
    return `${type} on ${p["Relation Name"]}${alias}${idx}`;
  }
  if (p["Join Type"] && /Join|Nested Loop/.test(type)) return `${type} (${p["Join Type"]})`;
  return type;
}

// Flattens the tree and works out how much time each node spent on its own.
export function buildNodes(parsed) {
  const nodes = [];
  const walk = (p, depth, parentId) => {
    const id = nodes.length;
    const loops = p["Actual Loops"] ?? 1;
    const node = {
      id,
      depth,
      parentId,
      raw: p,
      type: p["Node Type"],
      label: label(p),
      relation: p["Relation Name"] ?? null,
      loops,
      // Postgres reports per-loop time; multiply to get the real total
      totalTime: parsed.analyzed ? (p["Actual Total Time"] ?? 0) * loops : null,
      rowsActual: p["Actual Rows"] ?? null,
      rowsPlan: p["Plan Rows"] ?? null,
      cost: p["Total Cost"] ?? 0,
      children: [],
    };
    nodes.push(node);
    for (const child of p.Plans ?? []) node.children.push(walk(child, depth + 1, id));
    return id;
  };
  walk(parsed.root, 0, null);

  const metric = parsed.analyzed ? "totalTime" : "cost";
  const total = parsed.analyzed ? parsed.executionTime ?? nodes[0].totalTime : nodes[0].cost;
  for (const n of nodes) {
    const childSum = n.children.reduce((s, c) => s + nodes[c][metric], 0);
    n.self = Math.max(0, n[metric] - childSum);
    n.pct = total > 0 ? (100 * n.self) / total : 0;
  }
  return nodes;
}

const fmt = (n) => Math.round(n).toLocaleString("en-US");

export function findIssues(parsed, nodes) {
  const issues = [];
  const add = (severity, node, title, detail) => issues.push({ severity, nodeId: node?.id ?? null, title, detail });

  if (!parsed.analyzed) {
    add("info", null, "These are estimates only",
      "Run EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) to see real timings and row counts. Percentages below are based on cost.");
  }

  // A bad estimate low in the tree shows up again in every node above it.
  // Only flag the lowest node where it starts.
  // Under a Limit the executor stops early, so fewer rows than planned is expected.
  const underLimit = (n) => {
    for (let p = n.parentId; p !== null; p = nodes[p].parentId) if (nodes[p].type === "Limit") return true;
    return false;
  };
  const factorOf = (n) => {
    if (!parsed.analyzed || !(n.rowsPlan > 0) || n.rowsActual === null) return 1;
    if (underLimit(n) && n.rowsActual < n.rowsPlan) return 1;
    const big = Math.max(n.rowsActual, n.rowsPlan);
    if (big < 100) return 1;
    return n.rowsActual === 0 ? big : Math.max(n.rowsActual / n.rowsPlan, n.rowsPlan / n.rowsActual);
  };
  const factors = nodes.map(factorOf);

  for (const n of nodes) {
    const p = n.raw;

    const factor = factors[n.id];
    if (factor >= 10 && !n.children.some((c) => factors[c] >= 10)) {
      add(factor >= 100 ? "high" : "medium", n, `Row estimate is ${fmt(factor)}x off on ${n.label}`,
        `The planner expected ${fmt(n.rowsPlan)} rows and got ${fmt(n.rowsActual)}. Bad estimates lead to bad join choices. ` +
        (n.relation ? `Try ANALYZE ${n.relation}, or extended statistics if the filter uses correlated columns.` : "Check statistics on the tables below this node."));
    }

    // a query that finishes in a few milliseconds has no slow step worth reporting
    const fastQuery = parsed.analyzed && (parsed.executionTime ?? nodes[0].totalTime) < 5;
    if (n.pct >= 30 && nodes.length > 1 && !fastQuery) {
      add(n.pct >= 60 ? "high" : "medium", n, `${n.label} is ${Math.round(n.pct)}% of the ${parsed.analyzed ? "time" : "cost"}`,
        "This is where to look first.");
    }

    const removed = p["Rows Removed by Filter"] ?? 0;
    if (n.type === "Seq Scan" && removed >= 1000) {
      const kept = (n.rowsActual ?? 0) * n.loops;
      const total = removed * n.loops + kept;
      if (kept / total < 0.1) {
        add("medium", n, `Seq Scan on ${n.relation} throws away ${Math.round((100 * (total - kept)) / total)}% of rows`,
          `Read ${fmt(total)} rows to keep ${fmt(kept)}` + (p.Filter ? ` (filter: ${p.Filter}).` : ".") + " An index on the filtered columns may help.");
      }
    }

    if (p["Sort Space Type"] === "Disk") {
      add("medium", n, "Sort spilled to disk",
        `Used ${fmt(p["Sort Space Used"] ?? 0)} kB on disk (${p["Sort Method"] ?? "external sort"}). Raise work_mem for this query, or add an index that matches the ORDER BY.`);
    }

    if (n.type === "Hash" && (p["Hash Batches"] ?? 1) > 1) {
      add("medium", n, `Hash table split into ${p["Hash Batches"]} batches`,
        "The hash didn't fit in work_mem, so it was written to disk in batches. Raising work_mem usually fixes this.");
    }

    if (n.type === "Nested Loop" && n.children.length === 2) {
      const inner = nodes[n.children[1]];
      if (inner.loops >= 1000) {
        add(inner.loops >= 10000 ? "high" : "medium", n, `Inner side of a Nested Loop ran ${fmt(inner.loops)} times`,
          `${inner.label} executes once per outer row. If the outer row estimate was low, a hash join may be much faster.`);
      }
    }
  }

  const order = { high: 0, medium: 1, info: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}

export function analyzePlan(input) {
  const parsed = parsePlan(input);
  const nodes = buildNodes(parsed);
  return { ...parsed, nodes, issues: findIssues(parsed, nodes) };
}
