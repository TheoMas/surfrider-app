import type { Conditions } from "@/lib/api/types";

/** Houle, vent et eau d'un spot, avec l'heure des données (le cache peut avoir quelques heures). */
export function ConditionsSpot({ conditions }: { conditions: Conditions }) {
  if (!conditions) return <p className="text-sm text-texte-doux">Conditions pas encore reçues.</p>;
  const { houle, vent, eau_c, recu_le } = conditions;
  const heure = new Date(recu_le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
  return (
    <dl className="grid grid-cols-3 gap-2 text-sm">
      <div>
        <dt className="text-texte-doux">Houle</dt>
        <dd>{houle?.hauteur_m != null ? `${houle.hauteur_m} m · ${houle.periode_s ?? "?"} s` : "—"}</dd>
      </div>
      <div>
        <dt className="text-texte-doux">Vent</dt>
        <dd>{vent?.vitesse_kmh != null ? `${vent.vitesse_kmh} km/h` : "—"}</dd>
      </div>
      <div>
        <dt className="text-texte-doux">Eau</dt>
        <dd>{eau_c != null ? `${eau_c} °C` : "—"}</dd>
      </div>
      <p className="col-span-3 text-xs text-texte-doux">Conditions de {heure}</p>
    </dl>
  );
}
