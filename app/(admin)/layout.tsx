import type { Metadata } from "next";
import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/auth/session";
import "../globals.css";
import "@/components/admin/admin.css";
import "@/components/admin/developer.css";
import "@/components/admin/monitoring.css";
import "@/components/admin/security.css";
import "@/components/portal/portal.css";
import "@/components/providers/tram-theme.css";
import "@/components/admin/admin-theme.css";

export const metadata: Metadata = {
  title: "Console agents · Linka",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireAdmin();

  return (
    <html lang="fr">
      <body className="portal-theme tram-theme admin-theme">{children}</body>
    </html>
  );
}
