import type { Locale } from "@/content/dictionary";
import { connectedText } from "@/content/connected-mobility";
import { mobilityText, mobilityValue } from "@/content/mobility";
import {
  findStations,
  lineById,
  lines,
  normalizeStationText,
  stationById,
  stations,
  type LineId,
  type Station,
} from "@/lib/mobility/network";
import {
  affectsJourney,
  planJourney,
  type Effect,
  type Journey,
  type PlanInput,
  type Preference,
} from "@/lib/mobility/routing";
import {
  networkStatus,
  readPublishedIncident,
  type Incident,
  type NetworkStatus,
} from "@/lib/mobility/store";
import {
  type ConversationalJourney,
  type JourneyContext,
} from "@/lib/mobility/conversation-types";
import { activityNote, observe } from "./activity";
import { executeSupport } from "./support";

type Action = "plan" | "incidents" | "denied";
export type MobilityAnswer = {
  reply: string;
  context: JourneyContext;
  itinerary?: ConversationalJourney;
};

const stationNames = stations.map((station) => ({
  station,
  aliases: [station.fr, station.ar, ...station.aliases].map(
    normalizeStationText
  ),
}));

const journeyPair =
  /(?:^| )(?:de|depuis|from|من|mn) (.+?) (?:a|vers|to|الى|الي|l|lla) (.+)/u;
const fromChange =
  /(?:^| )(?:pars?|partir|depart|leave|leaving|starting|start|انطلق|الانطلاق|نبدا) (?:plutot |instead )?(?:de|depuis|from|من|mn) (.+)/u;
const toChange =
  /(?:^| )(?:destination|arrivee|dirige|arriver|aller|head|go|اذهب|الوجهه|نمشي) (?:plutot |instead )?(?:a|vers|to|الى|الي|l|lla) (.+)/u;
const routeRequest =
  /\b(?:itineraire|trajet|alternative|journey|route|reroute|comment aller|how (?:do|can) i (?:go|get|travel))\b|مسار|طريقه الذهاب|كيف اذهب|كيفاش نمشي/u;
const avoidance =
  /\b(?:eviter|evite|sans|avoid|avoiding|without)\b|تجنب|بدون|بلا/u;
const traffic =
  /\b(?:perturb\w*|disruption\w*|trafic|traffic|incidents?|suspend\w*|clos(?:ed|ure)|ferme\w*|service status|network status)\b|اضطراب|عطل|مغلق|توقف|حاله السير/u;
const explicitComplaint =
  /\b(?:signaler|reclamation|complaint|report an?|report a)\b|تبليغ|شكايه/u;
const incidentMutation =
  /\b(?:supprime\w*|delete|efface\w*|modifier|modifie|update|resous|resoudre|resolve|reactiv\w*|reopen|suspends|suspendre|ferme|fermer|close|ouvrir|publish|publie)\b|احذف|حذف|عدل|تعديل|اغلق|اعد تشغيل/u;
const alternateRequest =
  /\b(?:autre itineraire|autre trajet|alternative|reroute|another route)\b|مسار بديل/u;
const serviceInformation =
  /\b(?:combien (?:coute|coutent|un|le)|prix|tarifs?|fare|cost|horaires?|opening hours)\b|ثمن|تعرفه|مواعيد/u;

function preferred(query: string): Preference | undefined {
  if (
    /moins de correspondances|fewest transfers|fewer transfers|اقل عدد من التحويلات/u.test(
      query
    )
  )
    return "fewest-transfers";
  if (
    /moins d arrets|fewest stops|fewer stops|اقل عدد من التوقفات/u.test(query)
  )
    return "fewest-stops";
  if (/accessib|wheelchair|كرسي متحرك|الولوج/u.test(query)) return "accessible";
  if (
    /prefer.*busway|priorite.*busway|\ben busway\b|افضل الباصواي/u.test(query)
  )
    return "busway";
  if (
    /prefer.*tram|priorite.*tram|\ben tram(?:way)?\b|افضل الطرامواي/u.test(
      query
    )
  )
    return "tramway";
  if (/rapide|fastest|quickest|اسرع/u.test(query)) return "fastest";
}

