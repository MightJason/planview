import { analyzePlan } from "./analyze.js";
import { EXAMPLES } from "./examples.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const num = (n, d = 0) => (n === null || n === undefined ? "-" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d }));
const ms = (n) => (n === null || n === undefined ? "-" : n < 1 ? `${num(n, 2)} ms` : n < 1000 ? `${num(n, 1)} ms` : `${num(n / 1000, 2)} s`);

for (const name of Object.keys(EXAMPLES)) {
  const b = document.createElement("button");
  b.textContent = name;
  b.addEventListener("click", () => {
    $("plan").value = JSON.stringify(EXAMPLES[name], null, 2);
    run();
  });
  $("example-buttons").append(b);
}

$("go").addEventListener("click", run);
$("clear").addEventListener("click", () => {
  $("plan").value = "";
  $("out").hidden = true;
  $("error").textContent = "";
});
$("plan").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) run();
});

function run() {
  $("error").textContent = "";
  let result;
  try {
    result = analyzePlan($("plan").value);
  } catch (err) {
    $("out").hidden = true;
    $("error").textContent = err.message;
    return;
  }
  render(result);
}

function render(r) {
  const flagged = new Map();
  for (const i of r.issues) {
    if (i.nodeId === null) continue;
    if (flagged.get(i.nodeId) !== "high") flagged.set(i.nodeId, i.severity);
  }

  const counts = { high: 0, medium: 0 };
  r.issues.forEach((i) => { if (i.severity in counts) counts[i.severity]++; });
  $("summary").innerHTML = [
    [r.analyzed ? ms(r.executionTime) : "estimate", r.analyzed ? "execution time" : "no ANALYZE"],
    [ms(r.planningTime), "planning time"],
    [r.nodes.length, r.nodes.length === 1 ? "step" : "steps"],
    [`${counts.high} / ${counts.medium}`, "high / medium findings"],
  ].map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("");

  const max = Math.max(...r.nodes.map((n) => n.pct), 1);
  const renderNode = (n) => {
    const heat = n.pct >= 30 ? "hot" : n.pct >= 10 ? "warm" : "";
    const flag = flagged.get(n.id);
    const rows = r.analyzed
      ? `${num(n.rowsActual)} rows<br><small>est. ${num(n.rowsPlan)}${n.loops > 1 ? `, ${num(n.loops)} loops` : ""}</small>`
      : `est. ${num(n.rowsPlan)} rows`;
    const details = Object.entries(n.raw)
      .filter(([k]) => k !== "Plans")
      .map(([k, v]) => `<div><span>${esc(k)}</span><span>${esc(Array.isArray(v) ? v.join(", ") : v)}</span></div>`)
      .join("");
    return `<div class="node" data-id="${n.id}">
      <div class="row">
        <div class="name">${flag ? `<span class="flag ${flag}"></span>` : ""}${esc(n.label)}</div>
        <div><div class="bar ${heat}"><i style="width:${(100 * n.pct) / max}%"></i></div><div class="pct">${num(n.pct, 1)}%${r.analyzed ? ` | ${ms(n.self)}` : ""}</div></div>
        <div class="rows">${rows}</div>
      </div>
      <div class="details">${details}</div>
      ${n.children.length ? `<div class="children">${n.children.map((c) => renderNode(r.nodes[c])).join("")}</div>` : ""}
    </div>`;
  };
  $("tree").innerHTML = renderNode(r.nodes[0]);

  $("issues").innerHTML = r.issues.length
    ? r.issues.map((i) => `<li class="${i.severity}${i.nodeId !== null ? " clickable" : ""}" data-node="${i.nodeId ?? ""}">
        <b>${esc(i.title)}</b><p>${esc(i.detail)}</p></li>`).join("")
    : `<li class="none"><b>Nothing stands out</b><p>No slow steps, bad estimates or spills found. This plan looks fine.</p></li>`;

  $("out").hidden = false;
}

$("tree").addEventListener("click", (e) => {
  const row = e.target.closest(".row");
  if (row) row.parentElement.classList.toggle("open");
});

$("issues").addEventListener("click", (e) => {
  const li = e.target.closest("li.clickable");
  if (!li) return;
  const node = $("tree").querySelector(`.node[data-id="${li.dataset.node}"]`);
  document.querySelectorAll(".node.focus").forEach((n) => n.classList.remove("focus"));
  node.classList.add("focus", "open");
  node.scrollIntoView({ behavior: "smooth", block: "center" });
});
