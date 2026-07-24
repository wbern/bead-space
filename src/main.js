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
const clusterAnchors = {
  flight: [0.35, 0.38],
  systems: [0.72, 0.28],
  missions: [0.72, 0.72],
  audio: [0.24, 0.76],
};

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
const addPlanetButton = document.querySelector("#add-planet");
const addCrewmateButton = document.querySelector("#add-crewmate");
const width = window.innerWidth;
const height = window.innerHeight - (width <= 560 ? 60 : 66);

if (!(tooltip instanceof HTMLElement)) throw new Error("Tooltip element is missing");
if (!(summary instanceof HTMLElement)) throw new Error("Summary element is missing");
if (!(resetButton instanceof HTMLButtonElement)) throw new Error("Reset button is missing");
if (!(addPlanetButton instanceof HTMLButtonElement)) throw new Error("Add planet button is missing");
if (!(addCrewmateButton instanceof HTMLButtonElement))
  throw new Error("Add crewmate button is missing");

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

function clusterCenter(node, width, height) {
  const [x, y] = clusterAnchors[node.cluster] ?? [0.5, 0.5];
  return [width * x, height * y];
}

function clusterRadialForce(width, height, strength = 0.22) {
  let forceNodes = [];

  function force(alpha) {
    for (const node of forceNodes) {
      const [centerX, centerY] = clusterCenter(node, width, height);
      const deltaX = node.x - centerX || 0.01;
      const deltaY = node.y - centerY || 0.01;
      const distance = Math.hypot(deltaX, deltaY);
      const pull = ((node.ageRadius - distance) * strength * alpha) / distance;
      node.vx += deltaX * pull;
      node.vy += deltaY * pull;
    }
  }

  force.initialize = (initializedNodes) => {
    forceNodes = initializedNodes;
  };
  return force;
}

const patrolCurve = d3.line().curve(d3.curveCatmullRomClosed.alpha(0.65));
const trailCurve = d3.line().curve(d3.curveCatmullRom.alpha(0.6));

function patrolWaypoints(worker) {
  return worker.targets.map((node) => {
    const angle = ((hash(`${worker.owner}:${node.id}`) % 360) * Math.PI) / 180;
    const clearance = radius(node) + 19;
    return [node.x + Math.cos(angle) * clearance, node.y + Math.sin(angle) * clearance];
  });
}

