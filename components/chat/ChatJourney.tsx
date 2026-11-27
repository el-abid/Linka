import { useState } from "react";
import Link from "next/link";
import type { Locale } from "@/content/dictionary";
import { connectedText } from "@/content/connected-mobility";
import { mobilityText } from "@/content/mobility";
import {
  journeyUrl,
  type ConversationalJourney,
} from "@/lib/mobility/conversation-types";
import { SaveJourney } from "@/components/mobility/JourneyPlanner";
import { LineBadge, stationName } from "@/components/mobility/NetworkMap";

export function ChatJourney({
  locale,
  itinerary,
  onSelect,
}: {
  locale: Locale;
  itinerary: ConversationalJourney;
  onSelect: (itinerary: ConversationalJourney, index: number) => void;
}) {
  const [index, setIndex] = useState(itinerary.selected);
  const t = (key: Parameters<typeof connectedText>[1]) =>
    connectedText(locale, key);
  const m = (key: Parameters<typeof mobilityText>[1]) =>
    mobilityText(locale, key);
  const journey = itinerary.journeys[index];
  if (!journey) return null;
  return (
    <section className="chat-mobility" aria-label={t("route")}>
      {itinerary.journeys.length > 1 && (
        <div
          className="chat-mobility__actions"
          role="group"
          aria-label={t("alternatives")}
        >
          {itinerary.journeys.map((option, item) => (
            <button
              key={option.stations.join("/")}
              type="button"
              aria-pressed={item === index}
              onClick={() => {
                setIndex(item);
                onSelect(itinerary, item);
              }}
            >
              {m("alternative")} {item + 1} · {option.minutes} min
            </button>
          ))}
        </div>
      )}
      <strong>
        {journey.minutes} min · {journey.stops}{" "}
        {m(journey.stops === 1 ? "stop" : "stops")} · {journey.transfers}{" "}
        {m(journey.transfers === 1 ? "transferCount" : "transfers")}
      </strong>
      <ol>
        {journey.legs.map((leg, i) => (
          <li key={i}>
            {leg.kind === "ride" ? (
              <>
                <LineBadge id={leg.line} />{" "}
                {stationName(leg.stations[0], locale)} →{" "}
                {stationName(leg.stations.at(-1)!, locale)}{" "}
                <small>
                  · {m("toward")} {stationName(leg.toward, locale)}
                </small>
              </>
            ) : (
              <>
                {m("transfer")} · {stationName(leg.from, locale)} →{" "}
                {stationName(leg.to, locale)}
              </>
            )}
            <small> · {leg.minutes} min</small>
            {leg.kind === "ride" && leg.stations.length > 2 && (
              <details>
                <summary>{m("showStops")}</summary>
                <ol>
                  {leg.stations.slice(1, -1).map((id) => (
                    <li key={id}>
                      {stationName(id, locale)}
                      {leg.passThrough.includes(id) && (
                        <small> · {m("passThrough")}</small>
                      )}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </li>
        ))}
      </ol>
      <small>
        {t("routeSource")} ·{" "}
        {m(
          journey.accessibility === "restricted"
            ? "accessRestricted"
            : "accessUnknown"
        )}
      </small>
      {itinerary.incidentIds.length > 0 && (
        <p>
          {t("simulation")} ·{" "}
          {itinerary.incidentIds.map((id) => `#${id}`).join(", ")}
        </p>
      )}
      <div className="chat-mobility__actions">
        <Link href={journeyUrl(locale, itinerary.input, index)}>
          {t("itinerary")}
        </Link>
        <Link href={journeyUrl(locale, itinerary.input, index, "journey-map")}>
          {t("map")}
        </Link>
        <Link
          href={journeyUrl(locale, itinerary.input, index, "journey-actions")}
        >
          {t("companion")}
        </Link>
      </div>
      <SaveJourney
        locale={locale}
        input={itinerary.input}
        alternative={index}
      />
    </section>
  );
}
