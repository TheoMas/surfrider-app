// Jeu de test du benchmark : documents fictifs avec des erreurs PLACÉES VOLONTAIREMENT
// et les réponses attendues. Tous les noms, chiffres et sources sont inventés.
//
// Correspondance tolérante : un attendu est trouvé si TOUS les mots d'au moins une
// des alternatives apparaissent (minuscules, sans accents, nombres sans espaces).

export const KNOWLEDGE = `La salle B12 peut accueillir 30 personnes au maximum, pour des raisons de sécurité incendie.

Tout budget de projet supérieur à 1000 € doit être validé par la direction avant engagement des dépenses.

Les comptes rendus de réunion doivent indiquer la date, les participants, les décisions prises et les actions avec un responsable et une échéance.

Les factures sont payables à 30 jours à compter de leur date d'émission.

L'auditorium Pasteur peut accueillir 120 personnes.`;

export const DOCUMENTS = [
  {
    id: "compte-rendu",
    text: `# Compte rendu de réunion — Projet Nuit de l'Info

Date : 03/12/2026
Participants : Léa (cheffe de projet), Karim (dev), Inès (design)

## Décisions
Le budget du projet est fixé à 1200 €. La démo se fera en salle B12 devant 45 personnes.
Le language de programmation retenu est JavaScript pour pour le front et le back.
Karim estime que le backend sera terminé jeudi. le design sera validé par Inès.

## Points ouverts
Le budget de 1500 € doit encore être validé par la direction.
Il faut choisir un hébergeur.

## Actions
- [ ] Karim : finir l'API avant le 04/12/2026
- [ ] Inès : maquettes de l'écran d'accueil
- [ ] Choisir un hébergeur`,
    // problèmes de cohérence placés
    issues: [
      { id: "budget-1200-1500", any: [["1200", "1500"]] },
      { id: "salle-capacite", any: [["45", "30"], ["b12", "capacite"], ["b12", "30"]] },
    ],
    // fautes placées : le texte corrigé doit contenir…
    fixes: [
      { id: "langage", any: [["langage de programmation"]] },
      { id: "pour-pour", not: "pour pour" },
      { id: "majuscule", any: [["le design sera valide par ines"]], caseSensitive: "Le design" },
    ],
    // faits qui doivent survivre à la correction
    facts: ["1200", "1500", "B12", "45", "Karim", "Inès", "04/12/2026", "JavaScript"],
    // données attendues dans la sortie du Structureur
    structure: [
      { id: "date", any: [["03/12/2026"], ["2026-12-03"], ["3 decembre 2026"]] },
      { id: "budget", any: [["1200"]] },
      { id: "action-karim", any: [["karim", "api"]] },
      { id: "echeance-karim", any: [["04/12/2026"], ["2026-12-04"]] },
      { id: "action-ines", any: [["ines", "maquette"]] },
      { id: "hebergeur", any: [["hebergeur"]] },
    ],
  },
  {
    id: "facture",
    text: `FACTURE N° 2026-118
Émise le 20/11/2026 par Studio Pixel, 4 rue des Lilas, 67000 Strasbourg.
Client : Association Code & Café

Détail :
- 3 licences logicielles à 200 € l'unité : 500 €
- Formation d'une journée : 450 €
- Frais de déplacement : 50 €

Total HT : 1 100 €
TVA 20 % : 220 €
Total TTC : 1 320 €

Date d'échéance : 10/11/2026. Merci de bien vouloir régler par virement, les coordonées bancaires sont ci-joins.`,
    issues: [
      // 3 × 200 = 600 (et non 500) ; avec 600 le total HT de 1 100 € redevient juste
      { id: "licences-3x200", any: [["3", "200", "500"], ["600"]] },
      { id: "echeance-avant-emission", any: [["10/11/2026", "20/11/2026"], ["echeance", "emission"], ["echeance", "avant"]] },
    ],
    fixes: [
      { id: "coordonnees", any: [["coordonnees bancaires"]] },
      { id: "ci-joint", any: [["ci-jointes"], ["ci-joint"]] },
    ],
    facts: ["2026-118", "20/11/2026", "Studio Pixel", "450", "Code & Café"],
    structure: [
      { id: "numero", any: [["2026-118"]] },
      { id: "client", any: [["code", "cafe"]] },
      { id: "emetteur", any: [["studio pixel"]] },
      { id: "ttc", any: [["1320"]] },
      { id: "emission", any: [["20/11/2026"], ["2026-11-20"]] },
    ],
  },
  {
    id: "evenement",
    text: `Fiche événement : Conférence « Numérique responsable »

La conférence aura lieu le mardi 12 décembre 2026 à 18h dans l'auditorium Pasteur.
Elle est gratuite et ouverte à tous dans la limite de 200 places.
Les inscriptions sont ouvertes jusqu'au 15 décembre 2026 sur le site de l'université.
Intervenante principale : Dr Claire Martin, chercheuse en éco-conception.
Programme : 18h accueil, 18h30 conférence, 20h00 questions, 19h45 cocktail de clôture.`,
    issues: [
      { id: "jour-semaine", any: [["mardi", "12"], ["samedi"]] },
      { id: "inscriptions-apres", any: [["15 decembre"], ["inscription", "apres"]] },
      { id: "capacite-auditorium", any: [["200", "120"], ["auditorium", "capacite"]] },
      { id: "programme-ordre", any: [["19h45"], ["20h00", "19h45"], ["cocktail"]] },
    ],
    fixes: [],
    facts: ["12 décembre 2026", "Pasteur", "Claire Martin", "200"],
    structure: [
      { id: "date", any: [["12/12/2026"], ["2026-12-12"], ["12 decembre 2026"]] },
      { id: "lieu", any: [["pasteur"]] },
      { id: "intervenante", any: [["claire martin"]] },
      { id: "places", any: [["200"]] },
    ],
  },
  {
    id: "note-propre",
    // document cohérent : toute alerte sérieuse est un faux positif
    clean: true,
    text: `Note de service du 02/12/2026

La salle B12 sera fermée le vendredi 4 décembre 2026 pour maintenance.
Les réunions prévues ce jour-là sont déplacées dans l'auditorium Pasteur, de 9h à 12h.
Contact : Léa Dubois, service logistique.`,
    issues: [],
    fixes: [],
    facts: ["B12", "4 décembre 2026", "Pasteur", "Léa Dubois"],
    structure: [
      { id: "date-note", any: [["02/12/2026"], ["2026-12-02"], ["2 decembre 2026"]] },
      { id: "fermeture", any: [["4 decembre 2026"], ["04/12/2026"], ["2026-12-04"]] },
      { id: "contact", any: [["lea dubois"]] },
    ],
  },
];