function trailSegments(points) {
  if (points.length < 2) return [[], [], []];
  const firstCut = Math.max(1, Math.floor(points.length * 0.45));
  const secondCut = Math.max(firstCut + 1, Math.floor(points.length * 0.74));
  return [
    points.slice(0, firstCut + 1),
    points.slice(firstCut, secondCut + 1),
    points.slice(secondCut),
  ];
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
const homeScale = width <= 560 ? 0.76 : 1;
const homeTransform = d3.zoomIdentity
  .translate((width * (1 - homeScale)) / 2, (height * (1 - homeScale)) / 2)
  .scale(homeScale);
svg.call(zoom.transform, homeTransform);

const linkSelection = stage
  .append("g")
  .selectAll("line")
  .data(links)
  .join("line")
  .attr("class", (link) => `link ${link.kind === "parent-child" ? "" : link.kind}`);

const nodeLayerSelection = stage.append("g");
let nodeSelection = nodeLayerSelection.selectAll("g.node");

function syncNodes() {
  nodeSelection = nodeLayerSelection
    .selectAll("g.node")
    .data(nodes, (node) => node.id)
    .join((enter) => {
      const group = enter
        .append("g")
        .attr("class", "node")
        .attr("tabindex", 0)
        .attr("role", "button");

      group
        .append("circle")
        .attr("class", "crew-halo")
        .attr("r", (node) => radius(node) * 1.16);
      group.append("circle").attr("class", "planet-core").attr("r", (node) => radius(node));
      group.append("image").attr("class", "planet-sprite");
      group.append("circle").attr("class", "selection-ring");
      return group;
    })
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

  nodeSelection
    .select(".crew-halo")
    .attr("r", (node) => radius(node) * 1.16)
    .attr("fill", ownerColor)
    .attr("stroke", ownerColor)
    .attr("opacity", (node) => (node.status === "in_progress" && node.assignee ? 1 : 0));
  nodeSelection.select(".planet-core").attr("r", (node) => radius(node));
  nodeSelection
    .select(".planet-sprite")
    .attr("href", planetSprite)
    .attr("x", (node) => -radius(node) * 1.45)
    .attr("y", (node) => -radius(node) * 1.45)
    .attr("width", (node) => radius(node) * 2.9)
    .attr("height", (node) => radius(node) * 2.9);
  nodeSelection.select(".selection-ring").attr("r", (node) => radius(node) * 1.48);
}

syncNodes();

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

const routeLayer = stage.append("g");
const routeSelection = routeLayer
  .selectAll("path.patrol-route")
  .data(patrolWorkers)
  .join("path")
  .attr("class", "patrol-route")
  .attr("stroke", (worker) => worker.color);

const trailLayer = stage.append("g");
const trailSelection = trailLayer
  .selectAll("g.patrol-trail-group")
  .data(patrolWorkers)
  .join("g")
  .attr("class", "patrol-trail-group");

trailSelection.each(function drawTrail(worker) {
  d3.select(this)
    .selectAll("path")
    .data([
      { opacity: 0.08, width: 1.5 },
      { opacity: 0.32, width: 2.1 },
      { opacity: 0.82, width: 2.7 },
    ])
    .join("path")
    .attr("class", "patrol-trail")
    .attr("stroke", worker.color)
    .attr("stroke-opacity", (layer) => layer.opacity)
    .attr("stroke-width", (layer) => layer.width);
});

const nodeLayer = nodeSelection.node()?.parentNode;
if (nodeLayer) {
  stage.node()?.insertBefore(routeLayer.node(), nodeLayer);
  stage.node()?.insertBefore(trailLayer.node(), nodeLayer);
}

const orbitSelection = stage
  .append("g")
  .selectAll("g.orbit")
  .data(soloWorkers)
  .join("g")
  .attr("class", "orbit");

function drawOrbit(worker) {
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
}

orbitSelection.each(drawOrbit);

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
  svg.transition().duration(motionAllowed ? 450 : 0).call(zoom.transform, homeTransform);
}

svg.on("click", reset);
resetButton.addEventListener("click", reset);

let playfulPlanetCount = 0;
let playfulCrewCount = 0;

function updateSummary() {
  const activeCount = nodes.filter((node) => node.status === "in_progress").length;
  const clusterCount = new Set(nodes.map((node) => node.cluster)).size;
  summary.textContent = `${nodes.length} fictional tasks · ${clusterCount} constellations · ${activeCount} active · ${patrolWorkers.length} patrol ship${patrolWorkers.length === 1 ? "" : "s"} · ${links.length} links`;
}

const timestamps = nodes.map((node) => Date.parse(node.createdAt));
const oldest = Math.min(...timestamps);
const newest = Math.max(...timestamps);
const clusterSpan = Math.min(width, height) * (width < 600 ? 0.2 : 0.15);
const clusterDates = d3.rollup(
  nodes,
  (members) => d3.extent(members, (node) => Date.parse(node.createdAt)),
  (node) => node.cluster,
);

