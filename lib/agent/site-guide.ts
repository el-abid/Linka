import type { Locale } from "@/content/dictionary";
import type { Source } from "./types";

export type SitePage = {
  id: string;
  path: string;
  title: Record<Locale, string>;
  description: Record<Locale, string>;
  actions: Record<Locale, string[]>;
  keywords: string[];
};

export type SiteHelpResult = {
  reply: string;
  source: Source;
  link?: { href: string; label: string };
  pageId?: string;
};

export const SITE_PAGES: SitePage[] = [
  {
    id: "portal",
    path: "/{locale}",
    title: {
      fr: "Tous les transports",
      ar: "كل وسائل النقل",
      en: "All transport",
    },
    description: {
      fr: "Le portail présente les six modes : CasaMove, Casabus, ONCF, aéroports, ports et transports privés.",
      ar: "تعرض المنصة ست وسائل: كازاموف، كازابوس، ONCF، المطارات، الموانئ والنقل الخاص.",
      en: "The portal lists six modes: CasaMove, Casabus, ONCF, airports, ports and private transport.",
    },
    actions: {
      fr: ["Choisir un opérateur", "Ouvrir un sous-site"],
      ar: ["اختيار مشغل", "فتح موقع فرعي"],
      en: ["Choose an operator", "Open a subsite"],
    },
    keywords: [
      "portail",
      "tous les transports",
      "accueil",
      "operateur",
      "mode",
      "portal",
      "all transport",
      "home",
      "المنصة",
      "كل وسائل النقل",
    ],
  },
  {
    id: "tram",
    path: "/{locale}/tram",
    title: { fr: "CasaMove", ar: "كازاموف", en: "CasaMove" },
    description: {
      fr: "Le site CasaMove couvre le tramway et le busway : itinéraires, réseau, trafic, signalements, assistance et réclamation.",
      ar: "موقع كازاموف يغطي الطرامواي والباصواي: المسارات، الشبكة، حالة السير، التبليغات، المساعدة والشكايات.",
      en: "The CasaMove site covers tram and busway: journeys, network, traffic, reports, assistance and complaints.",
    },
    actions: {
      fr: [
        "Calculer un itinéraire",
        "Voir le réseau",
        "Déposer une réclamation",
      ],
      ar: ["حساب مسار", "عرض الشبكة", "تقديم شكاية"],
      en: ["Plan a journey", "View the network", "File a complaint"],
    },
    keywords: [
      "casamove",
      "tram",
      "tramway",
      "busway",
      "site casa",
      "كازاموف",
      "طرامواي",
      "باصواي",
    ],
  },
  {
    id: "journey",
    path: "/{locale}/tram/journey",
    title: { fr: "Itinéraires", ar: "المسارات", en: "Journeys" },
    description: {
      fr: "Le planificateur calcule un trajet entre deux stations, avec alternatives, préférences et perturbations.",
      ar: "محلل المسارات يحسب رحلة بين محطتين مع البدائل والتفضيلات والاضطرابات.",
      en: "The planner calculates a trip between two stations, with alternatives, preferences and disruptions.",
    },
    actions: {
      fr: ["Saisir départ et arrivée", "Comparer les alternatives"],
      ar: ["إدخال الانطلاق والوصول", "مقارنة البدائل"],
      en: ["Enter origin and destination", "Compare alternatives"],
    },
    keywords: [
      "itineraire",
      "itinéraires",
      "trajet",
      "planifier",
      "calculer",
      "depart",
      "arrivee",
      "journey",
      "route",
      "planner",
      "مسار",
      "رحلة",
    ],
  },
  {
    id: "network",
    path: "/{locale}/tram/network",
    title: { fr: "Réseau", ar: "الشبكة", en: "Network" },
    description: {
      fr: "La page Réseau affiche le plan schématique, la carte géographique, les six lignes et les 151 stations.",
      ar: "صفحة الشبكة تعرض المخطط والخرائط والخطوط الستة و151 محطة.",
      en: "The Network page shows the schematic plan, geographic map, six lines and 151 stations.",
    },
    actions: {
      fr: ["Voir le plan schématique", "Ouvrir la carte géographique"],
      ar: ["عرض المخطط", "فتح الخريطة"],
      en: ["View the schematic", "Open the map"],
    },
    keywords: [
      "reseau",
      "réseau",
      "plan",
      "carte",
      "geographique",
      "géographique",
      "stations",
      "lignes",
      "network",
      "map",
      "شبكة",
      "خريطة",
      "محطات",
    ],
  },
  {
    id: "traffic",
    path: "/{locale}/tram/traffic",
    title: { fr: "Infos trafic", ar: "حالة السير", en: "Service alerts" },
    description: {
      fr: "La page Infos trafic affiche les perturbations en cours et les dernières informations du réseau.",
      ar: "صفحة حالة السير تعرض الاضطرابات الحالية وآخر معلومات الشبكة.",
      en: "The Service alerts page shows current disruptions and the latest network information.",
    },
    actions: {
      fr: ["Voir les perturbations", "Consulter les détails"],
      ar: ["عرض الاضطرابات", "قراءة التفاصيل"],
      en: ["View disruptions", "Read details"],
    },
    keywords: [
      "trafic",
      "perturbation",
      "perturbations",
      "incident",
      "info trafic",
      "traffic",
      "disruption",
      "حالة السير",
      "اضطراب",
    ],
  },
  {
    id: "reports",
    path: "/{locale}/tram/reports",
    title: { fr: "Signalements", ar: "التبليغات", en: "Reports" },
    description: {
      fr: "La page Signalements permet de suivre les incidents signalés et leur traitement.",
      ar: "صفحة التبليغات تتيح متابعة الحوادث المبلغ عنها ومعالجتها.",
      en: "The Reports page tracks reported incidents and their handling.",
    },
    actions: {
      fr: ["Voir les signalements", "Suivre un incident"],
      ar: ["عرض التبليغات", "متابعة حادث"],
      en: ["View reports", "Track an incident"],
    },
    keywords: [
      "signalement",
      "signalements",
      "signaler",
      "incident",
      "reports",
      "report",
      "تبليغ",
      "بلاغ",
    ],
  },
  {
    id: "assistance",
    path: "/{locale}/tram/assistance",
    title: { fr: "Assistance", ar: "المساعدة", en: "Assistance" },
    description: {
      fr: "La page Assistance regroupe le chat, les contacts, les objets perdus et les procédures.",
      ar: "صفحة المساعدة تجمع الدردشة والاتصالات والأغراض المفقودة والإجراءات.",
      en: "The Assistance page gathers chat, contacts, lost property and procedures.",
    },
    actions: {
      fr: ["Ouvrir le chat", "Contacter le service client"],
      ar: ["فتح الدردشة", "الاتصال بخدمة العملاء"],
      en: ["Open chat", "Contact customer service"],
    },
    keywords: [
      "assistance",
      "aide",
      "chat",
      "contact",
      "objet perdu",
      "support",
      "help",
      "مساعدة",
      "دعم",
      "دردشة",
    ],
  },
  {
    id: "bus",
    path: "/{locale}/bus",
    title: { fr: "Casabus", ar: "كازابوس", en: "Casabus" },
    description: {
      fr: "Le site Casabus présente les lignes de bus, les arrêts, la ligne de l'aéroport et la réclamation.",
      ar: "موقع كازابوس يعرض خطوط الحافلات والمحطات وخط المطار والشكايات.",
      en: "The Casabus site shows bus lines, stops, the airport line and complaints.",
    },
    actions: {
      fr: ["Voir les lignes", "Chercher un arrêt", "Déposer une réclamation"],
      ar: ["عرض الخطوط", "البحث عن محطة", "تقديم شكاية"],
      en: ["View lines", "Find a stop", "File a complaint"],
    },
    keywords: [
      "casabus",
      "bus",
      "alsa",
      "ligne de bus",
      "arret",
      "arrêt",
      "كازابوس",
      "حافلة",
      "محطة",
    ],
  },
  {
    id: "account",
    path: "/{locale}/account",
    title: { fr: "Mon compte", ar: "حسابي", en: "My account" },
    description: {
      fr: "Mon compte permet de suivre ses dossiers par leur numéro, lire les réponses, consulter l'abonnement et noter un dossier clôturé.",
      ar: "حسابي يتيح متابعة الملفات وقراءة الردود والاطلاع على الاشتراك وتقييم ملف مغلق.",
      en: "My account tracks cases, reads replies, shows the subscription and rates a closed case.",
    },
    actions: {
      fr: ["Voir mes dossiers", "Suivre ma réclamation", "Noter un dossier"],
      ar: ["عرض ملفاتي", "متابعة شكايتي", "تقييم ملف"],
      en: ["View my cases", "Track my complaint", "Rate a case"],
    },
    keywords: [
      "compte",
      "mon compte",
      "dossier",
      "dossiers",
      "suivi",
      "reclamation",
      "réclamation",
      "abonnement",
      "account",
      "case",
      "حسابي",
      "ملف",
      "شكاية",
    ],
  },
  {
    id: "login",
    path: "/login",
    title: { fr: "Connexion", ar: "تسجيل الدخول", en: "Sign in" },
    description: {
      fr: "La connexion donne accès à Mon compte et à la console pour les administrateurs.",
      ar: "تسجيل الدخول يتيح الوصول إلى حسابي ولوحة التحكم للمشرفين.",
      en: "Sign in gives access to My account and the console for administrators.",
    },
    actions: {
      fr: ["Se connecter", "Créer un compte"],
      ar: ["تسجيل الدخول", "إنشاء حساب"],
      en: ["Sign in", "Create an account"],
    },
    keywords: [
      "connexion",
      "connecter",
      "login",
      "sign in",
      "compte",
      "تسجيل الدخول",
    ],
  },
];

