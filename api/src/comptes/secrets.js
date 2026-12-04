// Mots de passe et jetons des comptes. Rien n'est jamais stocké en clair :
//   mot de passe   scrypt de node:crypto, sel aléatoire de 16 octets, N=2^15, r=8, p=1, 64 octets
//   jetons         32 octets aléatoires (base64url) : cookie de session et jeton personnel ; seul leur sha256
//                  est en base (une fuite de la base ne donne aucune session ouverte)
// Comparaisons en temps constant (timingSafeEqual).
import { scrypt, scryptSync, randomBytes, createHash, timingSafeEqual } from "node:crypto";

export const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }; // 128·N·r = 32 Mio : maxmem au-dessus
const LONGUEUR = 64;

const scryptAsync = (mdp, sel) =>
  new Promise((ok, ko) => scrypt(String(mdp).normalize("NFC"), Buffer.from(sel, "hex"), LONGUEUR, SCRYPT, (e, k) => (e ? ko(e) : ok(k))));

/** { hash, sel } (hex) d'un nouveau mot de passe. Asynchrone : ne bloque pas les autres requêtes. */
export async function hacherMotDePasse(mdp) {
  const sel = randomBytes(16).toString("hex");
  return { hash: (await scryptAsync(mdp, sel)).toString("hex"), sel };
}

/** Version synchrone, pour le compte admin initial au démarrage seulement. */
export function hacherMotDePasseSync(mdp) {
  const sel = randomBytes(16).toString("hex");
  return { hash: scryptSync(String(mdp).normalize("NFC"), Buffer.from(sel, "hex"), LONGUEUR, SCRYPT).toString("hex"), sel };
}
export const verifierMotDePasseSync = (mdp, sel, hash) =>
  egaux(scryptSync(String(mdp).normalize("NFC"), Buffer.from(sel, "hex"), LONGUEUR, SCRYPT), Buffer.from(hash, "hex"));

// Compte factice : un pseudo inconnu coûte le même calcul scrypt qu'un pseudo existant (même temps de réponse).
const FACTICE = { sel: randomBytes(16).toString("hex"), hash: randomBytes(LONGUEUR).toString("hex") };

/**
 * Vrai si le mot de passe correspond. Sans sel ni hash (compte inexistant), le calcul est fait quand même
 * sur un compte factice et la réponse est toujours fausse.
 */
export async function verifierMotDePasse(mdp, sel, hash) {
  const reel = Boolean(sel && hash);
  const calcule = await scryptAsync(typeof mdp === "string" ? mdp : "", reel ? sel : FACTICE.sel);
  return egaux(calcule, Buffer.from(reel ? hash : FACTICE.hash, "hex")) && reel;
}

function egaux(a, b) {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Jeton opaque : 32 octets aléatoires en base64url (43 caractères). */
export const nouveauJeton = () => randomBytes(32).toString("base64url");
/** Jeton personnel : préfixe lisible (« surf_ ») pour le reconnaître dans un script ou un gestionnaire de secrets. */
export const nouveauJetonPersonnel = () => `surf_${nouveauJeton()}`;
export const empreinte = (jeton) => createHash("sha256").update(String(jeton)).digest("hex");
export const FORMAT_JETON = /^[A-Za-z0-9_-]{43}$/;
export const FORMAT_JETON_PERSONNEL = /^surf_[A-Za-z0-9_-]{43}$/;
