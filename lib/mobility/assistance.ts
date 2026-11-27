import { edgeId, rideEdges, stationById, transfers } from "./network.ts";
import {
  affectsJourney,
  edgeWithinImpact,
  type Journey,
  type PlanInput,
} from "./routing.ts";
import { parsePlan } from "./inputs.ts";
import { readAssistanceData, savedBaseline, type Incident } from "./store.ts";
import { type AssistanceNotice } from "./conversation-types.ts";

const edges = new Map(
  [...rideEdges, ...transfers].map((edge) => [edge.id, edge])
);

function readActive(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const { remaining, preference, avoidLines } = value as Record<
    string,
    unknown
  >;
  if (
    !Array.isArray(remaining) ||
    remaining.length < 2 ||
    remaining.length > stationById.size ||
    !remaining.every((id) => typeof id === "string" && stationById.has(id)) ||
    new Set(remaining).size !== remaining.length
  )
    return null;
  const input = parsePlan({
    from: remaining[0],
    to: remaining.at(-1),
    preference,
    avoidLines,
  });
  if (!input) return null;
  const legs: Journey["legs"] = [];
  for (let i = 1; i < remaining.length; i++) {
    const from: string = remaining[i - 1];
    const to: string = remaining[i];
    const edge = edges.get(edgeId(from, to));
    if (!edge) return null;
    if (edge.kind === "transfer") {
      legs.push({ kind: "transfer", from, to, minutes: edge.minutes });
      continue;
    }
    const line = stationById.get(from)!.line;
    const previous = legs.at(-1);
    if (previous?.kind === "ride" && previous.line === line) {
      previous.stations.push(to);
      previous.minutes += edge.minutes;
    } else {
      legs.push({
        kind: "ride",
        line,
        stations: [from, to],
        toward: to,
        minutes: edge.minutes,
        passThrough: [],
      });
    }
  }
  const journey: Journey = {
    stations: remaining,
    legs,
    minutes: 0,
    stops: 0,
    transfers: 0,
    accessibility: "unknown",
  };
  return { input, journey };
}

function affectsFavourite(id: string, incident: Incident) {
  return (
    stationById.get(id)?.line === incident.line &&
    (!incident.station ||
      id === incident.station ||
      (incident.endStation &&
        rideEdges.some(
          (edge) =>
            (edge.from === id || edge.to === id) &&
            edgeWithinImpact(edge, incident)
        )))
  );
}

export async function passengerAssistance(user: number, activeInput: unknown) {
  const data = await readAssistanceData(user);
  const notices: AssistanceNotice[] = [];
  if (!data.enabled) return { notices, version: data.version };
  const active = readActive(activeInput);
  const saved = data.saved.map((input) => ({
    input,
    plan: savedBaseline(input),
  }));
  for (const incident of data.incidents) {
    const id = `incident-${incident.id}-${incident.revision}`;
    if (
      !incident.published ||
      incident.severity === "info" ||
      incident.effect === "information" ||
      data.read.has(id)
    )
      continue;
    const journey =
      active && affectsJourney(active.journey, [incident])
        ? active.input
        : undefined;
    const savedJourney =
      !journey &&
      saved.find(({ plan }) => plan && affectsJourney(plan, [incident]))?.input;
    const favourite =
      !journey &&
      !savedJourney &&
      data.favourites.find((station) => affectsFavourite(station, incident));
    if (!journey && !savedJourney && !favourite) continue;
    const route: PlanInput | undefined =
      journey ||
      (savedJourney
        ? {
            from: savedJourney.from,
            to: savedJourney.to,
            preference: savedJourney.preference,
            avoidLines: savedJourney.avoidLines,
            avoidStations: savedJourney.avoidStations,
          }
        : undefined);
    notices.push({
      id,
      incidentId: incident.id,
      line: incident.line,
      title: incident.title,
      kind: journey ? "active" : savedJourney ? "saved" : "favourite",
      reference: journey
        ? ""
        : savedJourney
          ? savedJourney.name
          : favourite || "",
      resolved: Boolean(incident.resolvedAt),
      route,
    });
  }
  return {
    notices: notices
      .sort((a, b) => Number(a.resolved) - Number(b.resolved))
      .slice(0, 8),
    version: data.version,
  };
}
