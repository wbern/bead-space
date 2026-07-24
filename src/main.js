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
const starfield = svg.append("g").attr("class", "starfield");
const stage = svg.append("g");
const tooltip = document.querySelector("#tip");
const summary = document.querySelector("#summary");
const resetButton = document.querySelector("#reset");
const addPlanetButton = document.querySelector("#add-planet");
const addCrewmateButton = document.querySelector("#add-crewmate");
const followModeButton = document.querySelector("#follow-mode");
const followOwner = document.querySelector("#follow-owner");
const width = window.innerWidth;
const height = window.innerHeight - (width <= 560 ? 60 : 66);

if (!(tooltip instanceof HTMLElement)) throw new Error("Tooltip element is missing");
if (!(summary instanceof HTMLElement)) throw new Error("Summary element is missing");
if (!(resetButton instanceof HTMLButtonElement)) throw new Error("Reset button is missing");
if (!(addPlanetButton instanceof HTMLButtonElement)) throw new Error("Add planet button is missing");
if (!(addCrewmateButton instanceof HTMLButtonElement))
  throw new Error("Add crewmate button is missing");
if (!(followModeButton instanceof HTMLButtonElement))
  throw new Error("Follow mode button is missing");
if (!(followOwner instanceof HTMLElement)) throw new Error("Follow owner label is missing");

let selectedId = null;
let followedOwner = null;
const followScale = width <= 560 ? 1.8 : 2.15;

starfield
  .selectAll("circle")
  .data(
    d3.range(Math.max(150, Math.floor((width * height) / 4200))).map(() => ({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: 0.35 + Math.random() ** 2 * 1.35,
      opacity: 0.12 + Math.random() * 0.58,
    })),
  )
  .join("circle")
  .attr("class", "star")
  .attr("cx", (star) => star.x)
  .attr("cy", (star) => star.y)
  .attr("r", (star) => star.radius)
  .attr("opacity", (star) => star.opacity);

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
  const startedAt = Date.parse(node.stateStartedAt ?? node.createdAt);
  const ageHours = Math.max(0, (Date.now() - startedAt) / 3_600_000);
  const personalVariation = (hash(node.assignee ?? node.id) % 140) / 100;
  return Math.min(11, 3.4 + Math.log1p(ageHours) * 0.72 + personalVariation);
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

const trailCurve = d3.line().curve(d3.curveCatmullRom.alpha(0.6));

function patrolWaypoints(worker) {
  return worker.targets.map((node) => {
    const angle = ((hash(`${worker.owner}:${node.id}`) % 360) * Math.PI) / 180;
    const clearance = radius(node) + 27;
    return [node.x + Math.cos(angle) * clearance, node.y + Math.sin(angle) * clearance];
  });
}

function cubicPoint(segment, progress) {
  const [from, controlOne, controlTwo, to] = segment;
  const inverse = 1 - progress;
  return [
    inverse ** 3 * from[0] +
      3 * inverse ** 2 * progress * controlOne[0] +
      3 * inverse * progress ** 2 * controlTwo[0] +
      progress ** 3 * to[0],
    inverse ** 3 * from[1] +
      3 * inverse ** 2 * progress * controlOne[1] +
      3 * inverse * progress ** 2 * controlTwo[1] +
      progress ** 3 * to[1],
  ];
}

function cubicVelocity(segment, progress) {
  const [from, controlOne, controlTwo, to] = segment;
  const inverse = 1 - progress;
  return [
    3 * inverse ** 2 * (controlOne[0] - from[0]) +
      6 * inverse * progress * (controlTwo[0] - controlOne[0]) +
      3 * progress ** 2 * (to[0] - controlTwo[0]),
    3 * inverse ** 2 * (controlOne[1] - from[1]) +
      6 * inverse * progress * (controlTwo[1] - controlOne[1]) +
      3 * progress ** 2 * (to[1] - controlTwo[1]),
  ];
}

