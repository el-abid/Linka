import type { Locale } from "./dictionary";

const labels = {
  unavailable: [
    "Les données de circulation CasaMove sont indisponibles. Je ne peux pas vérifier l’état actuel du réseau. Réessayez dans un instant.",
    "بيانات السير غير متاحة حاليًا في CasaMove. حاول مجددًا بعد قليل.",
    "CasaMove service information is unavailable. I cannot verify current conditions. Try again shortly.",
  ],
  noIncidents: [
    "Aucune perturbation publique correspondante n’est enregistrée dans CasaMove. Le trafic réel n’est pas vérifié par CasaMove.",
    "لا توجد اضطرابات عامة مطابقة مسجلة في CasaMove. حالة السير الفعلية غير مؤكدة.",
    "CasaMove has no matching public disruption records. Actual service status is unverified.",
  ],
  noIncidentDetail: [
    "Aucun incident public ne correspond à cet identifiant.",
    "لا يوجد اضطراب عام يطابق هذا الرقم.",
    "No public incident matches that reference.",
  ],
  unknownLine: [
    "La ligne demandée ne figure pas dans le réseau suivi par la tour de contrôle CasaMove.",
    "الخط المطلوب غير موجود في الشبكة التي يتابعها مركز مراقبة CasaMove.",
    "The requested line is outside the network monitored by the CasaMove Control Tower.",
  ],
  simulation: ["Simulation CasaMove", "محاكاة CasaMove", "CasaMove simulation"],
  detour: [
    "L’itinéraire proposé évite la fermeture enregistrée.",
    "المسار المقترح يتجنب الإغلاق المسجل.",
    "The suggested route avoids the recorded closure.",
  ],
  denied: [
    "Je peux consulter les perturbations et proposer un trajet. Toute modification d’un incident exige une action autorisée dans la tour de contrôle.",
    "يمكنني الاطلاع على الاضطرابات واقتراح مسار. تعديل الاضطرابات يتم بإجراء مخوّل في مركز المراقبة.",
    "I can look up disruptions and suggest routes. Changing an incident requires an authorised action in the Control Tower.",
  ],
  from: [
    "Quelle est votre station de départ ?",
    "ما هي محطة الانطلاق؟",
    "Which station are you leaving from?",
  ],
  to: [
    "Quelle est votre station d’arrivée ?",
    "ما هي محطة الوصول؟",
    "Which station are you travelling to?",
  ],
  choose: [
    "Indiquez le nom exact d’une station parmi les suggestions.",
    "حدّد اسم المحطة بدقة من الاقتراحات.",
    "Please give the exact station name from the suggestions.",
  ],
  route: ["Itinéraire calculé", "المسار المحسوب", "Calculated journey"],
  routeSource: [
    "Réseau de référence CasaMove",
    "شبكة CasaMove المرجعية",
    "CasaMove reference network",
  ],
  alternatives: [
    "Voir les alternatives",
    "عرض البدائل",
    "Compare alternatives",
  ],
  itinerary: ["Ouvrir l’itinéraire", "افتح المسار", "Open itinerary"],
  map: ["Voir le plan", "عرض المخطط", "Open map"],
  companion: [
    "Ouvrir le compagnon",
    "افتح رفيق الرحلة",
    "Open Travel Companion",
  ],
  save: ["Enregistrer le trajet", "احفظ المسار", "Save journey"],
  saved: ["Trajet enregistré.", "تم حفظ المسار.", "Journey saved."],
  signIn: [
    "Connectez-vous pour enregistrer ce trajet.",
    "سجّل الدخول لحفظ هذا المسار.",
    "Sign in to save this journey.",
  ],
  saveFailed: [
    "Le trajet n’a pas pu être enregistré.",
    "تعذّر حفظ المسار.",
    "The journey could not be saved.",
  ],
  active: ["Active", "نشط", "Active"],
  resolved: ["Résolue", "تم الحل", "Resolved"],
  expired: ["Expirée", "منتهي", "Expired"],
  updated: ["Mis à jour", "آخر تحديث", "Updated"],
  started: ["Début", "البداية", "Started"],
  unverified: [
    "Donnée de simulation CasaMove. Service réel non vérifié.",
    "بيانات محاكاة CasaMove. حالة السير الفعلية غير مؤكدة.",
    "CasaMove simulation data. Actual service status is unverified.",
  ],
  expectedEnd: [
    "Fin de simulation prévue",
    "نهاية المحاكاة المتوقعة",
    "Expected simulation end",
  ],
  unknown: ["inconnue", "غير معروفة", "unknown"],
  notice: ["Alerte de mobilité", "تنبيه التنقّل", "Mobility alert"],
  affectedSaved: [
    "Trajet enregistré concerné",
    "مسار محفوظ متأثر",
    "Affected saved journey",
  ],
  affectedActive: [
    "Trajet en cours concerné",
    "الرحلة الحالية متأثرة",
    "Affected active journey",
  ],
  affectedFavourite: [
    "Station favorite concernée",
    "محطة مفضلة متأثرة",
    "Affected favourite station",
  ],
  resolvedNotice: [
    "Perturbation résolue",
    "انتهى الاضطراب",
    "Disruption resolved",
  ],
  inspect: ["Voir l’incident", "عرض الاضطراب", "View incident"],
  reroute: [
    "Calculer un autre trajet",
    "احسب مسارًا بديلًا",
    "Calculate an alternative",
  ],
  acknowledge: ["Marquer comme lu", "تحديد كمقروء", "Mark as read"],
} as const;

const index = { fr: 0, ar: 1, en: 2 } as const;
export function connectedText(locale: Locale, key: keyof typeof labels) {
  return labels[key][index[locale]];
}