function lineMention(query: string): LineId | undefined {
  const raw =
    query
      .match(/\b(bw ?[12]|t ?[1-4])\b/i)?.[1]
      ?.replace(/ /g, "")
      .toUpperCase() ??
    query.match(/(?:ligne|line|الخط) ([1-4])(?: |$)/u)?.[1]?.replace(/^/, "T");
  return raw ? lineById.get(raw)?.id : undefined;
}

function plannedIntent(query: string, context: JourneyContext) {
  return (
    journeyPair.test(query) ||
    fromChange.test(query) ||
    toChange.test(query) ||
    routeRequest.test(query) ||
    (avoidance.test(query) && !!lineMention(query)) ||
    (!!preferred(query) && (!!context.from || !!context.to)) ||
    (!!context.pending && !traffic.test(query))
  );
}

export function mobilityAction(
  query: string,
  context: JourneyContext
): Action | undefined {
  const normalized = normalizeStationText(query);
  // A status question can contain “closed”, while the imperative is “close”.
  const statusQuestion =
    /\b(?:est elle|est il|est ce que|currently|is the|a t il|est toujours)\b|هل /u.test(
      normalized
    );
  if (
    incidentMutation.test(normalized) &&
    (!statusQuestion ||
      !/^(est |la ligne |is |هل )/u.test(normalized) ||
      /\b(?:supprime\w*|delete|modifie|update|efface\w*)\b|احذف|عدل/u.test(
        normalized
      )) &&
    (traffic.test(normalized) ||
      !!lineMention(normalized) ||
      /(?:la ligne|the line|الخط)/u.test(normalized))
  )
    return "denied";
  if (explicitComplaint.test(normalized)) return;
  if (
    serviceInformation.test(normalized) &&
    !traffic.test(normalized) &&
    !journeyPair.test(normalized)
  )
    return;
  if (
    plannedIntent(normalized, context) &&
    (context.pending ||
      !traffic.test(normalized) ||
      journeyPair.test(normalized) ||
      alternateRequest.test(normalized) ||
      avoidance.test(normalized))
  )
    return "plan";
  if (
    traffic.test(normalized) ||
    (context.incidentId &&
      /^(?:pourquoi|quel est son statut|est ce resolu|quand reprend|is it fixed|when will it|متي|لماذا)\b/u.test(
        normalized
      )) ||
    (/\b(?:retards?|delays?)\b|تاخر/u.test(normalized) &&
      /\b(?:aujourd hui|actuel\w*|en cours|today|current|now|any|est elle|a t il|y a t il)\b|اليوم|الان/u.test(
        normalized
      ))
  )
    return "incidents";
}

export function isCanonicalStation(query: string) {
  const matches = mentionedStations(normalizeStationText(query));
  return matches.length === 1 && matches[0].boarding !== "unconfirmed";
}

function mentionedStations(query: string) {
  const haystack = ` ${query} `;
  const matches = stationNames
    .flatMap(({ station, aliases }) =>
      aliases
        .filter((name) => name.length >= 4 && haystack.includes(` ${name} `))
        .map((name) => ({
          station,
          name,
          start: haystack.indexOf(` ${name} `),
        }))
    )
    .sort((a, b) => b.name.length - a.name.length);
  const kept: typeof matches = [];
  for (const candidate of matches) {
    if (
      !kept.some(
        (item) =>
          item.station.id === candidate.station.id ||
          (item.name !== candidate.name &&
            item.start <= candidate.start &&
            item.start + item.name.length >=
              candidate.start + candidate.name.length)
      )
    ) {
      kept.push(candidate);
    }
  }
  return kept.sort((a, b) => a.start - b.start).map(({ station }) => station);
}

function stationLabel(id: string | null | undefined, locale: Locale) {
  const station = id ? stationById.get(id) : null;
  return station ? (locale === "ar" ? station.ar : station.fr) : "";
}

async function resolveStation(query: string) {
  return observe(
    "tool",
    "search_station",
    () => {
      const explicit = mentionedStations(query).filter(
        (station) => station.boarding !== "unconfirmed"
      );
      const matches = explicit.length ? explicit : findStations(query, 4, true);
      return {
        station: explicit.length === 1 ? explicit[0] : undefined,
        matches,
      };
    },
    {
      summarise: ({ matches }) => ({
        count: matches.length,
        outcome: matches.length ? "ok" : "empty",
      }),
    }
  );
}

