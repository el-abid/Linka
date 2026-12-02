/** Logo Casabus (proposition pour le projet), de la même famille que Linka. */
export function CasabusLogo({ tone = "color" }: { tone?: "color" | "light" }) {
  return (
    <img
      className="casamove-logo"
      src={
        tone === "light"
          ? "/brand/casabus-logo-white.svg"
          : "/brand/casabus-logo.svg"
      }
      width={450}
      height={104}
      alt="Casabus"
    />
  );
}
