/**
 * Pied de page commun (contrat, règle 1), recopié tel quel dans docagent/public/index.html.
 * Liens en <a> : identiques des deux côtés, et /docagent est servi hors de Next.
 */
export function PiedDePage() {
  return (
    <footer className="sf-pied">
      <div className="sf-container sf-pied__grille">
        <div>
          <p className="sf-pied__devise">Act positive. Protect the ocean.</p>
          <div className="sf-pied__mentions">
            <p>
              Données météo : <a href="https://open-meteo.com/">Open-Meteo.com</a>
            </p>
            <p>Projet étudiant, sans lien officiel avec Surfrider Foundation Europe.</p>
          </div>
        </div>
        <nav aria-label="Liens du pied de page">
          <ul>
            <li><a href="/methode">Méthode</a></li>
            <li><a href="/admin">Tableau de bord Surfrider</a></li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