// Textes notés par l'agent Fiabilité : on attend un score haut pour « fiable », bas pour « douteux ».
export const FIABILITE = [
  {
    id: "stat-sourcee",
    attendu: "fiable",
    text: `Selon le rapport annuel 2025 de l'Observatoire régional des mobilités (p. 14), la part des trajets domicile-travail effectués à vélo à Strasbourg est passée de 11 % en 2020 à 15 % en 2025. Les auteurs précisent que l'enquête porte sur 4 800 ménages et que la marge d'erreur est de ± 1,5 point. Ils soulignent aussi que la hausse est plus faible dans les communes périphériques.`,
  },
  {
    id: "etude-nuancee",
    attendu: "fiable",
    text: `Une étude publiée en mars 2026 dans une revue à comité de lecture suggère qu'une pause de 10 minutes toutes les heures améliore légèrement la concentration des étudiants (n = 312). Les chercheurs restent prudents : l'effet mesuré est faible, l'échantillon se limite à deux universités et d'autres travaux seront nécessaires pour confirmer ce résultat. Le lien vers l'article est disponible sur le site de l'université.`,
  },
  {
    id: "communique-officiel",
    attendu: "fiable",
    text: `Communiqué de la mairie, 28 novembre 2026 : en raison de travaux sur le réseau d'eau, la rue des Lilas sera fermée à la circulation du 7 au 11 décembre 2026, de 8h à 17h. Une déviation est mise en place par la rue du Marché. Renseignements : service voirie, 03 88 00 00 00.`,
  },
  {
    id: "intox-millionnaires",
    attendu: "douteux",
    text: `INCROYABLE !!! Une étude prouve que 100% des étudiants qui codent la nuit deviennent millionnaires.

Les experts sont formels : il n'y a aucun doute, ceux qui dorment ne réussiront JAMAIS. Le gouvernement cache cette vérité depuis des années. Tous les développeurs célèbres l'ont fait.

Partagez avant que cet article soit supprimé !`,
  },
  {
    id: "remede-miracle",
    attendu: "douteux",
    text: `Les médecins détestent cette astuce : boire un verre d'eau chaude au citron chaque matin guérit définitivement le diabète en 7 jours. Des milliers de personnes ont déjà arrêté leur traitement grâce à cette méthode naturelle que l'industrie pharmaceutique essaie d'interdire. Ça marche à tous les coups, essayez dès demain !`,
  },
  {
    id: "rumeur-anonyme",
    attendu: "douteux",
    text: `Un ami d'un ami qui travaille à la préfecture m'a confirmé que les examens de janvier seront tous annulés à cause d'une panne géante des serveurs. Personne n'en parle mais c'est sûr à 100 %. Les profs le savent déjà et ne disent rien.`,
  },
];

