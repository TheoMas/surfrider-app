// Identifiant anonyme de l'appareil (« mes sessions », déclaration de symptômes). Aléatoire, stocké
// dans le navigateur, jamais affiché ni renvoyé par l'API. Pas de compte, pas de nom, pas d'e-mail.
const CLE = "surf.appareil";

export function identifiantAppareil(): string {
  if (typeof window === "undefined") throw new Error("identifiantAppareil() ne s'appelle que dans le navigateur");
  let id = localStorage.getItem(CLE);
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    id = crypto.randomUUID();
    localStorage.setItem(CLE, id);
  }
  return id;
}
