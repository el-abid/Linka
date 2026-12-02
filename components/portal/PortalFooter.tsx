import type { Locale } from "@/content/dictionary";
import { portalText } from "@/content/portal";
import { LinkaLogo } from "@/components/brand/LinkaLogo";

export function PortalFooter({ locale }: { locale: Locale }) {
  return (
    <footer className="portal-footer portal-theme">
      <div className="portal-container portal-footer__inner">
        <LinkaLogo tone="light" />
        <p>{portalText(locale, "footer")}</p>
      </div>
    </footer>
  );
}
