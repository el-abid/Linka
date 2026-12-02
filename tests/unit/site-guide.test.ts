import { describe, expect, it } from "vitest";
import { corpusFor } from "@/lib/agent/corpus";
import { readCurrentPath, siteHelp } from "@/lib/agent/site-guide";

describe("guide du site", () => {
  it("renvoie le portail depuis la racine", () => {
    const result = siteHelp("Où suis-je ?", "fr", "/fr");
    expect(result?.pageId).toBe("portal");
    expect(result?.link?.href).toBe("/fr");
  });

  it("renvoie la page courante quand l’usager demande où il est", () => {
    const result = siteHelp(
      "Que puis-je faire sur cette page ?",
      "fr",
      "/fr/tram/network"
    );
    expect(result?.pageId).toBe("network");
    expect(result?.link?.href).toBe("/fr/tram/network");
  });

  it("trouve le plan du réseau avec un lien direct", () => {
    const result = siteHelp("Où voir le plan du réseau ?", "fr");
    expect(result?.pageId).toBe("network");
    expect(result?.link).toEqual({
      href: "/fr/tram/network",
      label: "Ouvrir Réseau",
    });
  });

  it("trouve le suivi de réclamation dans le compte", () => {
    const result = siteHelp("Comment suivre ma réclamation ?", "fr");
    expect(result?.pageId).toBe("account");
    expect(result?.link?.href).toBe("/fr/account");
  });

  it("répond en anglais et en arabe", () => {
    expect(siteHelp("Where can I see the network map?", "en")?.link?.href).toBe(
      "/en/tram/network"
    );
    expect(siteHelp("أين أجد الشبكة؟", "ar")?.link?.href).toBe(
      "/ar/tram/network"
    );
  });

  it("laisse passer une demande de dépôt de réclamation", () => {
    expect(siteHelp("Comment déposer une réclamation ?", "fr")).toBeNull();
  });

  it("laisse passer un calcul d’itinéraire", () => {
    expect(
      siteHelp("Comment aller de Casa Port à Ain Diab ?", "fr")
    ).toBeNull();
  });

  it("laisse passer une question métier", () => {
    expect(siteHelp("Quel est le dernier tram ?", "fr")).toBeNull();
  });

  it("valide le chemin courant", () => {
    expect(readCurrentPath("/fr/tram?x=1")).toBe("/fr/tram");
    expect(readCurrentPath("https://example.com")).toBeNull();
    expect(readCurrentPath("//evil.example")).toBeNull();
    expect(readCurrentPath(42)).toBeNull();
  });

  it("ajoute le guide à tous les opérateurs", () => {
    for (const provider of ["tram", "bus", "train"] as const) {
      expect(corpusFor(provider).some((doc) => doc.id === "site-guide")).toBe(
        true
      );
    }
  });
});