const SITE_SOURCE: Record<Locale, Source> = {
  fr: {
    id: "site-guide",
    title: "Guide du site CasaMove",
    source: "Documentation produit CasaMove",
  },
  ar: {
    id: "site-guide",
    title: "دليل موقع كازاموف",
    source: "وثائق منتج كازاموف",
  },
  en: {
    id: "site-guide",
    title: "CasaMove site guide",
    source: "CasaMove product documentation",
  },
};

const SITE_INTENT =
  /(?:site|page|interface|bouton|menu|ecran|écran|cliquer|navigation|mon compte|se connecter|s'inscrire|que puis-je faire|quoi faire|a quoi sert|ou suis-je|ou (?:voir|trouver|cliquer) (?:le |la |les |l['’])?(?:plan|carte|menu|page|bouton|signalement|reclamation|abonnement|compte|dossier)|ou est (?:mon compte|mon dossier|ma reclamation)|comment (?:voir|suivre|acc[eé]der [aà]|utiliser|trouver) (?:mon |ma |mes |le |la |les )?(?:compte|dossier|reclamation|plan|carte|abonnement|menu|page)|this page|cette page|where am i|what can i do|where (?:can|do) i (?:see|find|use|access)|how do i (?:see|find|use|access) (?:my |the )?(?:account|case|complaint|map|plan|page|menu)|هذا الموقع|هذه الصفحة|زر|قائمة|اين (?:اجد|حسابي|ملفي)|كيف (?:اجد|اصل))/iu;