export type IncidentFilters = {
  line?: LineId;
  station?: string;
  endStation?: string;
  category?: string;
  severity?: Incident["severity"];
  effect?: Effect;
  from?: string;
  to?: string;
  source?: Incident["source"];
  scope?: "simulation";
};

export function matchesIncidentStation(incident: Incident, stationId: string) {
  const station = stationById.get(stationId);
  const start = incident.station ? stationById.get(incident.station) : null;
  const end = incident.endStation
    ? stationById.get(incident.endStation)
    : start;
  return (
    station?.line === incident.line &&
    (!start ||
      !end ||
      (station.order >= Math.min(start.order, end.order) &&
        station.order <= Math.max(start.order, end.order)))
  );
}

export async function getActiveIncidents(
  status: NetworkStatus,
  filters: IncidentFilters = {}
) {
  return observe(
    "tool",
    "get_active_incidents",
    () =>
      status.incidents.filter(
        (incident) =>
          incident.published &&
          (!filters.line || filters.line === incident.line) &&
          (filters.station && filters.endStation
            ? intersectsSegment(incident, filters.station, filters.endStation)
            : !filters.station ||
              matchesIncidentStation(incident, filters.station)) &&
          (!filters.category || filters.category === incident.category) &&
          (!filters.severity || filters.severity === incident.severity) &&
          (!filters.effect || filters.effect === incident.effect) &&
          (!filters.source || filters.source === incident.source) &&
          (!filters.scope || filters.scope === incident.source) &&
          (!filters.from ||
            Date.parse(incident.createdAt) >= Date.parse(filters.from)) &&
          (!filters.to ||
            Date.parse(incident.createdAt) <= Date.parse(filters.to))
      ),
    {
      summarise: (incidents) => ({
        count: incidents.length,
        incidentIds: incidents.map(({ id }) => id),
        networkVersion: status.version,
      }),
    }
  );
}

function intersectsSegment(incident: Incident, from: string, to: string) {
  const first = stationById.get(from);
  const last = stationById.get(to);
  if (
    !first ||
    !last ||
    first.line !== incident.line ||
    last.line !== incident.line
  )
    return false;
  if (!incident.station) return true;
  const start = stationById.get(incident.station);
  const end = incident.endStation
    ? stationById.get(incident.endStation)
    : start;
  return Boolean(
    start &&
    end &&
    Math.max(
      Math.min(first.order, last.order),
      Math.min(start.order, end.order)
    ) <=
      Math.min(
        Math.max(first.order, last.order),
        Math.max(start.order, end.order)
      )
  );
}

async function getNetworkStatus() {
  return observe(
    "tool",
    "get_network_status",
    () => observe("db", "mobility_incidents", networkStatus),
    {
      summarise: (status) => ({
        count: lines.length,
        networkVersion: status.version,
      }),
    }
  );
}

function checkJourneyImpact(
  journey: Journey | undefined,
  incidents: Incident[]
) {
  return observe(
    "tool",
    "check_journey_impact",
    () =>
      journey
        ? incidents.filter((incident) =>
            journey.legs.some((leg) =>
              affectsJourney({ ...journey, legs: [leg] }, [incident])
            )
          )
        : [],
    {
      summarise: (items) => ({
        count: items.length,
        incidentIds: items.map(({ id }) => id),
      }),
    }
  );
}

function date(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Africa/Casablanca",
  }).format(new Date(value));
}

