import alsaNetwork from "@/content/providers/alsa/network.json";
import {
  edgeId,
  lines as tramLines,
  normalizeStationText,
  stationById,
  stations as tramStations,
} from "@/lib/mobility/network";
import { networkImpactRules, type Impact } from "@/lib/mobility/routing";

export type IntermodalMode = "tram" | "bus" | "train" | "walk";

export type IntermodalLeg = {
  mode: IntermodalMode;
  line: string | null;
  from: string;
  to: string;
  minutes: number;
  stops: number;
};

export type IntermodalItinerary = {
  from: string;
  to: string;
  minutes: number;
  legs: IntermodalLeg[];
};

type BusStop = { id: string; name: string };
type BusRoute = {
  shortName: string;
  stops: BusStop[];
};
type BusNetwork = { routes: BusRoute[] };

type Node = {
  id: string;
  name: string;
  mode: IntermodalMode;
  canonical: string;
};

type Edge = {
  to: string;
  minutes: number;
  mode: IntermodalMode;
  line: string | null;
};

type TravelPath = {
  nodes: string[];
  steps: (Edge & { from: string })[];
  minutes: number;
};

function constraints(impacts: readonly Impact[]) {
  const rules = networkImpactRules(impacts);
  const station = (id: string) =>
    id.startsWith("tram:") ? stationById.get(id.slice(5)) : undefined;
  const canBoard = (id: string) => {
    const stop = station(id);
    return (
      !stop || (!rules.closed.has(stop.id) && !rules.suspended.has(stop.line))
    );
  };
  return {
    canBoard,
    edgeMinutes(from: string, edge: Edge): number | null {
      if (edge.mode === "walk")
        return canBoard(from) && canBoard(edge.to) ? edge.minutes : null;
      if (edge.mode !== "tram") return edge.minutes;
      const first = station(from);
      const last = station(edge.to);
      if (!first || !last || rules.suspended.has(first.line)) return null;
      const ride = {
        id: edgeId(first.id, last.id),
        kind: "ride" as const,
        from: first.id,
        to: last.id,
        minutes: edge.minutes,
      };
      return rules.blocksEdge(ride)
        ? null
        : edge.minutes + rules.delayMinutes(ride);
    },
  };
}

const RIDE_MINUTES = 2;
const TRANSFER_MINUTES = 4;

export function canonicalPlace(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(terminus|station|gare|arret|arrêt)\b/g, " ")
    .replace(/\ba eroport\b/g, "aeroport")
    .replace(/\bmohamed\b/g, "mohammed")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(l|la|le|les|d|du|de|des|the)\s+/, "");
}

const nodes = new Map<string, Node>();
const graph = new Map<string, Edge[]>();

function addNode(id: string, name: string, mode: IntermodalMode) {
  if (nodes.has(id)) return;
  nodes.set(id, { id, name, mode, canonical: canonicalPlace(name) });
}

function addEdge(
  from: string,
  to: string,
  minutes: number,
  mode: IntermodalMode,
  line: string | null
) {
  const list = graph.get(from) ?? [];
  list.push({ to, minutes, mode, line });
  graph.set(from, list);
}

function addRide(from: string, to: string, mode: IntermodalMode, line: string) {
  addEdge(from, to, RIDE_MINUTES, mode, line);
  addEdge(to, from, RIDE_MINUTES, mode, line);
}

function build() {
  for (const line of tramLines) {
    for (const station of line.stations) {
      addNode(`tram:${station.id}`, station.fr, "tram");
    }
    for (let index = 0; index < line.stations.length - 1; index += 1) {
      const current = line.stations[index];
      const next = line.stations[index + 1];
      addRide(`tram:${current.id}`, `tram:${next.id}`, "tram", line.id);
    }
  }

  const bus = alsaNetwork as BusNetwork;
  for (const route of bus.routes) {
    for (const stop of route.stops) {
      addNode(`bus:${stop.id}`, stop.name, "bus");
    }
    for (let index = 0; index < route.stops.length - 1; index += 1) {
      const current = route.stops[index];
      const next = route.stops[index + 1];
      addRide(`bus:${current.id}`, `bus:${next.id}`, "bus", route.shortName);
    }
  }

  const train = [
    ["casa-port", "Casa Port"],
    ["casa-voyageurs", "Casa Voyageurs"],
    ["aeroport", "Aéroport Mohammed V"],
    ["rabat", "Rabat Ville"],
    ["mohammedia", "Mohammedia"],
  ] as const;

  for (const [id, name] of train) {
    addNode(`train:${id}`, name, "train");
  }

  const trainEdges = [
    ["casa-port", "casa-voyageurs", 5],
    ["casa-voyageurs", "aeroport", 35],
    ["casa-voyageurs", "rabat", 60],
    ["casa-port", "mohammedia", 45],
  ] as const;

  for (const [from, to, minutes] of trainEdges) {
    addEdge(`train:${from}`, `train:${to}`, minutes, "train", "ONCF");
    addEdge(`train:${to}`, `train:${from}`, minutes, "train", "ONCF");
  }

  const byPlace = new Map<string, string[]>();
  for (const node of nodes.values()) {
    if (!node.canonical) continue;
    const list = byPlace.get(node.canonical) ?? [];
    list.push(node.id);
    byPlace.set(node.canonical, list);
  }

  for (const ids of byPlace.values()) {
    if (ids.length < 2) continue;
    for (const from of ids) {
      for (const to of ids) {
        if (from === to) continue;
        addEdge(from, to, TRANSFER_MINUTES, "walk", null);
      }
    }
  }
}

build();

const placeIndex = new Map<string, string[]>();
for (const node of nodes.values()) {
  if (!node.canonical) continue;
  const list = placeIndex.get(node.canonical) ?? [];
  list.push(node.id);
  placeIndex.set(node.canonical, list);
}

