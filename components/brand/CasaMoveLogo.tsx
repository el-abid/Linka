/** Logo CasaMove, de la même famille que Linka (arche blanche, ligne, tarbouch). */
export function CasaMoveLogo({ tone = "color" }: { tone?: "color" | "light" }) {
  return (
    <picture>
      {/* Menu complet sur écran étroit : seule l'icône tient à côté */}
      {tone === "color" ? (
        <source
          media="(min-width: 1181px) and (max-width: 1279px)"
          srcSet="/brand/casamove-mark.svg"
          width={96}
          height={96}
        />
      ) : null}
      <img
        className="casamove-logo"
        src={
          tone === "light"
            ? "/brand/casamove-logo-white.svg"
            : "/brand/casamove-logo.svg"
        }
        width={531}
        height={104}
        alt="CasaMove"
      />
    </picture>
  );
}