for (const node of nodes) {
  const [clusterOldest, clusterNewest] = clusterDates.get(node.cluster) ?? [oldest, newest];
  const ageRatio =
    clusterNewest === clusterOldest
      ? 0.5
      : (Date.parse(node.createdAt) - clusterOldest) / (clusterNewest - clusterOldest);
  node.ageRadius = 34 + ageRatio * clusterSpan;
  const angle = ((hash(node.id) % 360) * Math.PI) / 180;
  const [centerX, centerY] = clusterCenter(node, width, height);
  node.x = centerX + Math.cos(angle) * node.ageRadius;
  node.y = centerY + Math.sin(angle) * node.ageRadius;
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
  .force("charge", d3.forceManyBody().strength(-112))
  .force("collide", d3.forceCollide().radius((node) => radius(node) + 5).iterations(2))
  .force("cluster-age", clusterRadialForce(width, height))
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
    routeSelection.attr("d", (worker) => patrolCurve(patrolWaypoints(worker)));
    if (!motionAllowed) {
      patrolSelection.attr("transform", (worker) => {
        const [x, y] = patrolWaypoints(worker)[0];
        return `translate(${x} ${y})`;
      });
    }
  });

addPlanetButton.addEventListener("click", () => {
  playfulPlanetCount += 1;
  const id = `wanderer-${playfulPlanetCount}`;
  const cluster = Object.keys(clusterAnchors)[playfulPlanetCount % Object.keys(clusterAnchors).length];
  const [centerX, centerY] = clusterCenter({ cluster }, width, height);
  const node = {
    id,
    title: `Discovered planet ${playfulPlanetCount}`,
    cluster,
    status: "open",
    assignee: null,
    createdAt: new Date().toISOString(),
    degree: 0,
    ageRadius: clusterSpan * 0.95,
    x: centerX + (Math.random() - 0.5) * 80,
    y: centerY + (Math.random() - 0.5) * 80,
  };
  nodes.push(node);
  syncNodes();
  simulation.nodes(nodes);
  simulation.alpha(0.7).restart();
  updateSummary();
});

addCrewmateButton.addEventListener("click", () => {
  const candidates = nodes.filter((node) => node.status === "open" && !node.assignee);
  if (candidates.length === 0) return;
  playfulCrewCount += 1;
  const node = candidates[hash(`crew-${playfulCrewCount}`) % candidates.length];
  node.status = "in_progress";
  node.assignee = `Guest ${playfulCrewCount}`;
  syncNodes();

  const worker = {
    owner: node.assignee,
    targets: [node],
    color: ownerColor(node),
    phase: hash(node.assignee) % 5000,
  };
  stage
    .append("g")
    .datum(worker)
    .attr("class", "orbit playful-orbit")
    .each(drawOrbit);
  simulation.on("tick.playful-orbits", () => {
    stage
      .selectAll("g.playful-orbit")
      .attr(
        "transform",
        (playfulWorker) =>
          `translate(${playfulWorker.targets[0].x} ${playfulWorker.targets[0].y})`,
      );
  });
  updateSummary();
});

if (motionAllowed) {
  const routeNodes = routeSelection.nodes();
  const trailNodes = trailSelection.nodes();
  const patrol = (now) => {
    patrolSelection.each(function movePatrol(worker, index) {
      const route = routeNodes[index];
      const routeLength = route.getTotalLength();
      if (!Number.isFinite(routeLength) || routeLength <= 0) return;

      const cycleDuration = 3600 * worker.targets.length;
      const progress = ((now + worker.phase) % cycleDuration) / cycleDuration;
      const distance = progress * routeLength;
      const point = route.getPointAtLength(distance);
      const nextPoint = route.getPointAtLength((distance + 2) % routeLength);
      const direction =
        (Math.atan2(nextPoint.y - point.y, nextPoint.x - point.x) * 180) / Math.PI + 90;

      worker.trail ??= [];
      const previous = worker.trail.at(-1);
      if (!previous || Math.hypot(point.x - previous[0], point.y - previous[1]) >= 1.8) {
        worker.trail.push([point.x, point.y]);
        if (worker.trail.length > 32) worker.trail.shift();
      }

      d3.select(trailNodes[index])
        .selectAll("path")
        .attr("d", (_, layerIndex) => {
          const segment = trailSegments(worker.trail)[layerIndex];
          return segment.length > 1 ? trailCurve(segment) : null;
        });

      d3.select(this)
        .attr("transform", `translate(${point.x} ${point.y})`)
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

updateSummary();
