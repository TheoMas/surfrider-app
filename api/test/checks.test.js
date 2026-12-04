// Vérifications déterministes (dates, montants, horaires).
import { test } from "node:test";
import assert from "node:assert/strict";
import { runChecks, mergeFindings } from "../src/documents/checks.js";
import { DOCUMENTS } from "../bench/cases.js";

const explications = (t) => runChecks(t).map((f) => f.explication);

test("jour de la semaine incohérent", () => {
  assert.deepEqual(explications("Réunion le mardi 7 décembre 2026."), ["Le 7 décembre 2026 est un lundi, pas un mardi."]);
  assert.deepEqual(explications("Réunion le lundi 7 décembre 2026."), []);
  assert.deepEqual(explications("Rendez-vous samedi 12/12/2026 à 10h."), []);
});

test("multiplication fausse, et le total qu'elle explique n'est pas signalé deux fois", () => {
  const f = runChecks(DOCUMENTS.find((d) => d.id === "facture").text);
  assert.equal(f.length, 2);
  assert.match(f[0].explication, /3 × 200 € = 600 €, pas 500 €\. Avec la bonne valeur, le total HT de 1\s100 € devient juste\./);
  assert.match(f[1].explication, /échéance \(10\/11\/2026\) est antérieure à la date d'émission \(20\/11\/2026\)/);
});

test("TVA et TTC", () => {
  assert.deepEqual(explications("Total HT : 100 €\nTVA 20 % : 25 €\nTotal TTC : 125 €"), ["20 % de 100 € font 20 €, pas 25 €."]);
  assert.deepEqual(explications("Total HT : 100 €\nTVA 20 % : 20 €\nTotal TTC : 130 €"), ["HT + TVA = 120 €, mais le TTC annoncé est 130 €."]);
});

test("événement : jour faux, inscriptions trop tardives, programme dans le désordre", () => {
  const e = explications(DOCUMENTS.find((d) => d.id === "evenement").text);
  assert.deepEqual(e, [
    "Le 12 décembre 2026 est un samedi, pas un mardi.",
    "Les inscriptions se terminent le 15 décembre 2026, après l'événement du 12 décembre 2026.",
    "Le programme revient en arrière : 19h45 après 20h00.",
  ]);
});

test("aucune fausse alerte sur les documents sans erreur de calcul", () => {
  for (const id of ["note-propre", "compte-rendu"]) assert.deepEqual(explications(DOCUMENTS.find((d) => d.id === id).text), [], id);
});

test("une alerte du modèle qui répète un constat calculé est retirée", () => {
  const calcul = runChecks("- 3 licences à 200 € l'unité : 500 €");
  const modele = [
    { type: "incoherence", gravite: "moyenne", extrait: "3 licences à 200 € : 500 €", explication: "Le montant devrait être de 600 €.", suggestion: "" },
    { type: "ambiguite", gravite: "faible", extrait: "licences", explication: "Type de licence non précisé.", suggestion: "" },
  ];
  const merged = mergeFindings(calcul, modele);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].verifie_par, "calcul");
  assert.equal(merged[1].type, "ambiguite");
  assert.ok(!("keys" in merged[0]));
});
