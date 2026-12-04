import type { Conditions } from "@/lib/api/types";

/** Houle, vent et eau d'un spot, avec l'heure des données (le cache peut avoir un peu de retard). */
export function ConditionsSpot({ conditions, inverse = false }: { conditions: Conditions; inverse?: boolean }) {
  const doux = inverse ? "text-white/80" : "text-navy/70";
  if (!conditions) return <p className={`sf-small ${doux}`}>Conditions pas encore reçues.</p>;
  const { houle, vent, eau_c, recu_le } = conditions;
  const heure = new Date(recu_le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
  const cases: Array<[string, string]> = [
    ["Houle", houle?.hauteur_m != null ? `${houle.hauteur_m} m · ${houle.periode_s ?? "?"} s` : "—"],
    ["Vent", vent?.vitesse_kmh != null ? `${vent.vitesse_kmh} km/h` : "—"],
    ["Eau", eau_c != null ? `${eau_c} °C` : "—"],
  ];
  return (
    <div>
      <dl className="grid grid-cols-3 gap-s3">
        {cases.map(([nom, valeur]) => (
          <div key={nom}>
            <dt className={`sf-caption uppercase ${doux}`}>{nom}</dt>
            <dd className="sf-h4">{valeur}</dd>
          </div>
        ))}
      </dl>
      <p className={`mt-s2 sf-micro ${doux}`}>Conditions de {heure}</p>
    </div>
  );
}
