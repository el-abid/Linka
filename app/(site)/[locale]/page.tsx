import "@/components/portal/portal.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LinkaArch } from "@/components/brand/LinkaLogo";
import { PortalFooter } from "@/components/portal/PortalFooter";
import { PortalHeader } from "@/components/portal/PortalHeader";
import { ProviderCard } from "@/components/portal/ProviderCard";
import { ChatWidget } from "@/components/chat/ChatWidget";
import { dictionary, isLocale } from "@/content/dictionary";
import { providers } from "@/content/providers";
import { portalText } from "@/content/portal";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return {
    title: `${portalText(locale, "brand")} · ${portalText(locale, "title")}`,
    description: portalText(locale, "subtitle"),
    alternates: { languages: { fr: "/fr", ar: "/ar", en: "/en" } },
  };
}

export default async function PortalPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  const dict = dictionary[locale];
  const user = await getCurrentUser();

  return (
    <>
      <PortalHeader
        locale={locale}
        signedIn={Boolean(user)}
        languageLabel={dict.a11y.language}
      />
      <main id="main-content" className="portal portal-theme">
        <section className="portal-hero">
          <div className="portal-container portal-hero__inner">
            <div className="portal-hero__text">
              <span className="portal-kicker">
                {portalText(locale, "kicker")}
              </span>
              <h1>{portalText(locale, "title")}</h1>
              <p>{portalText(locale, "subtitle")}</p>
              <a className="portal-hero__cta" href="#modes">
                {portalText(locale, "explore")}
              </a>
            </div>
            <LinkaArch className="portal-hero__arch" />
          </div>
        </section>

        <div className="portal-container portal-modes" id="modes">
          {(["live", "soon"] as const).map((status) => (
            <section key={status} aria-labelledby={`modes-${status}`}>
              <h2
                id={`modes-${status}`}
                className={status === "live" ? "sr-only" : undefined}
              >
                {portalText(locale, status)}
              </h2>
              <div className={`portal-grid portal-grid--${status}`}>
                {providers
                  .filter((provider) => provider.status === status)
                  .map((provider, index) => (
                    <ProviderCard
                      key={provider.id}
                      provider={provider}
                      locale={locale}
                      delay={index * 40}
                    />
                  ))}
              </div>
            </section>
          ))}
        </div>
      </main>
      <div className="portal-theme">
        <ChatWidget dict={dict} locale={locale} general />
      </div>
      <PortalFooter locale={locale} />
    </>
  );
}