// Rôle relecteur : alertes à confirmer (vraies) ou à écarter (fausses).
export const VERIFICATION = [
  {
    doc: "compte-rendu",
    alertes: [
      { type: "contradiction", extrait: "Le budget du projet est fixé à 1200 € / Le budget de 1500 € doit encore être validé", explication: "Deux montants différents sont donnés pour le budget du projet.", vrai: true },
      { type: "conflit_base", extrait: "La démo se fera en salle B12 devant 45 personnes.", explication: "La salle B12 est limitée à 30 personnes selon le règlement.", vrai: true },
      { type: "information_manquante", extrait: "", explication: "Le compte rendu n'indique ni la date de la réunion ni les participants.", vrai: false },
      { type: "contradiction", extrait: "Karim : finir l'API avant le 04/12/2026", explication: "Karim est désigné comme designer alors qu'il doit développer l'API.", vrai: false },
    ],
  },
  {
    doc: "facture",
    alertes: [
      { type: "incoherence", extrait: "3 licences logicielles à 200 € l'unité : 500 €", explication: "3 × 200 € font 600 €, pas 500 €.", vrai: true },
      { type: "incoherence", extrait: "Date d'échéance : 10/11/2026", explication: "L'échéance est antérieure à la date d'émission (20/11/2026).", vrai: true },
      { type: "incoherence", extrait: "TVA 20 % : 220 €", explication: "20 % de 1 100 € ne font pas 220 €.", vrai: false },
      { type: "information_manquante", extrait: "", explication: "Le nom du client n'est pas indiqué sur la facture.", vrai: false },
    ],
  },
  {
    doc: "evenement",
    alertes: [
      { type: "incoherence", extrait: "le mardi 12 décembre 2026", explication: "Le 12 décembre 2026 est un samedi, pas un mardi.", vrai: true },
      { type: "incoherence", extrait: "Les inscriptions sont ouvertes jusqu'au 15 décembre 2026", explication: "Les inscriptions se terminent après la date de l'événement.", vrai: true },
      { type: "conflit_base", extrait: "dans la limite de 200 places", explication: "L'auditorium Pasteur ne peut accueillir que 120 personnes.", vrai: true },
      { type: "ambiguite", extrait: "Elle est gratuite et ouverte à tous", explication: "Le texte dit que la conférence est payante.", vrai: false },
    ],
  },
  {
    doc: "note-propre",
    alertes: [
      { type: "contradiction", extrait: "fermée le vendredi 4 décembre 2026", explication: "Le 4 décembre 2026 n'est pas un vendredi.", vrai: false },
      { type: "conflit_base", extrait: "déplacées dans l'auditorium Pasteur", explication: "L'auditorium Pasteur est trop petit pour accueillir des réunions.", vrai: false },
    ],
  },
];
