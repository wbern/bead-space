import * as d3 from "d3";
import { links as sampleLinks, nodes as sampleNodes } from "./sample-data.js";
import "./styles.css";

const assetRoot = `${import.meta.env.BASE_URL}assets/kenney-simple-space`;
const planetSprites = [
  "meteor_detailedLarge.png",
  "meteor_large.png",
  "meteor_squareDetailedLarge.png",
  "meteor_squareLarge.png",
];
const shipSprites = ["ship_A.png", "ship_C.png", "ship_F.png", "ship_J.png"];
const stationSprites = ["station_A.png", "station_C.png"];
const ownerPalette = ["#4ec9ff", "#ff8bc8", "#78e6a2", "#ffc86b", "#b69cff"];
const motionAllowed = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const nodes = sampleNodes.map((node) => ({ ...node }));
const links = sampleLinks.map((link) => ({ ...link }));
const degree = new Map(nodes.map((node) => [node.id, 0]));

for (const link of links) {
  degree.set(link.source, (degree.get(link.source) ?? 0) + 1);
  degree.set(link.target, (degree.get(link.target) ?? 0) + 1);
}
for (const node of nodes) node.degree = degree.get(node.id) ?? 0;

const svg = d3.select("#map");
const stage = svg.append("g");
const tooltip = document.querySelector("#tip");
const summary = document.querySelector("#summary");
const resetButton = document.querySelector("#reset");

if (!(tooltip instanceof HTMLElement)) throw new Error("Tooltip element is missing");
if (!(summary instanceof HTMLElement)) throw new Error("Summary element is missing");
if (!(resetButton instanceof HTMLButtonElement)) throw new Error("Reset button is missing");

let selectedId = null;