function routeClearance(segments) {
  let minimum = Number.POSITIVE_INFINITY;
  for (const segment of segments) {
    const controlLength = d3.sum(
      d3.pairs(segment),
      ([from, to]) => Math.hypot(to[0] - from[0], to[1] - from[1]),
    );
    const steps = Math.min(120, Math.max(20, Math.ceil(controlLength / 9)));
    for (let step = 0; step <= steps; step += 1) {
      const [x, y] = cubicPoint(segment, step / steps);
      for (const node of nodes) {
        minimum = Math.min(minimum, Math.hypot(x - node.x, y - node.y) - radius(node) - 20);
      }
    }
  }
  return minimum;
}

function smoothRoute(points, startTangent, endTangent) {
  const tangents = points.map((point, index) => {
    if (index === 0) return startTangent;
    if (index === points.length - 1) return endTangent;
    const previous = points[index - 1];
    const next = points[index + 1];
    const distance = Math.hypot(next[0] - previous[0], next[1] - previous[1]) || 1;
    return [(next[0] - previous[0]) / distance, (next[1] - previous[1]) / distance];
  });
  return d3.pairs(points).map(([from, to], index) => {
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const handle = Math.min(88, Math.max(20, distance * 0.28));
    return [
      from,
      [
        from[0] + tangents[index][0] * handle,
        from[1] + tangents[index][1] * handle,
      ],
      [
        to[0] - tangents[index + 1][0] * handle,
        to[1] - tangents[index + 1][1] * handle,
      ],
      to,
    ];
  });
}

function flightCurve(worker, index, waypoints = patrolWaypoints(worker)) {
  const node = worker.targets[index];
  const nextNode = worker.targets[(index + 1) % worker.targets.length];
  const from = waypoints[index];
  const to = waypoints[(index + 1) % waypoints.length];
  const fromAngle = Math.atan2(from[1] - node.y, from[0] - node.x);
  const toAngle = Math.atan2(to[1] - nextNode.y, to[0] - nextNode.x);
  const tangentFrom = [-Math.sin(fromAngle), Math.cos(fromAngle)];
  const tangentTo = [-Math.sin(toAngle), Math.cos(toAngle)];
  const deltaX = to[0] - from[0];
  const deltaY = to[1] - from[1];
  const distance = Math.hypot(deltaX, deltaY) || 1;
  const line = [deltaX / distance, deltaY / distance];
  const normal = [-line[1], line[0]];
  const handle = Math.min(82, Math.max(22, distance * 0.15));
  const preferredSign = hash(`${worker.owner}:${node.id}:route`) % 2 ? 1 : -1;
  const offsets = [
    0, 90, -90, 180, -180, 300, -300, 450, -450, 650, -650, 900, -900,
  ].map((offset) => offset * preferredSign);
  let best = null;

  for (const offset of offsets) {
    let segments;
    if (offset === 0) {
      segments = [
        [
          from,
          [from[0] + tangentFrom[0] * handle, from[1] + tangentFrom[1] * handle],
          [to[0] - tangentTo[0] * handle, to[1] - tangentTo[1] * handle],
          to,
        ],
      ];
    } else {
      const middle = [
        (from[0] + to[0]) / 2 + normal[0] * offset,
        (from[1] + to[1]) / 2 + normal[1] * offset,
      ];
      const middleHandle = Math.min(70, handle * 0.72);
      segments = [
        [
          from,
          [from[0] + tangentFrom[0] * handle, from[1] + tangentFrom[1] * handle],
          [middle[0] - line[0] * middleHandle, middle[1] - line[1] * middleHandle],
          middle,
        ],
        [
          middle,
          [middle[0] + line[0] * middleHandle, middle[1] + line[1] * middleHandle],
          [to[0] - tangentTo[0] * handle, to[1] - tangentTo[1] * handle],
          to,
        ],
      ];
    }
    const clearance = routeClearance(segments);
    if (!best || clearance > best.clearance) best = { segments, clearance };
    if (clearance >= 0) return segments;
  }

  const bounds = {
    left: d3.min(nodes, (candidate) => candidate.x - radius(candidate)) - 90,
    right: d3.max(nodes, (candidate) => candidate.x + radius(candidate)) + 90,
    top: d3.min(nodes, (candidate) => candidate.y - radius(candidate)) - 90,
    bottom: d3.max(nodes, (candidate) => candidate.y + radius(candidate)) + 90,
  };
  const perimeterRoutes = [
    [from, [from[0], bounds.top], [to[0], bounds.top], to],
    [from, [from[0], bounds.bottom], [to[0], bounds.bottom], to],
    [from, [bounds.left, from[1]], [bounds.left, to[1]], to],
    [from, [bounds.right, from[1]], [bounds.right, to[1]], to],
  ];
  for (const points of perimeterRoutes) {
    const segments = smoothRoute(points, tangentFrom, tangentTo);
    const clearance = routeClearance(segments);
    if (!best || clearance > best.clearance) best = { segments, clearance };
    if (clearance >= 0) return segments;
  }
  return best.segments;
}