function resolve(query: string): string[] {
  const normalized = normalizeStationText(query);
  if (/\p{Script=Arabic}/u.test(normalized)) {
    const stops = tramStations.filter((stop) =>
      [stop.ar, ...stop.aliases].some(
        (name) => normalizeStationText(name) === normalized
      )
    );
    return [
      ...new Set(
        stops.flatMap(
          (stop) =>
            placeIndex.get(canonicalPlace(stop.fr)) ?? [`tram:${stop.id}`]
        )
      ),
    ].slice(0, 8);
  }
  const needle = canonicalPlace(query);
  if (!needle || needle.length < 3) return [];

  const exact = placeIndex.get(needle);
  if (exact) return exact.slice(0, 8);

  const prefix: string[] = [];
  const contains: string[] = [];
  for (const node of nodes.values()) {
    if (!node.canonical) continue;
    if (
      node.canonical.startsWith(needle) ||
      needle.startsWith(node.canonical)
    ) {
      prefix.push(node.id);
    } else if (needle.length >= 5 && node.canonical.includes(needle)) {
      contains.push(node.id);
    }
  }

  return [...new Set(prefix.length > 0 ? prefix : contains)].slice(0, 8);
}

function shortestPath(
  starts: string[],
  goals: Set<string>,
  traffic: ReturnType<typeof constraints>
): TravelPath | null {
  const distances = new Map<string, number>();
  const previous = new Map<string, { node: string; edge: Edge }>();
  const queue: { id: string; distance: number }[] = [];

  for (const start of starts) {
    distances.set(start, 0);
    queue.push({ id: start, distance: 0 });
  }

  while (queue.length > 0) {
    queue.sort((a, b) => a.distance - b.distance);
    const current = queue.shift()!;
    if (current.distance > (distances.get(current.id) ?? Infinity)) continue;
    if (goals.has(current.id)) {
      const nodes = [current.id];
      const steps: TravelPath["steps"] = [];
      let cursor = current.id;
      while (previous.has(cursor)) {
        const step = previous.get(cursor)!;
        nodes.unshift(step.node);
        steps.unshift({ ...step.edge, from: step.node });
        cursor = step.node;
      }
      return { nodes, steps, minutes: current.distance };
    }

    for (const edge of graph.get(current.id) ?? []) {
      const minutes = traffic.edgeMinutes(current.id, edge);
      if (minutes === null) continue;
      const next = current.distance + minutes;
      if (next >= (distances.get(edge.to) ?? Infinity)) continue;
      distances.set(edge.to, next);
      previous.set(edge.to, { node: current.id, edge: { ...edge, minutes } });
      queue.push({ id: edge.to, distance: next });
    }
  }

  return null;
}

function compress(steps: TravelPath["steps"]): IntermodalLeg[] {
  const legs: IntermodalLeg[] = [];
  let current: IntermodalLeg | null = null;

  for (const edge of steps) {
    const fromNode = nodes.get(edge.from)!;
    const toNode = nodes.get(edge.to)!;

    if (
      current &&
      current.mode === edge.mode &&
      current.line === edge.line &&
      edge.mode !== "walk"
    ) {
      current.to = toNode.name;
      current.minutes += edge.minutes;
      current.stops += 1;
      continue;
    }

    if (current) legs.push(current);
    current = {
      mode: edge.mode,
      line: edge.line,
      from: fromNode.name,
      to: toNode.name,
      minutes: edge.minutes,
      stops: edge.mode === "walk" ? 0 : 1,
    };
  }

  if (current) legs.push(current);
  return legs;
}

export function planIntermodal(
  fromQuery: string,
  toQuery: string
): IntermodalItinerary | null {
  return planOperationalIntermodal(fromQuery, toQuery, []).route;
}

export function planOperationalIntermodal<T extends Impact>(
  fromQuery: string,
  toQuery: string,
  impacts: readonly T[]
) {
  const starts = resolve(fromQuery);
  const goals = resolve(toQuery);
  if (!starts.length || !goals.length)
    return { route: null, known: false, affected: [] as T[], detour: false };
  const calculate = (traffic: ReturnType<typeof constraints>) =>
    shortestPath(
      starts.filter(traffic.canBoard),
      new Set(goals.filter(traffic.canBoard)),
      traffic
    );
  const current = calculate(constraints(impacts));
  const baseline = impacts.length ? calculate(constraints([])) : current;
  const affected = impacts.filter((impact) => {
    const rules = constraints([impact]);
    return [baseline, current].some(
      (path) =>
        path &&
        (!rules.canBoard(path.nodes[0]) ||
          !rules.canBoard(path.nodes.at(-1)!) ||
          path.steps.some((edge) => {
            const minutes = rules.edgeMinutes(edge.from, edge);
            return minutes === null || minutes > edge.minutes;
          }))
    );
  });
  if (!current?.steps.length)
    return { route: null, known: true, affected, detour: false };
  const detour = affected.some(
    ({ effect }) =>
      effect === "segment-closure" ||
      effect === "line-suspension" ||
      effect === "station-closure"
  );
  return {
    route: {
      from: nodes.get(current.nodes[0])!.name,
      to: nodes.get(current.nodes.at(-1)!)!.name,
      minutes: current.minutes,
      legs: compress(current.steps),
    },
    known: true,
    affected,
    detour,
  };
}

export function intermodalStats() {
  return {
    nodes: nodes.size,
    edges: [...graph.values()].reduce(
      (total, edges) => total + edges.length,
      0
    ),
    tramStations: tramStations.length,
    busStops: new Set(
      [...nodes.values()].filter((n) => n.mode === "bus").map((n) => n.id)
    ).size,
  };
}