function incidentText(incident: Incident, locale: Locale) {
  const t = (key: Parameters<typeof connectedText>[1]) =>
    connectedText(locale, key);
  const location = [incident.station, incident.endStation]
    .filter(Boolean)
    .map((id) => stationLabel(id, locale))
    .join(" ↔ ");
  return [
    `${t("simulation")} #${incident.id} · ${incident.line}${location ? ` · ${location}` : ""}`,
    `${incident.title} · ${mobilityValue(locale, incident.category)} · ${mobilityValue(locale, incident.effect)} · ${mobilityValue(locale, incident.severity)} · ${t(incident.active ? "active" : incident.resolvedAt ? "resolved" : "expired")}`,
    incident.description,
    `${t("started")} ${date(incident.createdAt, locale)} · ${t("updated")} ${date(incident.updatedAt, locale)} · ${t("expectedEnd")} ${incident.expiresAt ? date(incident.expiresAt, locale) : t("unknown")}`,
    t("unverified"),
  ]
    .filter(Boolean)
    .join("\n");
}

async function answerIncidents(
  query: string,
  locale: Locale,
  context: JourneyContext
): Promise<MobilityAnswer> {
  const t = (key: Parameters<typeof connectedText>[1]) =>
    connectedText(locale, key);
  const line = lineMention(query);
  const mentioned = mentionedStations(query).filter(
    (item) => !line || item.line === line
  );
  const idText = query.match(
    /(?:incident|perturbation|disruption|اضطراب) (?:numero )?(\d{1,10})(?:$| )/u
  )?.[1];
  const id =
    idText && Number(idText) <= 2147483647 ? Number(idText) : undefined;
  const followUp =
    !line &&
    !mentioned.length &&
    /exactement|encore|toujours|resolu|really|exactly|still|resolved|pourquoi|son statut|quand reprend|when will it|is it fixed|بالضبط|ما زال|انتهى|متي|لماذا/u.test(
      query
    );
  const incidentId = id ?? (followUp ? context.incidentId : undefined);
  if (incidentId) {
    const incident = await observe(
      "tool",
      "get_incident_details",
      () =>
        observe("db", "published_incident", () =>
          readPublishedIncident(incidentId)
        ),
      {
        summarise: (value) => ({
          count: value ? 1 : 0,
          incidentIds: value ? [value.id] : [],
        }),
      }
    );
    return {
      reply: incident ? incidentText(incident, locale) : t("noIncidentDetail"),
      context: { ...context, incidentId: incident?.id },
    };
  }
  const status = await getNetworkStatus();
  const incidents = await getActiveIncidents(status, {
    line,
    station: mentioned.length === 1 ? mentioned[0].id : undefined,
    ...(mentioned.length === 2 && mentioned[0].line === mentioned[1].line
      ? { station: mentioned[0].id, endStation: mentioned[1].id }
      : {}),
    ...(/\b(?:major|importante|majeure)\b|خطير/u.test(query)
      ? { severity: "major" as const }
      : {}),
  });
  if (incidents.length) {
    return {
      reply: incidents
        .slice(0, 5)
        .map((incident) => incidentText(incident, locale))
        .join("\n\n"),
      context: { ...context, incidentId: incidents[0].id },
    };
  }
  const legacy =
    line?.startsWith("T") &&
    (await observe("tool", "line_status", () =>
      executeSupport(
        {
          tool: "line_status",
          args: { line: `ligne ${line.replace(/^T/, "")}` },
        },
        null,
        locale
      )
    ));
  const legacyMessage =
    legacy && (legacy.data as { disruption?: unknown } | null)?.disruption
      ? `\n${t("legacy")} · ${legacy.fallback}`
      : "";
  return { reply: `${t("noIncidents")}${legacyMessage}`, context };
}

