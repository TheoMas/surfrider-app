import type { Conditions } from "@/lib/api/types";
import { dateCourte, heureParis, houle as fHoule, nombre } from "@/lib/format";

const jourParis = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

/**
 * « de 14:30 », « du 3 déc. à 18:00 » : l'heure seule si c'est aujourd'hui, la date sinon. Au-delà de 2 h,
 * les données sont « dernières connues » (Open-Meteo injoignable), comme sur curl.
 */
function quand(iso: string, maintenant: Date) {
  const d = new Date(iso);
  const aujourdhui = jourParis(d) === jourParis(maintenant);
  const texte = aujourdhui ? `de ${heureParis(iso)}` : `du ${dateCourte(jourParis(d))} à ${heureParis(iso)}`;
  return { texte, vieux: maintenant.getTime() - d.getTime() > 2 * 3_600_000 };
}

/** Houle, vent et eau d'un spot (plus houle de fond, air et rafales en détail), avec l'heure des données. */
export function ConditionsSpot({ conditions, inverse = false, detail = false }: { conditions: Conditions; inverse?: boolean; detail?: boolean }) {
  const doux = inverse ? "text-white/80" : "text-texte-doux";
  if (!conditions) return <p className={`sf-small ${doux}`}>Conditions pas encore reçues.</p>;
  const { houle, houle_fond, vent, eau_c, air_c, recu_le, marine_recu_le, meteo_recu_le } = conditions;
  const maintenant = new Date();
  const cases: Array<[string, string]> = [
    ["Houle", fHoule(houle?.hauteur_m, houle?.periode_s)],
    ["Vent", vent?.vitesse_kmh != null ? `${nombre(vent.vitesse_kmh, 0)} km/h` : "—"],
    ["Eau", eau_c != null ? `${nombre(eau_c)} °C` : "—"],
  ];
  if (detail) {
    cases.push(["Houle de fond", fHoule(houle_fond?.hauteur_m, houle_fond?.periode_s)]);
    cases.push(["Air", air_c != null ? `${nombre(air_c)} °C` : "—"]);
    cases.push(["Rafales", vent?.rafales_kmh != null ? `${nombre(vent.rafales_kmh, 0)} km/h` : "—"]);
  }
  // Deux sources Open-Meteo (marine : houle, eau ; météo : vent, air) qui peuvent dater différemment.
  const marine = marine_recu_le ?? recu_le;
  const meteo = meteo_recu_le ?? recu_le;
  const lignes =
    marine === meteo
      ? [{ nom: "Conditions", ...quand(marine, maintenant) }]
      : [{ nom: "Houle et eau", ...quand(marine, maintenant) }, { nom: "Vent et air", ...quand(meteo, maintenant) }];
  return (
    <div>
      <dl className="grid grid-cols-2 gap-s3 min-[420px]:grid-cols-3">
        {cases.map(([nom, valeur]) => (
          <div key={nom}>
            <dt className={`sf-caption uppercase ${doux}`}>{nom}</dt>
            <dd className="sf-h4 tabular-nums">{valeur}</dd>
          </div>
        ))}
      </dl>
      {lignes.map((l) => (
        <p key={l.nom} className={`mt-s2 sf-micro ${doux}`}>
          {l.nom} {l.texte}
          {l.vieux && <strong> (dernières connues, Open-Meteo injoignable)</strong>}
        </p>
      ))}
    </div>
  );
}
