/**
 * Logo Linka : images extraites de la planche de marque validée.
 * "color" est posé sur blanc, "light" sur bleu Majorelle (#1f3a93).
 */
const assets = {
  color: { src: "/brand/linka-logo.png", width: 649, height: 236 },
  light: { src: "/brand/linka-wordmark-white.png", width: 219, height: 100 },
} as const;

export function LinkaLogo({ tone = "color" }: { tone?: "color" | "light" }) {
  return (
    <img
      className={`linka-logo linka-logo--${tone}`}
      alt="Linka"
      {...assets[tone]}
    />
  );
}

const ARCH = "M18 91V46C18 28 30 21 44 12.2L48 6L52 12.2C66 21 78 28 78 46V91Z";

const STARS: [number, number][] = [
  [48, 21.2],
  [41, 29.2],
  [55, 29.2],
  [33, 38.2],
  [63, 38.2],
  [26, 68.2],
  [70, 68.2],
  [26, 80.2],
  [70, 80.2],
];

const LOBES: [number, number][] = [
  [33.4, 51.7],
  [36.1, 45.8],
  [41.5, 41.7],
  [48, 40],
  [54.5, 41.7],
  [59.9, 45.8],
  [62.6, 51.7],
];

function Opening() {
  return (
    <>
      <path d="M31.5 91V53L36.1 45.8L41.5 41.7L48 40L54.5 41.7L59.9 45.8L64.5 53V91Z" />
      {LOBES.map(([cx, cy]) => (
        <circle key={cx} cx={cx} cy={cy} r="3.6" />
      ))}
    </>
  );
}

/** Silhouette de l'arche seule, colorée par `currentColor`. */
export function ArchShape({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="18 6 60 85" aria-hidden="true">
      <path d={ARCH} fill="currentColor" />
    </svg>
  );
}

/** Arche et tram du logo, vectorisés d'après les mesures de la planche. */
export function LinkaArch({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="18 5.5 60 85.5" aria-hidden="true">
      <path d={ARCH} fill="#e3b76a" />
      <path
        d="M22 91V46C22 31 32 25 45 16.2L48 11.7L51 16.2C64 25 74 31 74 46V91"
        fill="none"
        stroke="#c9934a"
      />
      {STARS.map(([x, y]) => (
        <g key={`${x}-${y}`} transform={`translate(${x} ${y})`} fill="#b9783a">
          <rect x="-1.7" y="-1.7" width="3.4" height="3.4" />
          <rect
            x="-1.7"
            y="-1.7"
            width="3.4"
            height="3.4"
            transform="rotate(45)"
          />
        </g>
      ))}
      <g fill="#c9934a" stroke="#c9934a" strokeWidth="1.8">
        <Opening />
      </g>
      <g fill="#142766">
        <Opening />
      </g>
      <path
        d="M42.6 79L39.5 88.8M53.4 79L56.5 88.8"
        stroke="#f2b233"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M44 43.2H52M48 43.2V49"
        stroke="#fbf7f0"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect x="38" y="48" width="20" height="30" rx="6" fill="#fbf7f0" />
      <rect x="40.5" y="51.7" width="15" height="9" rx="2.5" fill="#1a1a2e" />
      <rect x="38" y="68.2" width="20" height="2.5" fill="#c1272d" />
      <circle cx="42.5" cy="74.2" r="1.8" fill="#f2b233" />
      <circle cx="53.5" cy="74.2" r="1.8" fill="#f2b233" />
    </svg>
  );
}
