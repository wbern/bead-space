const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const clusters = ["flight", "systems", "missions", "audio"];
const crewNames = ["Nova", "Orion", "Lyra", "Vega", "Sable", "Mira", "Kite", "Echo"];
const subjects = [
  "Navigation",
  "Telemetry",
  "Docking",
  "Atmosphere",
  "Cargo",
  "Waypoints",
  "Radio",
  "Crew",
  "Missions",
  "Persistence",
  "Performance",
  "Accessibility",
  "Launch",
  "Discovery",
  "Sensors",
  "Thrusters",
  "Mapping",
  "Signals",
  "Habitats",
  "Archives",
  "Relays",
  "Orbits",
  "Probes",
  "Beacons",
  "Shields",
  "Comets",
  "Rovers",
  "Satellites",
  "Constellations",
  "Airlocks",
  "Reactors",
  "Solar sails",
];
const outcomes = [
  "foundations",
  "controls",
  "timeline",
  "palette",
  "routing",
  "sequence",
  "prototype",
  "field guide",
];

const randomItem = (items, random) => items[Math.floor(random() * items.length)];

function shuffled(items, random) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

function connectedCandidates(node, available, links) {
  const neighborIds = new Set();
  for (const link of links) {
    if (link.source === node.id) neighborIds.add(link.target);
    if (link.target === node.id) neighborIds.add(link.source);
  }
  return available.filter((candidate) => neighborIds.has(candidate.id));
}

export function generateUniverse(random = Math.random, now = Date.now()) {
  const nodeCount = 22 + Math.floor(random() * 11);
  const nodes = shuffled(subjects, random)
    .slice(0, nodeCount)
    .map((subject, index) => ({
      id: `${subject.toLowerCase().replaceAll(" ", "-")}-${index + 1}`,
      title: `${subject} ${randomItem(outcomes, random)}`,
      cluster: randomItem(clusters, random),
      status: random() < 0.08 ? "blocked" : random() < 0.08 ? "deferred" : "open",
      assignee: null,
      createdAt: new Date(now - (8 + random() * 190) * DAY).toISOString(),
      stateStartedAt: null,
    }));

  const links = [];
  for (const cluster of clusters) {
    const members = shuffled(
      nodes.filter((node) => node.cluster === cluster),
      random,
    );
    for (let index = 1; index < members.length; index += 1) {
      // Some planets deliberately remain dependency-free.
      if (random() < 0.28) continue;
      links.push({
        source: members[index].id,
        target: members[Math.floor(random() * index)].id,
        kind: random() < 0.7 ? "parent-child" : random() < 0.55 ? "related" : "blocks",
      });
      if (index > 2 && random() < 0.18) {
        links.push({
          source: members[index].id,
          target: members[Math.floor(random() * index)].id,
          kind: "related",
        });
      }
    }
  }

  const available = shuffled(
    nodes.filter((node) => node.status === "open"),
    random,
  );
  const owners = shuffled(crewNames, random).slice(0, 4 + Math.floor(random() * 4));

  for (const owner of owners) {
    const first = available.shift();
    if (!first) break;
    const targets = [first];
    const targetCount = random() < 0.72 ? 1 : 2 + Math.floor(random() * 2);

    while (targets.length < targetCount && available.length > 0) {
      const connected = connectedCandidates(targets.at(-1), available, links);
      const pool = connected.length > 0 && random() < 0.82 ? connected : available;
      const next = randomItem(pool, random);
      targets.push(next);
      available.splice(available.indexOf(next), 1);
    }

    const startedAt = new Date(now - (1 + random() * 240) * HOUR).toISOString();
    for (const node of targets) {
      node.status = "in_progress";
      node.assignee = owner;
      node.stateStartedAt = startedAt;
    }
  }

  // A little active but unassigned work produces the slow stations.
  for (const node of available.slice(0, 1 + Math.floor(random() * 2))) {
    node.status = "in_progress";
    node.stateStartedAt = new Date(now - (12 + random() * 300) * HOUR).toISOString();
  }

  return { nodes, links };
}

const universe = generateUniverse();
export const nodes = universe.nodes;
export const links = universe.links;
