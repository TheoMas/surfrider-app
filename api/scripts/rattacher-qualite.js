// Rattache chaque spot de seed/spots.json au site officiel de baignade en mer le plus proche
// (CSV data.gouv.fr « Qualité des sites de baignade », classement calculé selon la directive 2006/7/CE).
//
//   node scripts/rattacher-qualite.js <chemin du CSV>
//
// Node 24, aucune dépendance. Ne garde que les sites côtiers des Pyrénées-Atlantiques (64) et des
// Landes (40), hors lacs marins. Parmi les sites à 3 km ou moins, celui dont le nom correspond au spot
// (« Les Estagnots » ↔ « ESTAGNOTS », « Erretegia » ↔ « ERRETEGUIA ») passe avant le plus proche, car les
// coordonnées des spots sont approximatives. Un spot sans site officiel à 3 km ou moins reçoit null.
// Réécrit seed/spots.json avec site_officiel et qualite_officielle ; le reste du fichier est conservé.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SPOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "seed", "spots.json");
const DEPARTEMENTS = new Set(["64", "40"]);
const DISTANCE_MAX_KM = 3;
// Valeurs exactes attendues par le web (lib/api/types.ts) ; « Non classé » → null.
const QUALITES = { excellent: "excellente", bon: "bonne", suffisant: "suffisante", insuffisant: "insuffisante" };

const csvPath = process.argv[2];
if (!csvPath) {
  console.error("Usage : node scripts/rattacher-qualite.js <chemin du CSV>");
  process.exit(1);
}

/** Découpe une ligne CSV (guillemets doublés gérés). */
function cellules(ligne, sep) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < ligne.length; i++) {
    const c = ligne[i];
    if (q) {
      if (c === '"' && ligne[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function haversineKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Nom comparable : sans accents, sans articles, minuscules. */
const cle = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ")
  .split(" ").filter((m) => m && !["l", "la", "le", "les", "d", "de", "du", "des", "plage"].includes(m)).join(" ");

function levenshtein(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prec = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prec + (a[i - 1] === b[j - 1] ? 0 : 1));
      prec = tmp;
    }
  }
  return d[b.length];
}

/** Le nom officiel désigne-t-il le spot ? Inclusion, ou à 2 lettres près pour un nom d'au moins 6 lettres. */
function memeNom(spot, site) {
  const a = cle(spot), b = cle(site);
  if (!a || !b) return false;
  return b.includes(a) || a.includes(b) || (a.length >= 6 && levenshtein(a, b) <= 2);
}

const PETITS_MOTS = new Set(["de", "du", "des", "la", "le", "les", "et", "aux", "au", "sur"]);
/** « LES SABLES D'OR » → « Les Sables d'Or » (le nom officiel est en capitales). */
function joli(nom) {
  return nom.toLowerCase().split(/(\s+|-|\(|\))/).map((m, i) => {
    if (!/\p{L}/u.test(m)) return m;
    if (i > 0 && PETITS_MOTS.has(m)) return m;
    const elision = m.match(/^([ld])'(.+)$/);
    if (elision) return (i === 0 ? elision[1].toUpperCase() : elision[1]) + "'" + elision[2][0].toUpperCase() + elision[2].slice(1);
    return m[0].toUpperCase() + m.slice(1);
  }).join("");
}

const brut = fs.readFileSync(csvPath, "utf8").replace(/^﻿/, "");
const lignes = brut.split(/\r?\n/).filter((l) => l.trim());
const sep = lignes[0].includes(";") ? ";" : ",";
const entete = cellules(lignes[0], sep);
const col = (nom) => {
  const i = entete.indexOf(nom);
  if (i < 0) throw new Error(`Colonne « ${nom} » absente du CSV.`);
  return i;
};
const C = {
  commune: col("libelle_geographique"), dep: col("departement"), nom: col("nom_site"),
  lat: col("latitude"), lon: col("longitude"), type: col("type_eau_norm"), qualite: col("qualite"),
};

const sites = [];
for (const l of lignes.slice(1)) {
  const c = cellules(l, sep);
  if (!DEPARTEMENTS.has(c[C.dep]?.trim().padStart(2, "0"))) continue;
  if (c[C.type]?.trim().toUpperCase() !== "COTIERE") continue;
  if (/LAC MARIN/i.test(c[C.nom])) continue; // lagunes : pas la mer
  const lat = Number(c[C.lat]), lon = Number(c[C.lon]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  const q = c[C.qualite]?.trim().toLowerCase();
  sites.push({
    nom: `${joli(c[C.nom].trim())} (${c[C.commune].trim()})`,
    nomOfficiel: c[C.nom].trim(),
    lat, lon,
    qualite: Object.hasOwn(QUALITES, q) ? QUALITES[q] : null,
  });
}
if (!sites.length) throw new Error("Aucun site côtier des départements 64 et 40 dans ce CSV.");

const seed = JSON.parse(fs.readFileSync(SPOTS, "utf8"));
let rattaches = 0;
for (const spot of seed.spots) {
  let best = null, dBest = Infinity, parNom = false;
  for (const s of sites) {
    const d = haversineKm(spot, s);
    const nomOk = d <= DISTANCE_MAX_KM && memeNom(spot.nom, s.nomOfficiel);
    if ((nomOk && !parNom) || (nomOk === parNom && d < dBest)) { dBest = d; best = s; parNom = nomOk; }
  }
  if (best && dBest <= DISTANCE_MAX_KM) {
    spot.site_officiel = best.nom;
    spot.qualite_officielle = best.qualite;
    rattaches++;
  } else {
    spot.site_officiel = null;
    spot.qualite_officielle = null;
  }
  console.log(`${spot.id.padEnd(30)} ${dBest.toFixed(2).padStart(6)} km  ${spot.site_officiel ?? "—"}  ${spot.qualite_officielle ?? "—"}${parNom ? "  (par le nom)" : ""}`);
}

// Même mise en forme que le fichier d'origine : un spot par ligne.
const corps = seed.spots.map((s) => "    " + JSON.stringify(s).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/^\{/, "{ ").replace(/\}$/, " }"));
const { spots: _ignore, ...reste } = seed;
const tete = Object.entries(reste).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n");
fs.writeFileSync(SPOTS, `{\n${tete}\n  "spots": [\n${corps.join(",\n")}\n  ]\n}\n`);
console.log(`\n${rattaches}/${seed.spots.length} spots rattachés à un site officiel (${sites.length} sites en mer retenus).`);
