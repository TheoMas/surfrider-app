"use client";
// Inscription libre (rôle surfeur). Règles du contrat affichées sous chaque libellé et vérifiées avant l'envoi ;
// l'API les revérifie : ses refus (pseudo pris, pseudo invalide…) sont rangés sous le bon champ.
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { compteAChange, compteApi, MDP_MAX, MDP_MIN, PSEUDO_RE, retourSur } from "@/lib/api/compte";
import { ErreurApi } from "@/lib/api/navigateur";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";
import { Champ, ChampMotDePasse, Retour } from "./Champs";
import { fichesRattachables, PropositionRattachement } from "./Rattachement";

type Erreurs = { pseudo?: string; mdp?: string; confirmation?: string; general?: string };
const PRIS = "\u0000pris";

/**
 * Range un refus de l'API sous le bon champ : `pseudo_pris` (409) sous le pseudo ; `invalide` (400) selon ses
 * `details` (ou le message) ; le reste en message général.
 */
function champErreur(er: unknown): Erreurs {
  const e = er instanceof ErreurApi ? er : null;
  const msg = (er as Error).message;
  if (e?.code === "pseudo_pris" || e?.status === 409) return { pseudo: PRIS };
  if (e?.code === "invalide" || e?.status === 400) {
    const lignes = [msg, ...(e?.details ?? [])];
    const pseudo = lignes.filter((l) => /pseudo/i.test(l));
    const mdp = lignes.filter((l) => /mot[_ ]de[_ ]passe/i.test(l));
    if (pseudo.length || mdp.length) return { pseudo: pseudo.at(-1), mdp: mdp.at(-1) };
  }
  return { general: [msg, ...(e?.details ?? [])].join(" · ") };
}

export function FormInscription() {
  const params = useSearchParams();
  const retour = retourSur(params.get("retour"));
  const router = useRouter();
  const t = useT();
  const [pseudo, setPseudo] = useState("");
  const [mdp, setMdp] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [erreurs, setErreurs] = useState<Erreurs>({});
  const [envoi, setEnvoi] = useState(false);
  const [aRattacher, setARattacher] = useState(0);

  const verifierPseudo = (p: string) => (PSEUDO_RE.test(p.trim()) ? undefined : t("compte.errPseudo"));
  const verifierMdp = (m: string) => (m.length < MDP_MIN ? t("compte.errMdpCourt") : m.length > MDP_MAX ? t("compte.errMdpLong") : undefined);

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    const err: Erreurs = {
      pseudo: verifierPseudo(pseudo),
      mdp: verifierMdp(mdp),
      confirmation: confirmation === mdp ? undefined : t("compte.errConfirm"),
    };
    setErreurs(err);
    const premier = err.pseudo ? "pseudo" : err.mdp ? "mdp" : err.confirmation ? "confirmation" : null;
    if (premier) {
      document.getElementById(premier)?.focus();
      return;
    }
    setEnvoi(true);
    try {
      const { compte } = await compteApi.inscription(pseudo.trim(), mdp);
      await compteAChange(compte);
      const n = await fichesRattachables();
      if (n > 0) setARattacher(n);
      else router.replace(retour);
    } catch (er) {
      const champ = champErreur(er);
      if (champ.pseudo) document.getElementById("pseudo")?.focus();
      else if (champ.mdp) document.getElementById("mdp")?.focus();
      setErreurs(champ.pseudo === PRIS ? { pseudo: t("compte.errPseudoPris") } : champ);
    } finally {
      setEnvoi(false);
    }
  }

  if (aRattacher > 0) return <PropositionRattachement nombre={aRattacher} onFini={() => router.replace(retour)} />;

  return (
    <form onSubmit={envoyer} noValidate className="space-y-s3">
      <Champ id="pseudo" label="compte.pseudo" aide="compte.regle.pseudo" autoComplete="username" autoCapitalize="none" spellCheck={false}
        required minLength={3} maxLength={30} value={pseudo} erreur={erreurs.pseudo}
        onChange={(e) => setPseudo(e.target.value)}
        onBlur={() => pseudo && setErreurs((x) => ({ ...x, pseudo: verifierPseudo(pseudo) }))} />
      <ChampMotDePasse id="mdp" label="compte.mdp" aide="compte.regle.mdp" autoComplete="new-password" required minLength={MDP_MIN} maxLength={MDP_MAX}
        value={mdp} erreur={erreurs.mdp} onChange={(e) => setMdp(e.target.value)}
        onBlur={() => mdp && setErreurs((x) => ({ ...x, mdp: verifierMdp(mdp) }))} />
      <ChampMotDePasse id="confirmation" label="compte.mdpConfirm" autoComplete="new-password" required maxLength={MDP_MAX}
        value={confirmation} erreur={erreurs.confirmation} onChange={(e) => setConfirmation(e.target.value)} />
      <p className="sf-micro text-texte-doux">
        <T k="compte.inscription.stocke" /> <Link href="/methode#comptes"><T k="compte.voirMethode" /></Link>
      </p>
      <Retour message={erreurs.general ? { ok: false, texte: erreurs.general } : null} />
      <button type="submit" className="sf-btn w-full sm:w-auto" disabled={envoi}>
        {envoi ? t("compte.inscription.envoi") : t("compte.inscription.bouton")}
      </button>
      <p className="sf-small border-t border-bordure pt-s3">
        <T k="compte.inscription.dejaCompte" />{" "}
        <Link href={`/connexion${params.get("retour") ? `?retour=${encodeURIComponent(retour)}` : ""}`}><T k="compte.connexion.bouton" /></Link>
      </p>
    </form>
  );
}