const ROUTE_QUESTION =
  /(?:comment\s+(?:aller|rejoindre|me rendre)|itineraire|itinéraire|trajet|de\s+.+\s+(?:a|à|vers)\s+.+|from\s+.+\s+to\s+.+|مسار|رحلة)/iu;

const PROCEDURAL_COMPLAINT =
  /(?:deposer|déposer|faire|creer|créer|ouvrir)\s+(?:une\s+)?(?:reclamation|réclamation)|file a complaint|submit a complaint/iu;

const TICKET_REFERENCE = /CM-\d{4}-\d{6}/i;

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function readCurrentPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim().split("?")[0];
  if (!path.startsWith("/") || path.startsWith("//") || path.length > 200) {
    return null;
  }
  return path;
}

export function pagePath(page: SitePage, locale: Locale): string {
  return page.path.replace("{locale}", locale);
}

function currentPage(
  currentPath: string | null,
  locale: Locale
): SitePage | null {
  if (!currentPath) return null;
  const normalized = currentPath.replace(/^\/(fr|ar|en)(?=\/|$)/, "");
  if (!normalized || normalized === "/") {
    return SITE_PAGES.find((page) => page.id === "portal") ?? null;
  }
  return (
    SITE_PAGES.find((page) => {
      const suffix = page.path
        .replace(/^\/\{locale\}/, "")
        .replace(/^\/login$/, "/login");
      return suffix === normalized || (suffix && normalized === suffix);
    }) ?? null
  );
}