function patrolGeometry(worker) {
  const signature = worker.targets
    .map((node) => `${Math.round(node.x / 8)},${Math.round(node.y / 8)},${radius(node)}`)
    .join("|");
  if (worker.geometry?.locked) return worker.geometry;
  if (worker.geometry?.signature === signature) {
    if (simulation.alpha() < 0.06) worker.geometry.locked = true;
    return worker.geometry;
  }
  const now = performance.now();
  if (worker.geometry && now - worker.geometry.computedAt < 1200) return worker.geometry;
  const waypoints = patrolWaypoints(worker);
  const curves = worker.targets.map((_, index) => flightCurve(worker, index, waypoints));
  worker.geometry = {
    signature,
    waypoints,
    curves,
    computedAt: now,
    locked: simulation.alpha() < 0.06,
  };
  return worker.geometry;
}

function patrolRoutePath(worker) {
  return patrolGeometry(worker)
    .curves.flat()
    .map(
      ([from, controlOne, controlTwo, to]) =>
        `M ${from[0]} ${from[1]} C ${controlOne[0]} ${controlOne[1]} ${controlTwo[0]} ${controlTwo[1]} ${to[0]} ${to[1]}`,
    )
    .join(" ");
}

function patrolPose(worker, now) {
  const { waypoints, curves } = patrolGeometry(worker);
  const legs = worker.targets.map((node, index) => {
    const from = waypoints[index];
    const to = waypoints[(index + 1) % waypoints.length];
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const orbitDuration = orbitSeconds(node) * 1000;
    const flightDuration = Math.max(
      1800,
      distance * (12 + orbitSeconds(node) * 1.15),
    );
    return {
      node,
      from,
      to,
      curve: curves[index],
      orbitDuration,
      flightDuration,
      duration: orbitDuration + flightDuration,
    };
  });
  const cycleDuration = d3.sum(legs, (leg) => leg.duration);
  let elapsed = (now + worker.phase) % cycleDuration;
  let leg = legs[0];
  for (const candidate of legs) {
    leg = candidate;
    if (elapsed <= candidate.duration) break;
    elapsed -= candidate.duration;
  }

  const centerAngle = Math.atan2(
    leg.from[1] - leg.node.y,
    leg.from[0] - leg.node.x,
  );
  const orbitRadius = radius(leg.node) + 27;
  if (elapsed <= leg.orbitDuration) {
    const progress = elapsed / leg.orbitDuration;
    const angle = centerAngle + progress * Math.PI * 2;
    return {
      x: leg.node.x + Math.cos(angle) * orbitRadius,
      y: leg.node.y + Math.sin(angle) * orbitRadius,
      direction: (angle * 180) / Math.PI + 180,
    };
  }

  const flightProgress = Math.min(
    1,
    (elapsed - leg.orbitDuration) / leg.flightDuration,
  );
  const scaledProgress = flightProgress * leg.curve.length;
  const segmentIndex = Math.min(leg.curve.length - 1, Math.floor(scaledProgress));
  const segmentProgress = Math.min(1, scaledProgress - segmentIndex);
  const [x, y] = cubicPoint(leg.curve[segmentIndex], segmentProgress);
  const [velocityX, velocityY] = cubicVelocity(
    leg.curve[segmentIndex],
    segmentProgress,
  );
  return {
    x,
    y,
    direction: (Math.atan2(velocityY, velocityX) * 180) / Math.PI + 90,
  };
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

function startFollowing(event, worker) {
  event.stopPropagation();
  followedOwner = worker.owner;
  followOwner.textContent = worker.owner;
  followModeButton.hidden = false;
  followCamera(worker.targets[0].x, worker.targets[0].y);
}

function stopFollowing() {
  followedOwner = null;
  followModeButton.hidden = true;
}

function followCamera(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const transform = d3.zoomIdentity
    .translate(width / 2, height / 2)
    .scale(followScale)
    .translate(-x, -y);
  svg.call(zoom.transform, transform);
}

const linkLayerSelection = stage.append("g");
let linkSelection = linkLayerSelection.selectAll("line");

function syncLinks() {
  linkSelection = linkLayerSelection
    .selectAll("line")
    .data(links)
    .join("line")
    .attr("class", (link) => `link ${link.kind === "parent-child" ? "" : link.kind}`);
}

syncLinks();

const nodeLayerSelection = stage.append("g");
let nodeSelection = nodeLayerSelection.selectAll("g.node");

function crewFilterId(node) {
  return `crew-tint-${node.id}`;
}

function syncCrewFilters() {
  const assigned = nodes.filter(
    (node) => node.status === "in_progress" && node.assignee,
  );
  const filters = svg
    .select("defs")
    .selectAll("filter.crew-filter")
    .data(assigned, (node) => node.id)
    .join((enter) => {
      const filter = enter
        .append("filter")
        .attr("class", "crew-filter")
        .attr("color-interpolation-filters", "sRGB");
      filter
        .append("feColorMatrix")
        .attr("in", "SourceGraphic")
        .attr("type", "saturate")
        .attr("values", "0.18")
        .attr("result", "planet-luminance");
      filter.append("feFlood").attr("result", "crew-color");
      filter
        .append("feBlend")
        .attr("in", "planet-luminance")
        .attr("in2", "crew-color")
        .attr("mode", "multiply")
        .attr("result", "tinted-planet");
      filter
        .append("feComposite")
        .attr("in", "tinted-planet")
        .attr("in2", "SourceGraphic")
        .attr("operator", "in");
      return filter;
    })
    .attr("id", crewFilterId);
  filters.select("feFlood").attr("flood-color", ownerColor);
}

function syncNodes() {
  syncCrewFilters();
  nodeSelection = nodeLayerSelection
    .selectAll("g.node")
    .data(nodes, (node) => node.id)
    .join((enter) => {
      const group = enter
        .append("g")
        .attr("class", "node")
        .attr("tabindex", 0)
        .attr("role", "button");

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

  nodeSelection.select(".planet-core").attr("r", (node) => radius(node));
  nodeSelection
    .select(".planet-sprite")
    .attr("href", planetSprite)
    .attr("x", (node) => -radius(node) * 1.45)
    .attr("y", (node) => -radius(node) * 1.45)
    .attr("width", (node) => radius(node) * 2.9)
    .attr("height", (node) => radius(node) * 2.9)
    .attr("filter", (node) =>
      node.status === "in_progress" && node.assignee
        ? `url(#${crewFilterId(node)})`
        : null,
    );
  nodeSelection.select(".selection-ring").attr("r", (node) => radius(node) * 1.48);
}

syncNodes();

const routeLayer = stage.append("g");
const trailLayer = stage.append("g");
const orbitLayer = stage.append("g");
const stationLayer = stage.append("g");
const patrolLayer = stage.append("g");
let patrolWorkers = [];
let routeSelection = routeLayer.selectAll("path.patrol-route");
let trailSelection = trailLayer.selectAll("g.patrol-trail-group");
let orbitSelection = orbitLayer.selectAll("g.orbit");
let stationSelection = stationLayer.selectAll("g.station-orbit");
let patrolSelection = patrolLayer.selectAll("g.patrol-worker");

const nodeLayer = nodeSelection.node()?.parentNode;
if (nodeLayer) {
  stage.node()?.insertBefore(routeLayer.node(), nodeLayer);
  stage.node()?.insertBefore(trailLayer.node(), nodeLayer);
}

function drawOrbit(worker) {
  const node = worker.targets[0];
  const spinner = d3.select(this).append("g").attr("class", "orbit-spinner");
  const orbitRadius = radius(node) + 11;
  appendFadingTail(spinner, ownerColor(node), orbitRadius);
  spinner
    .append("circle")
    .attr("class", "ship-hit")
    .attr("cx", orbitRadius)
    .attr("cy", 0)
    .attr("r", 13)
    .on("click", (event) => startFollowing(event, worker));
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

function drawStation(node) {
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
}

function drawPatrolShip(worker) {
  const body = d3.select(this).append("g").attr("class", "worker-body");
  body
    .append("circle")
    .attr("class", "ship-hit")
    .attr("r", 13)
    .on("click", (event) => startFollowing(event, worker));
  body
    .append("image")
    .attr("class", "ship")
    .attr("href", shipSprite(worker.targets[0]))
    .attr("x", -9)
    .attr("y", -9)
    .attr("width", 18)
    .attr("height", 18);
}

function syncWorkers() {
  const activeNodes = nodes.filter((node) => node.status === "in_progress");
  const ownerGroups = [
    ...d3.group(
      activeNodes.filter((node) => node.assignee),
      (node) => node.assignee,
    ),
  ].map(([owner, targets]) => ({
    owner,
    targets,
    color: ownerColor(targets[0]),
    phase: hash(owner) % 5000,
  }));
  const soloWorkers = ownerGroups.filter((worker) => worker.targets.length === 1);
  patrolWorkers = ownerGroups.filter((worker) => worker.targets.length > 1);
  const unassignedWorkers = activeNodes.filter((node) => !node.assignee);

  routeSelection = routeLayer
    .selectAll("path.patrol-route")
    .data(patrolWorkers, (worker) => worker.owner)
    .join("path")
    .attr("class", "patrol-route")
    .attr("data-owner", (worker) => worker.owner)
    .attr("stroke", (worker) => worker.color);

  trailSelection = trailLayer
    .selectAll("g.patrol-trail-group")
    .data(patrolWorkers, (worker) => worker.owner)
    .join(
      (enter) => {
        const groups = enter.append("g").attr("class", "patrol-trail-group");
        groups.each(function addTrail(worker) {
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
        return groups;
      },
      (update) => update,
      (exit) => exit.remove(),
    );

  orbitSelection = orbitLayer
    .selectAll("g.orbit")
    .data(soloWorkers, (worker) => worker.owner)
    .join(
      (enter) => enter.append("g").attr("class", "orbit").each(drawOrbit),
      (update) => update,
      (exit) => exit.remove(),
    )
    .attr("data-owner", (worker) => worker.owner)
    .attr("aria-label", (worker) => `Follow ${worker.owner}`);

  stationSelection = stationLayer
    .selectAll("g.station-orbit")
    .data(unassignedWorkers, (node) => node.id)
    .join(
      (enter) => enter.append("g").attr("class", "station-orbit").each(drawStation),
      (update) => update,
      (exit) => exit.remove(),
    );

  patrolSelection = patrolLayer
    .selectAll("g.patrol-worker")
    .data(patrolWorkers, (worker) => worker.owner)
    .join(
      (enter) => enter.append("g").attr("class", "patrol-worker").each(drawPatrolShip),
      (update) => update,
      (exit) => exit.remove(),
    )
    .attr("data-owner", (worker) => worker.owner)
    .attr("aria-label", (worker) => `Follow ${worker.owner}`);
}

syncWorkers();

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
  stopFollowing();
  selectedId = null;
  tooltip.hidden = true;
  updateFocus();
  svg.transition().duration(motionAllowed ? 450 : 0).call(zoom.transform, homeTransform);
}

svg.on("click", reset);
resetButton.addEventListener("click", reset);
followModeButton.addEventListener("click", reset);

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
  .force("collide", d3.forceCollide().radius((node) => radius(node) + 22).iterations(2))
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
    routeSelection.attr("d", patrolRoutePath);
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
    stateStartedAt: null,
    degree: 0,
    ageRadius: clusterSpan * 0.95,
    x: centerX + (Math.random() - 0.5) * 80,
    y: centerY + (Math.random() - 0.5) * 80,
  };
  nodes.push(node);
  const neighbors = nodes.filter(
    (candidate) => candidate !== node && candidate.cluster === node.cluster,
  );
  const dependencyCount = Math.random() < 0.35 ? 0 : Math.random() < 0.82 ? 1 : 2;
  for (const target of d3.shuffle(neighbors).slice(0, dependencyCount)) {
    links.push({
      source: node,
      target,
      kind: Math.random() < 0.7 ? "parent-child" : Math.random() < 0.6 ? "related" : "blocks",
    });
    node.degree += 1;
    target.degree += 1;
  }
  syncLinks();
  syncNodes();
  simulation.nodes(nodes);
  simulation.force("link").links(links);
  simulation.alpha(0.7).restart();
  updateSummary();
});

addCrewmateButton.addEventListener("click", () => {
  const candidates = nodes.filter((node) => node.status === "open" && !node.assignee);
  if (candidates.length === 0) return;
  playfulCrewCount += 1;
  const owner = `Guest ${playfulCrewCount}`;
  const targets = [candidates[Math.floor(Math.random() * candidates.length)]];
  const targetCount = Math.random() < 0.72 ? 1 : 2 + Math.floor(Math.random() * 2);

  while (targets.length < targetCount) {
    const remaining = candidates.filter((candidate) => !targets.includes(candidate));
    if (remaining.length === 0) break;
    const current = targets.at(-1);
    const connected = remaining.filter((candidate) =>
      links.some((link) => {
        const source = typeof link.source === "object" ? link.source.id : link.source;
        const target = typeof link.target === "object" ? link.target.id : link.target;
        return (
          (source === current.id && target === candidate.id) ||
          (target === current.id && source === candidate.id)
        );
      }),
    );
    const pool = connected.length > 0 && Math.random() < 0.82 ? connected : remaining;
    targets.push(pool[Math.floor(Math.random() * pool.length)]);
  }

  const stateStartedAt = new Date(Date.now() - (1 + Math.random() * 240) * 3_600_000).toISOString();
  for (const node of targets) {
    node.status = "in_progress";
    node.assignee = owner;
    node.stateStartedAt = stateStartedAt;
  }
  syncNodes();
  syncWorkers();
  orbitSelection.attr(
    "transform",
    (worker) => `translate(${worker.targets[0].x} ${worker.targets[0].y})`,
  );
  routeSelection.attr("d", patrolRoutePath);
  updateSummary();
});

if (motionAllowed) {
  const animateShips = (now) => {
    routeSelection.attr("d", patrolRoutePath);
    orbitSelection.each(function moveOrbit(worker) {
      const node = worker.targets[0];
      const duration = orbitSeconds(node) * 1000;
      const angle = (((now + worker.phase) % duration) / duration) * Math.PI * 2;
      d3.select(this)
        .select(".orbit-spinner")
        .attr("transform", `rotate(${(angle * 180) / Math.PI})`);
      if (followedOwner === worker.owner) {
        const orbitRadius = radius(node) + 11;
        followCamera(
          node.x + Math.cos(angle) * orbitRadius,
          node.y + Math.sin(angle) * orbitRadius,
        );
      }
    });

    patrolSelection.each(function movePatrol(worker, index) {
      const pose = patrolPose(worker, now);
      worker.trail ??= [];
      const previous = worker.trail.at(-1);
      if (!previous || Math.hypot(pose.x - previous[0], pose.y - previous[1]) >= 1.5) {
        worker.trail.push([pose.x, pose.y]);
        if (worker.trail.length > 230) worker.trail.shift();
      }

      d3.select(trailSelection.nodes()[index])
        .selectAll("path")
        .attr("d", (_, layerIndex) => {
          const segment = trailSegments(worker.trail)[layerIndex];
          return segment.length > 1 ? trailCurve(segment) : null;
        });

      d3.select(this)
        .attr("transform", `translate(${pose.x} ${pose.y})`)
        .select(".worker-body")
        .attr("transform", `rotate(${pose.direction})`);
      if (followedOwner === worker.owner) followCamera(pose.x, pose.y);
    });
    window.requestAnimationFrame(animateShips);
  };
  window.requestAnimationFrame(animateShips);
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
