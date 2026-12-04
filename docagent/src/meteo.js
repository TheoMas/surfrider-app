// Conditions des spots (Open-Meteo) : une tâche de fond toutes les 30 min, UN appel groupé pour tous les spots
// sur chacune des deux API (Marine : houle, eau, marée ; Forecast : vent, air). Le résultat va dans
// conditions_cache : les écrans web, curl et MCP ne lisent que ce cache, jamais l'API. Aucun visiteur
// n'attend Open-Meteo ; en cas de panne, on sert les dernières conditions avec leur heure.
// Attribution obligatoire (CC BY 4.0) : « Données météo : Open-Meteo.com ».

export const ATTRIBUTION = "Données météo : Open-Meteo.com";
const MARINE = "https://marine-api.open-meteo.com/v1/marine";
const FORECAST = "https://api.open-meteo.com/v1/forecast";
const VARS_MARINE = ["wave_height", "wave_period", "wave_direction", "swell_wave_height", "swell_wave_period",
  "swell_wave_direction", "sea_surface_temperature", "sea_level_height_msl"];
const VARS_FORECAST = ["wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "temperature_2m", "weather_code"];
const PERIODE_MS = 30 * 60_000;
const DELAI_MS = 15_000;

const arrondi = (v, n = 1) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10 ** n) / 10 ** n : null);

/** URL d'un appel groupé : latitudes et longitudes séparées par des virgules, dans l'ordre des spots. */
export function urlGroupee(base, spots, params) {
  const q = new URLSearchParams({
    latitude: spots.map((s) => s.lat).join(","),
    longitude: spots.map((s) => s.lon).join(","),
    timezone: "Europe/Paris",
    ...params,
  });
  return `${base}?${q}`;
}

