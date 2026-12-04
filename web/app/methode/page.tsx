import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Méthode",
  description: "Ce que l'appli collecte, pourquoi, combien de temps, comment l'IA est utilisée, ses limites et sa frugalité.",
};

// Mesures relevées le 4 décembre 2026 (voir l'environnement sous le tableau).
const MESURES: Array<[string, string]> = [
  ["Page de saisie, première visite (tout compris)", "269 Ko transférés"],
  ["Dont JavaScript (compressé)", "188 Ko, 13 fichiers"],
  ["Mise en cache pour le hors ligne (une fois)", "970 Ko, carte exclue"],
  ["Préparer une fiche sans réseau, dans le téléphone", "0,015 ms par récit"],
  ["Code qui prépare la fiche hors ligne", "14 Ko"],
  ["Fiche envoyée au serveur", "422 octets"],
  ["Préparer une fiche avec l'IA (serveur de l'équipe)", "2 à 4 s"],
  ["Analyse complète d'un document (DocAgent, 6 agents)", "48 s"],
];

export default function Methode() {
  return (
    <div className="sf-container max-w-3xl space-y-s6 py-s6">
      <header className="space-y-s3">
        <h1 className="sf-h1">Méthode et données</h1>
        <p className="sf-texte">
          Ce que l&apos;appli collecte, pourquoi, combien de temps, et comment l&apos;IA est utilisée. Sans compte, sans
          publicité, sans pisteur.
        </p>
      </header>

      <Section titre="Ce que l'appli collecte, et pourquoi">
        <p>
          Une fiche de session suit le modèle de Surfrider : spot, date, heures et durée dans l&apos;eau, fréquentation
          (baigneurs, pratiquants, bateaux), produits utilisés dans la journée, pollution observée (déchets, eau trouble,
          odeur, mousse). Ces données permettent à Surfrider de suivre la qualité de l&apos;eau <strong>toute l&apos;année</strong>,
          alors que la surveillance officielle ne couvre que la saison balnéaire.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Aucun nom, aucun e-mail. Le pseudo est facultatif.</li>
          <li>
            Pour retrouver « mes sessions », l&apos;appli crée un identifiant aléatoire gardé dans votre navigateur. Il
            n&apos;est jamais affiché ni renvoyé par le serveur.
          </li>
          <li>Les fiches publiques ne montrent ni cet identifiant, ni aucune donnée de santé.</li>
        </ul>
      </Section>

      <Section titre="Données de santé">
        <p>
          Otites, gastro-entérites et irritations de la peau sont des <strong>données de santé</strong> (RGPD, article 9).
          Elles ne sont jamais dans la fiche : elles se déclarent à part, seulement depuis l&apos;appareil qui a créé la
          fiche, avec une case de consentement non cochée par défaut. Elles ne s&apos;affichent nulle part en public :
          seul l&apos;export réservé à Surfrider les contient.
        </p>
      </Section>

      <Section titre="Combien de temps">
        <p>
          Jusqu&apos;à la fin de l&apos;évaluation du projet (Nuit de l&apos;Info 2026). La base et toutes ses sauvegardes
          sont alors supprimées.
        </p>
      </Section>

      <Section titre="L'IA : des agents et deux modèles">
        <p>
          Quand vous racontez votre session, le <strong>modèle principal</strong> en propose la fiche. Pour vérifier un
          document, plusieurs agents se partagent le travail (analyse, correction, cohérence, structure, fiabilité,
          synthèse) et un <strong>modèle relecteur</strong> donne un second avis sur la cohérence et la fiabilité. Les
          deux modèles tournent sur une machine de l&apos;équipe : <strong>aucun texte n&apos;est envoyé à un service
          d&apos;IA en ligne</strong>. Sans réseau, la fiche
          est préparée directement dans le téléphone, par des règles simples (dates, heures, lieux, pollution), sans
          modèle.
        </p>
        <p>
          L&apos;IA peut se tromper : vous relisez toujours la fiche, et vous confirmez avant l&apos;envoi. Les dates et les
          heures écrites en clair sont recalculées, elles ne dépendent pas du modèle.
        </p>
      </Section>

      <Section titre="Sources extérieures">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Météo marine</strong> (houle, vent, eau, marée) : <a href="https://open-meteo.com/">Open-Meteo.com</a>,
            licence CC BY 4.0. Le serveur n&apos;envoie que les coordonnées des spots, jamais une donnée d&apos;utilisateur.
            Les conditions sont rafraîchies toutes les 30 minutes.
          </li>
          <li>
            <strong>Qualité officielle de l&apos;eau</strong> : classement des sites de baignade publié sur data.gouv.fr,
            mis à jour une fois par an, issu de prélèvements faits en saison balnéaire.
          </li>
          <li>
            <strong>Fonds de carte</strong> : <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>. Ils ne se
            chargent que si vous ouvrez la carte des spots, directement depuis les serveurs d&apos;OpenStreetMap.
          </li>
          <li>
            <strong>Polices</strong> : Bebas Neue et Montserrat (licence OFL), servies par l&apos;appli elle-même, sans
            requête vers un service tiers.
          </li>
        </ul>
      </Section>

      <Section titre="Limites">
        <ul className="list-disc space-y-1 pl-5">
          <li>Les fiches sont déclaratives : ce que chacun a vu, pas une mesure de laboratoire.</li>
          <li>
            Les fiches envoyées depuis un terminal (curl) sont marquées « non vérifiées » et exclues par défaut de
            l&apos;export pour Surfrider.
          </li>
          <li>
            Les fiches de démonstration portent le badge « démo » : elles montrent l&apos;appli remplie, mais sont
            exclues des exports et du rapport pour Surfrider.
          </li>
          <li>
            <strong>La marée vient d&apos;Open-Meteo et reste indicative</strong> : ne l&apos;utilisez pas pour naviguer.
          </li>
          <li>
            « Vérifier » a deux sens. Dans le navigateur, <a href="/verifier">Info ou intox</a> évalue un texte collé
            (score, incertitude, explication) ; dans un terminal, <code className="break-all">curl -F fichier=@rapport.pdf https://surfrider-app.nirox-server.com/verifier</code>
            vérifie un document entier,
            comme la page <a href="/docagent">Vérifier un document</a>.
          </li>
          <li>Les coordonnées des spots sont approchées, à quelques centaines de mètres.</li>
          <li>Les conditions affichées peuvent avoir jusqu&apos;à 30 minutes de retard ; leur heure est toujours indiquée.</li>
        </ul>
      </Section>

      <Section titre="Frugalité">
        <p>
          L&apos;appli doit servir sur une plage, avec un vieux téléphone et peu ou pas de réseau. Elle s&apos;installe comme
          une application, s&apos;ouvre hors ligne, prépare la fiche dans le téléphone et l&apos;envoie au retour du réseau.
          La carte, le seul gros morceau, ne se charge que si on l&apos;ouvre.
        </p>
        <div className="overflow-x-auto rounded-btn bg-mist">
          <table className="w-full text-left sf-small">
            <caption className="sr-only">Mesures de poids et de temps</caption>
            <thead className="border-b border-bordure sf-caption uppercase">
              <tr><th scope="col" className="p-s2">Mesure</th><th scope="col" className="p-s2">Valeur</th></tr>
            </thead>
            <tbody>
              {MESURES.map(([m, v]) => (
                <tr key={m} className="border-b border-bordure last:border-0">
                  <th scope="row" className="p-s2 font-normal">{m}</th>
                  <td className="p-s2 font-bold">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="sf-micro text-texte-doux">
          Mesuré le 4 décembre 2026 : ordinateur portable récent, navigateur Chromium, serveur de production lancé en
          local (compression activée), première visite sans cache. Temps de l&apos;IA mesurés avec le modèle principal
          et le modèle relecteur, sur une machine de l&apos;équipe.
        </p>
      </Section>

      <p>
        <Link href="/session/nouvelle" className="sf-btn sf-btn--a11y">Raconter une session</Link>
      </p>
    </div>
  );
}

function Section({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section className="space-y-s3">
      <h2 className="sf-h3">{titre}</h2>
      <div className="space-y-s3 sf-texte">{children}</div>
    </section>
  );
}
