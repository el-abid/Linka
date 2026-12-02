import type { Locale } from "@/content/dictionary";
import { lineById, stationById, type LineId } from "./network.ts";
import {
  preferences,
  type Journey,
  type PlanInput,
  type Preference,
} from "./routing.ts";

export type JourneyContext = {
  from?: string;
  to?: string;
  preference: Preference;
  avoidLines: LineId[];
  pending?: "from" | "to";
  incidentId?: number;
  networkVersion?: string;
  selected?: number;
};

export type ConversationalJourney = {
  input: PlanInput;
  journeys: Journey[];
  selected: number;
  networkVersion: string;
  incidentIds: number[];
};

export type AssistanceNotice = {
  id: string;
  incidentId: number;
  line: LineId;
  title: string;
  kind: "saved" | "active" | "favourite";
  reference: string;
  resolved: boolean;
  route?: PlanInput;
};

export function readJourneyContext(value: unknown): JourneyContext {
  const raw =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const station = (id: unknown) =>
    typeof id === "string" && stationById.has(id) ? id : undefined;
  return {
    from: station(raw.from),
    to: station(raw.to),
    preference:
      preferences.find((item) => item === raw.preference) ?? "fastest",
    avoidLines: Array.isArray(raw.avoidLines)
      ? [
          ...new Set(
            raw.avoidLines
              .slice(0, 6)
              .flatMap((id) =>
                typeof id === "string" && lineById.has(id)
                  ? [lineById.get(id)!.id]
                  : []
              )
          ),
        ]
      : [],
    pending:
      raw.pending === "from" || raw.pending === "to" ? raw.pending : undefined,
    incidentId:
      typeof raw.incidentId === "number" &&
      Number.isSafeInteger(raw.incidentId) &&
      raw.incidentId > 0 &&
      raw.incidentId <= 2147483647
        ? raw.incidentId
        : undefined,
    networkVersion:
      typeof raw.networkVersion === "string" &&
      /^[a-f0-9.|-]{1,40}$/.test(raw.networkVersion)
        ? raw.networkVersion
        : undefined,
    selected:
      typeof raw.selected === "number" &&
      Number.isInteger(raw.selected) &&
      raw.selected >= 0 &&
      raw.selected <= 2
        ? raw.selected
        : undefined,
  };
}

export function journeyUrl(
  locale: Locale,
  input: PlanInput,
  index = 0,
  anchor?: string
) {
  const query = new URLSearchParams({
    from: input.from,
    to: input.to,
    preference: input.preference,
  });
  for (const line of input.avoidLines ?? []) query.append("avoid", line);
  for (const station of input.avoidStations ?? [])
    query.append("avoidStation", station);
  if (index) query.set("alternative", String(index));
  return `/${locale}/tram/journey?${query}${anchor ? `#${anchor}` : ""}`;
}
