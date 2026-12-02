import Link from "next/link";
import type { CSSProperties } from "react";

import { ArchShape } from "@/components/brand/LinkaLogo";
import { Icon } from "@/components/ui/Icon";
import type { Locale } from "@/content/dictionary";
import type { Provider } from "@/content/providers";
import { portalText } from "@/content/portal";

const icons = {
  tram: "tram",
  bus: "bus",
  train: "train",
  air: "plane",
  port: "ship",
  private: "car",
} as const;

export function ProviderCard({
  provider,
  locale,
  delay = 0,
}: {
  provider: Provider;
  locale: Locale;
  delay?: number;
}) {
  const live = provider.status === "live";

  return (
    <Link
      href={`/${locale}/${provider.id}`}
      className={`provider-card${live ? " provider-card--live" : ""}`}
      data-reveal
      style={
        {
          "--reveal-delay": `${delay}ms`,
        } as CSSProperties
      }
    >
      <span className="provider-card__icon">
        <ArchShape className="provider-card__arch" />
        <Icon name={icons[provider.id]} size={live ? 72 : 34} />
      </span>

      <div className="provider-card__body">
        <h3>{provider.name}</h3>
        <span className="provider-card__mode">
          {provider.mode[locale]} · {provider.operator}
        </span>
        <p>{provider.tagline[locale]}</p>
        {live ? (
          <>
            <p>{provider.description[locale]}</p>
            <span className="provider-card__cta">
              {portalText(locale, "open")} <span aria-hidden>→</span>
            </span>
          </>
        ) : null}
      </div>
    </Link>
  );
}