async function answerPlan(
  query: string,
  locale: Locale,
  previous: JourneyContext
): Promise<MobilityAnswer> {
  const t = (key: Parameters<typeof connectedText>[1]) =>
    connectedText(locale, key);
  const preference = preferred(query) ?? previous.preference;
  const avoidLine = avoidance.test(query) ? lineMention(query) : undefined;
  const context = {
    ...previous,
    preference,
    avoidLines: [
      ...new Set([...previous.avoidLines, ...(avoidLine ? [avoidLine] : [])]),
    ],
  };
  const pair = query.match(journeyPair);
  const origin = query.match(fromChange)?.[1];
  const destination = query.match(toChange)?.[1];
  const mentioned = mentionedStations(query);
  const supplied: Partial<Record<"from" | "to", string>> = pair
    ? { from: pair[1], to: pair[2] }
    : origin
      ? { from: origin }
      : destination
        ? { to: destination }
        : previous.pending && !routeRequest.test(query)
          ? { [previous.pending]: query }
          : mentioned.length === 2
            ? {
                from: normalizeStationText(mentioned[0].fr),
                to: normalizeStationText(mentioned[1].fr),
              }
            : mentioned.length === 1 ||
                (routeRequest.test(query) &&
                  /\b(?:plage|beach)\b|شاطئ/u.test(query))
              ? {
                  to: mentioned.length
                    ? normalizeStationText(mentioned[0].fr)
                    : "plage",
                }
              : {};
  const unresolved: { slot: "from" | "to"; matches: Station[] }[] = [];
  for (const slot of ["from", "to"] as const) {
    if (!supplied[slot]) continue;
    const { station, matches } = await resolveStation(supplied[slot]);
    context[slot] = station?.id;
    if (!station) unresolved.push({ slot, matches });
  }
  const missing = unresolved[0];
  const pending =
    missing?.slot ?? (!context.from ? "from" : !context.to ? "to" : undefined);
  if (pending) {
    const suggestions = missing?.matches
      .map((station) => `${stationLabel(station.id, locale)} (${station.line})`)
      .join(" · ");
    return {
      reply: `${t(pending)}${suggestions ? ` ${t("choose")} ${suggestions}` : ""}`,
      context: { ...context, pending },
    };
  }
  const input = {
    from: context.from!,
    to: context.to!,
    preference,
    avoidLines: context.avoidLines,
  };
  const status = await getNetworkStatus();
  const publicIncidents = await getActiveIncidents(status);
  const baseline = publicIncidents.length
    ? planJourney(input, [], 1).journeys[0]
    : undefined;
  const affected = await checkJourneyImpact(baseline, publicIncidents);
  const requestAlternative = alternateRequest.test(query);
  const plan = await observe(
    "tool",
    requestAlternative ? "find_alternative_journey" : "plan_journey",
    () => planJourney(input as PlanInput, status.incidents),
    {
      summarise: (result) => ({
        count: result.journeys.length,
        outcome: result.status === "ok" ? "ok" : "no-route",
        networkVersion: status.version,
      }),
    }
  );
  const next = {
    ...context,
    pending: undefined,
    networkVersion: status.version,
    incidentId: affected[0]?.id ?? context.incidentId,
  };
  if (plan.status !== "ok")
    return { reply: mobilityText(locale, plan.status), context: next };
  const selected =
    requestAlternative &&
    previous.networkVersion === status.version &&
    !avoidLine &&
    plan.journeys.length > 1
      ? ((previous.selected ?? 0) + 1) % plan.journeys.length
      : 0;
  const primary = plan.journeys[selected];
  const label = `${stationLabel(input.from, locale)} → ${stationLabel(input.to, locale)} · ${primary.minutes} min · ${primary.transfers} ${mobilityText(locale, primary.transfers === 1 ? "transferCount" : "transfers")}`;
  const warning = affected.length
    ? `\n${t("simulation")} · ${affected.map(({ id, line, effect }) => `#${id} ${line} · ${mobilityValue(locale, effect)}`).join(" / ")}`
    : "";
  return {
    reply: `${label}\n${mobilityText(locale, "estimates")}${warning}`,
    context: { ...next, selected },
    itinerary: {
      input,
      journeys: plan.journeys,
      selected,
      networkVersion: status.version,
      incidentIds: affected.map(({ id }) => id),
    },
  };
}

export async function respondToMobility(
  action: Action,
  message: string,
  locale: Locale,
  context: JourneyContext
): Promise<MobilityAnswer> {
  if (action === "denied") {
    activityNote("fallback", "incident_write_denied", { outcome: "denied" });
    return { reply: connectedText(locale, "denied"), context };
  }
  try {
    const query = normalizeStationText(message);
    return await (action === "incidents"
      ? answerIncidents(query, locale, context)
      : answerPlan(query, locale, context));
  } catch {
    activityNote("fallback", "mobility_unavailable", {
      outcome: "unavailable",
    });
    return { reply: connectedText(locale, "unavailable"), context };
  }
}