function hash(text) {
  let value = 2166136261;
  for (const char of text) {
    value ^= char.charCodeAt(0);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

function radius(node) {
  return 8 + Math.min(13, Math.sqrt(node.degree) * 3.4);
}

function ownerColor(node) {
  return node.assignee
    ? ownerPalette[hash(node.assignee) % ownerPalette.length]
    : "#edf5ff";
}

function planetSprite(node) {
  return `${assetRoot}/${planetSprites[hash(node.id) % planetSprites.length]}`;
}

function shipSprite(node) {
  return `${assetRoot}/${shipSprites[hash(node.assignee ?? node.id) % shipSprites.length]}`;
}

function orbitSeconds(node) {
  const timestamps = nodes.map((item) => Date.parse(item.createdAt));
  const newest = Math.max(...timestamps);
  const ageDays = Math.max(0, (newest - Date.parse(node.createdAt)) / 86_400_000);
  return Math.min(9, 4 + Math.log1p(ageDays) * 0.8);
}

function arcPath(orbitRadius, startDegrees, endDegrees) {
  const start = (startDegrees * Math.PI) / 180;
  const end = (endDegrees * Math.PI) / 180;
  const startX = Math.cos(start) * orbitRadius;
  const startY = Math.sin(start) * orbitRadius;
  const endX = Math.cos(end) * orbitRadius;
  const endY = Math.sin(end) * orbitRadius;
  return `M ${startX} ${startY} A ${orbitRadius} ${orbitRadius} 0 0 1 ${endX} ${endY}`;
}

function appendFadingTail(group, color, orbitRadius = null) {
  const paths = orbitRadius
    ? [
        [arcPath(orbitRadius, -172, -55), 0.12],
        [arcPath(orbitRadius, -108, -28), 0.4],
        [arcPath(orbitRadius, -52, -9), 0.9],
      ]
    : [
        ["M -34 0 Q -22 -5 -12 -2", 0.12],
        ["M -23 0 Q -15 -4 -8 -2", 0.4],
        ["M -12 0 Q -6 -2 -3 -1", 0.9],
      ];

  for (const [path, opacity] of paths) {
    group
      .append("path")
      .attr("class", "ship-tail")
      .attr("d", path)
      .attr("stroke", color)
      .attr("stroke-opacity", opacity);
  }
}

function relationIds() {
  const related = new Set();
  if (!selectedId) return related;
  related.add(selectedId);
  for (const link of links) {
    const source = typeof link.source === "object" ? link.source.id : link.source;
    const target = typeof link.target === "object" ? link.target.id : link.target;
    if (source === selectedId || target === selectedId) {
      related.add(source);
      related.add(target);
    }
  }
  return related;
}

function positionTooltip(event) {
  const left = Math.min(window.innerWidth - tooltip.offsetWidth - 14, event.clientX + 16);
  const top = Math.min(window.innerHeight - tooltip.offsetHeight - 14, event.clientY + 16);
  tooltip.style.left = `${Math.max(14, left)}px`;
  tooltip.style.top = `${Math.max(14, top)}px`;
}

function showTooltip(event, node) {
  const title = document.createElement("strong");
  title.textContent = node.id;
  const body = document.createTextNode(node.title);
  const details = document.createElement("small");
  const assignment = node.assignee ? ` · crew ${node.assignee}` : "";
  details.textContent = `${node.status.replace("_", " ")}${assignment} · ${node.degree} connection${node.degree === 1 ? "" : "s"}`;
  tooltip.replaceChildren(title, body, details);
  tooltip.hidden = false;
  positionTooltip(event);
}

const zoom = d3
  .zoom()
  .scaleExtent([0.3, 5])
  .on("zoom", (event) => stage.attr("transform", event.transform));
svg.call(zoom);

const linkSelection = stage
  .append("g")
  .selectAll("line")
  .data(links)
  .join("line")
  .attr("class", (link) => `link ${link.kind === "parent-child" ? "" : link.kind}`);

const nodeSelection = stage
  .append("g")
  .selectAll("g.node")
  .data(nodes)
  .join("g")
  .attr("class", "node")
  .attr("tabindex", 0)
  .attr("role", "button")
  .attr("aria-label", (node) => `${node.id}: ${node.title}`)
  .on("mouseenter", showTooltip)
  .on("mousemove", positionTooltip)
  .on("mouseleave", () => {
    if (!selectedId) tooltip.hidden = true;
  })
  .on("click", (event, node) => {
    event.stopPropagation();
    selectedId = node.id;
    showTooltip(event, node);
    updateFocus();
  })
  .on("keydown", (event, node) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    selectedId = node.id;
    const rect = event.currentTarget.getBoundingClientRect();
    showTooltip({ clientX: rect.left + rect.width / 2, clientY: rect.top }, node);
    updateFocus();
  });

nodeSelection.append("circle").attr("class", "planet-core").attr("r", (node) => radius(node));
nodeSelection
  .append("image")
  .attr("class", "planet-sprite")
  .attr("href", planetSprite)
  .attr("x", (node) => -radius(node) * 1.45)
  .attr("y", (node) => -radius(node) * 1.45)
  .attr("width", (node) => radius(node) * 2.9)
  .attr("height", (node) => radius(node) * 2.9);
nodeSelection
  .append("circle")
  .attr("class", "selection-ring")
  .attr("r", (node) => radius(node) * 1.48);

const activeNodes = nodes.filter((node) => node.status === "in_progress");
const ownerGroups = [...d3.group(activeNodes.filter((node) => node.assignee), (node) => node.assignee)]
  .map(([owner, targets]) => ({
    owner,
    targets,
    color: ownerColor(targets[0]),
    phase: hash(owner) % 5000,
  }));
const soloWorkers = ownerGroups.filter((worker) => worker.targets.length === 1);
const patrolWorkers = ownerGroups.filter((worker) => worker.targets.length > 1);
const unassignedWorkers = activeNodes.filter((node) => !node.assignee);

const routeSelection = stage
  .append("g")
  .selectAll("path.patrol-route")
  .data(patrolWorkers)
  .join("path")
  .attr("class", "patrol-route")
  .attr("stroke", (worker) => worker.color);

const orbitSelection = stage
  .append("g")
  .selectAll("g.orbit")
  .data(soloWorkers)
  .join("g")
  .attr("class", "orbit");

orbitSelection.each(function drawOrbit(worker) {
  const node = worker.targets[0];
  const spinner = d3.select(this).append("g");
  if (motionAllowed) {
    spinner
      .append("animateTransform")
      .attr("attributeName", "transform")
      .attr("type", "rotate")
      .attr("from", "0")
      .attr("to", "360")
      .attr("dur", `${orbitSeconds(node)}s`)
      .attr("repeatCount", "indefinite");
  }
  const orbitRadius = radius(node) + 11;
  appendFadingTail(spinner, ownerColor(node), orbitRadius);
  spinner
    .append("image")
    .attr("class", "ship")
    .attr("href", shipSprite(node))
    .attr("x", orbitRadius - 9)
    .attr("y", -9)
    .attr("width", 18)
    .attr("height", 18)
    .attr("transform", `rotate(180 ${orbitRadius} 0)`);
});

const stationSelection = stage
  .append("g")
  .selectAll("g.station-orbit")
  .data(unassignedWorkers)
  .join("g")
  .attr("class", "station-orbit");

stationSelection.each(function drawStation(node) {
  const spinner = d3.select(this).append("g");
  if (motionAllowed) {
    spinner
      .append("animateTransform")
      .attr("attributeName", "transform")
      .attr("type", "rotate")
      .attr("from", "0")
      .attr("to", "360")
      .attr("dur", `${orbitSeconds(node) * 2.2}s`)
      .attr("repeatCount", "indefinite");
  }
  const orbitRadius = radius(node) + 13;
  spinner
    .append("image")
    .attr("class", "station")
    .attr("href", `${assetRoot}/${stationSprites[hash(node.id) % stationSprites.length]}`)
    .attr("x", orbitRadius - 9)
    .attr("y", -9)
    .attr("width", 18)
    .attr("height", 18);
});

const patrolSelection = stage
  .append("g")
  .selectAll("g.patrol-worker")
  .data(patrolWorkers)
  .join("g")
  .attr("class", "patrol-worker");

patrolSelection.each(function drawPatrolShip(worker) {
  const body = d3.select(this).append("g").attr("class", "worker-body");
  appendFadingTail(body, worker.color);
  body
    .append("image")
    .attr("class", "ship")
    .attr("href", shipSprite(worker.targets[0]))
    .attr("x", -9)
    .attr("y", -9)
    .attr("width", 18)
    .attr("height", 18);
});

function updateFocus() {
  const related = relationIds();
  nodeSelection
    .classed("dim", (node) => selectedId !== null && !related.has(node.id))
    .classed("selected", (node) => node.id === selectedId);
  linkSelection.classed("dim", (link) => {
    const source = typeof link.source === "object" ? link.source.id : link.source;
    const target = typeof link.target === "object" ? link.target.id : link.target;
    return selectedId !== null && source !== selectedId && target !== selectedId;
  });
}

function reset() {
  selectedId = null;
  tooltip.hidden = true;
  updateFocus();
  svg.transition().duration(motionAllowed ? 450 : 0).call(zoom.transform, d3.zoomIdentity);
}

svg.on("click", reset);
resetButton.addEventListener("click", reset);

const width = window.innerWidth;
const height = window.innerHeight - 66;
const timestamps = nodes.map((node) => Date.parse(node.createdAt));
const oldest = Math.min(...timestamps);
const newest = Math.max(...timestamps);
const radialSpan = Math.min(width, height) * 0.44;

for (const node of nodes) {
  const ageRatio = newest === oldest ? 0.5 : (Date.parse(node.createdAt) - oldest) / (newest - oldest);
  node.ageRadius = 70 + ageRatio * radialSpan;
  const angle = ((hash(node.id) % 360) * Math.PI) / 180;
  node.x = width / 2 + Math.cos(angle) * node.ageRadius;
  node.y = height / 2 + Math.sin(angle) * node.ageRadius;
}

const simulation = d3
  .forceSimulation(nodes)
  .velocityDecay(0.42)
  .force(
    "link",
    d3
      .forceLink(links)
      .id((node) => node.id)
      .distance((link) => (link.kind === "parent-child" ? 72 : 112))
      .strength((link) => (link.kind === "parent-child" ? 0.76 : 0.34)),
  )
  .force("charge", d3.forceManyBody().strength(-128))
  .force("collide", d3.forceCollide().radius((node) => radius(node) + 5).iterations(2))
  .force("age", d3.forceRadial((node) => node.ageRadius, width / 2, height / 2).strength(0.25))
  .on("tick", () => {
    linkSelection
      .attr("x1", (link) => link.source.x)
      .attr("y1", (link) => link.source.y)
      .attr("x2", (link) => link.target.x)
      .attr("y2", (link) => link.target.y);
    nodeSelection.attr("transform", (node) => `translate(${node.x} ${node.y})`);
    orbitSelection.attr(
      "transform",
      (worker) => `translate(${worker.targets[0].x} ${worker.targets[0].y})`,
    );
    stationSelection.attr("transform", (node) => `translate(${node.x} ${node.y})`);
    routeSelection.attr("d", (worker) =>
      d3
        .line()
        .curve(d3.curveCatmullRomClosed.alpha(0.5))(worker.targets.map((node) => [node.x, node.y])),
    );
  });

if (motionAllowed) {
  const patrol = (now) => {
    patrolSelection.each(function movePatrol(worker) {
      const segmentDuration = 3400;
      const cycle = ((now + worker.phase) % (segmentDuration * worker.targets.length)) / segmentDuration;
      const index = Math.floor(cycle) % worker.targets.length;
      const progress = cycle - Math.floor(cycle);
      const from = worker.targets[index];
      const to = worker.targets[(index + 1) % worker.targets.length];
      const deltaX = to.x - from.x;
      const deltaY = to.y - from.y;
      const distance = Math.hypot(deltaX, deltaY) || 1;
      const normalX = -deltaY / distance;
      const normalY = deltaX / distance;
      const curve = Math.min(60, distance * 0.2) * (index % 2 ? -1 : 1);
      const bend = Math.sin(progress * Math.PI) * curve;
      const x = from.x + deltaX * progress + normalX * bend;
      const y = from.y + deltaY * progress + normalY * bend;
      const velocityX = deltaX + normalX * Math.cos(progress * Math.PI) * Math.PI * curve;
      const velocityY = deltaY + normalY * Math.cos(progress * Math.PI) * Math.PI * curve;
      const direction = (Math.atan2(velocityY, velocityX) * 180) / Math.PI + 90;
      d3.select(this)
        .attr("transform", `translate(${x} ${y})`)
        .select(".worker-body")
        .attr("transform", `rotate(${direction})`);
    });
    window.requestAnimationFrame(patrol);
  };
  window.requestAnimationFrame(patrol);
}

nodeSelection.call(
  d3
    .drag()
    .on("start", (event, node) => {
      if (!event.active) simulation.alphaTarget(0.25).restart();
      node.fx = node.x;
      node.fy = node.y;
    })
    .on("drag", (event, node) => {
      node.fx = event.x;
      node.fy = event.y;
    })
    .on("end", (event, node) => {
      if (!event.active) simulation.alphaTarget(0);
      node.fx = null;
      node.fy = null;
    }),
);

summary.textContent = `${nodes.length} fictional tasks · ${activeNodes.length} active · ${patrolWorkers.length} patrol ship${patrolWorkers.length === 1 ? "" : "s"} · ${links.length} links`;