function matchPage(message: string): SitePage | null {
  const text = normalize(message);
  let best: { page: SitePage; score: number } | null = null;

  for (const page of SITE_PAGES) {
    let score = 0;
    for (const keyword of page.keywords) {
      if (text.includes(normalize(keyword))) score += 1;
    }
    if (score > (best?.score ?? 0)) best = { page, score };
  }

  return best?.page ?? null;
}

function linkLabel(page: SitePage, locale: Locale): string {
  if (locale === "ar") return `افتح ${page.title[locale]}`;
  if (locale === "en") return `Open ${page.title[locale]}`;
  return `Ouvrir ${page.title[locale]}`;
}

export function siteHelp(
  message: string,
  locale: Locale,
  currentPath: string | null = null
): SiteHelpResult | null {
  if (TICKET_REFERENCE.test(message)) return null;
  if (PROCEDURAL_COMPLAINT.test(message)) return null;

  const text = normalize(message);
  const siteIntent = SITE_INTENT.test(text);
  const routeQuestion = ROUTE_QUESTION.test(text);
  if (!siteIntent && !routeQuestion) return null;
  if (
    routeQuestion &&
    !/(site|page|bouton|menu|interface|ecran|écran|cliquer)/iu.test(text)
  ) {
    return null;
  }

  const page =
    currentPage(currentPath, locale) &&
    /(cette page|ici|ou suis-je|where am i|this page|هذه الصفحة)/iu.test(text)
      ? currentPage(currentPath, locale)
      : matchPage(message);

  if (!page) {
    if (!siteIntent) return null;
    const portal = SITE_PAGES.find((item) => item.id === "portal")!;
    return {
      reply:
        locale === "ar"
          ? "الموقع يجمع وسائل النقل، الحساب، الدردشة والمساعدة. اختر الصفحة التي تريدها من المنصة."
          : locale === "en"
            ? "The site brings together transport modes, your account, chat and assistance. Choose the page you need from the portal."
            : "Le site regroupe les modes de transport, votre compte, le chat et l’assistance. Choisissez la page dont vous avez besoin depuis le portail.",
      source: SITE_SOURCE[locale],
      link: {
        href: pagePath(portal, locale),
        label: linkLabel(portal, locale),
      },
      pageId: "portal",
    };
  }

  const actions = page.actions[locale].join(", ");
  const reply =
    locale === "ar"
      ? `${page.title[locale]} — ${page.description[locale]} الإجراءات: ${actions}.`
      : locale === "en"
        ? `${page.title[locale]} — ${page.description[locale]} Actions: ${actions}.`
        : `${page.title[locale]} — ${page.description[locale]} Actions : ${actions}.`;

  return {
    reply,
    source: SITE_SOURCE[locale],
    link: {
      href: pagePath(page, locale),
      label: linkLabel(page, locale),
    },
    pageId: page.id,
  };
}

function guideBody(locale: Locale): string {
  const pages = SITE_PAGES.map(
    (page) =>
      `${page.title[locale]} (${pagePath(page, locale)}) : ${page.description[locale]}`
  ).join(" ");
  if (locale === "ar") {
    return `${pages} يستطيع المساعد فتح صفحة، إرشاد المستخدم إلى الحساب، أو تحويله إلى الشكاية.`;
  }
  if (locale === "en") {
    return `${pages} The assistant can open a page, guide the user to the account, or hand off to a complaint.`;
  }
  return `${pages} L’assistant peut ouvrir une page, guider vers le compte ou passer à une réclamation.`;
}

export const siteGuideDoc = {
  id: "site-guide",
  keywords: [
    "site",
    "page",
    "navigation",
    "bouton",
    "menu",
    "compte",
    "itineraire",
    "itinéraire",
    "carte",
    "reseau",
    "réseau",
    "trafic",
    "signalement",
    "assistance",
    "chat",
    "reclamation",
    "réclamation",
    "abonnement",
    "connexion",
    "site map",
    "page help",
    "الموقع",
    "الصفحة",
    "الحساب",
    "المساعدة",
    "الشكاية",
  ],
  title: {
    fr: "Guide du site CasaMove",
    ar: "دليل موقع كازاموف",
    en: "CasaMove site guide",
  },
  body: {
    fr: guideBody("fr"),
    ar: guideBody("ar"),
    en: guideBody("en"),
  },
  source: {
    fr: "Documentation produit CasaMove",
    ar: "وثائق منتج كازاموف",
    en: "CasaMove product documentation",
  },
};