async function appel(url, fetchFn) {
  const r = await fetchFn(url, { signal: AbortSignal.timeout(DELAI_MS), headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json();
  return Array.isArray(j) ? j : [j]; // un seul spot : objet seul au lieu d'un tableau
}

/**
 * Prochaine pleine mer et prochaine basse mer (heure locale « HH:MM »), lues sur les sommets et creux
 * de sea_level_height_msl horaire. Indicatif : Open-Meteo précise que ce n'est pas pour la navigation.
 */
export function marees(hourly, maintenant) {
  const t = hourly?.time ?? [], h = hourly?.sea_level_height_msl ?? [];
  let pleine = null, basse = null;
  for (let i = 1; i < h.length - 1 && !(pleine && basse); i++) {
    if (t[i] < maintenant || h[i] == null || h[i - 1] == null || h[i + 1] == null) continue;
    if (!pleine && h[i] >= h[i - 1] && h[i] > h[i + 1]) pleine = t[i].slice(11, 16);
    if (!basse && h[i] <= h[i - 1] && h[i] < h[i + 1]) basse = t[i].slice(11, 16);
  }
  return { pleine_mer: pleine, basse_mer: basse };
}

/** Données d'un spot à partir des deux réponses (l'une ou l'autre peut manquer). */
export function conditionsSpot(marine, meteo) {
  const out = {};
  const m = marine?.current;
  if (m) {
    out.heure = m.time;
    out.houle = { hauteur_m: arrondi(m.wave_height), periode_s: arrondi(m.wave_period, 0), direction_deg: arrondi(m.wave_direction, 0) };
    out.houle_fond = { hauteur_m: arrondi(m.swell_wave_height), periode_s: arrondi(m.swell_wave_period, 0), direction_deg: arrondi(m.swell_wave_direction, 0) };
    out.eau_c = arrondi(m.sea_surface_temperature);
    out.maree = marees(marine.hourly, m.time);
  }
  const f = meteo?.current;
  if (f) {
    out.heure ??= f.time;
    out.vent = { vitesse_kmh: arrondi(f.wind_speed_10m, 0), rafales_kmh: arrondi(f.wind_gusts_10m, 0), direction_deg: arrondi(f.wind_direction_10m, 0) };
    out.air_c = arrondi(f.temperature_2m);
    out.code_meteo = f.weather_code ?? null;
  }
  return out;
}

/**
 * Rafraîchit le cache de tous les spots. Si une API répond et pas l'autre, on garde l'ancienne part de
 * l'autre (houle d'il y a 30 min plutôt que rien). Si aucune ne répond, le cache n'est pas touché.
 * Chaque part a son heure de réception : marine_recu_le (houle, eau, marée) et meteo_recu_le (vent, air),
 * dans les données du cache. recu_le (colonne) = la plus ancienne des deux : une houle restée vieille
 * pendant que le vent se rafraîchit ne paraît jamais fraîche.
 * Renvoie le nombre de spots mis à jour.
 */
export async function rafraichirConditions(db, { fetchFn = globalThis.fetch, maintenant = new Date() } = {}) {
  const spots = db.db.prepare("SELECT id, lat, lon FROM spots ORDER BY id").all();
  if (!spots.length) return 0;
  const [marine, meteo] = await Promise.allSettled([
    appel(urlGroupee(MARINE, spots, { current: VARS_MARINE.join(","), hourly: "sea_level_height_msl", forecast_days: "2" }), fetchFn),
    appel(urlGroupee(FORECAST, spots, { current: VARS_FORECAST.join(",") }), fetchFn),
  ]);
  for (const r of [marine, meteo]) if (r.status === "rejected") console.error("[docagent] Open-Meteo :", r.reason?.message ?? r.reason);
  if (marine.status === "rejected" && meteo.status === "rejected") return 0;

  const lire = db.db.prepare("SELECT donnees, recu_le FROM conditions_cache WHERE spot_id = ?");
  const ecrire = db.db.prepare(`INSERT INTO conditions_cache (spot_id, donnees, recu_le) VALUES (?, ?, ?)
    ON CONFLICT(spot_id) DO UPDATE SET donnees = excluded.donnees, recu_le = excluded.recu_le`);
  const recu = maintenant.toISOString();
  let n = 0;
  spots.forEach((s, i) => {
    const neuf = conditionsSpot(marine.value?.[i], meteo.value?.[i]);
    if (!Object.keys(neuf).length) return;
    if (marine.value?.[i]?.current) neuf.marine_recu_le = recu;
    if (meteo.value?.[i]?.current) neuf.meteo_recu_le = recu;
    const ligne = lire.get(s.id);
    let ancien = {};
    try { ancien = JSON.parse(ligne?.donnees ?? "{}"); } catch { /* cache illisible : on repart de zéro */ }
    // Cache écrit avant les heures par source : sa part non rafraîchie date de l'ancien recu_le.
    if (ligne?.recu_le && !ancien.marine_recu_le && ancien.houle) ancien.marine_recu_le = ligne.recu_le;
    if (ligne?.recu_le && !ancien.meteo_recu_le && ancien.vent) ancien.meteo_recu_le = ligne.recu_le;
    const donnees = { ...ancien, ...neuf };
    const heures = [donnees.marine_recu_le, donnees.meteo_recu_le].filter(Boolean).sort();
    ecrire.run(s.id, JSON.stringify(donnees), heures[0] ?? recu);
    n++;
  });
  return n;
}

/** Tâche de fond : un premier passage tout de suite, puis toutes les 30 min. DOCAGENT_METEO=0 la coupe. */
export function demarrerConditions(db, { periodeMs = PERIODE_MS } = {}) {
  if (process.env.DOCAGENT_METEO === "0") return null;
  const tour = () => rafraichirConditions(db)
    .then((n) => n && process.env.DOCAGENT_QUIET !== "1" && console.log(`Open-Meteo : conditions de ${n} spots mises à jour`))
    .catch((e) => console.error("[docagent] Open-Meteo :", e.message));
  tour();
  const t = setInterval(tour, periodeMs);
  t.unref();
  return t;
}
