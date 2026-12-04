"use client";
// Connexion (pseudo + mot de passe), puis retour vers ?retour=… (un chemin du site seulement).
// Avant de partir : s'il reste des fiches de cet appareil sans compte, on propose de les rattacher.
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { compteAChange, compteApi, retourSur } from "@/lib/api/compte";
import { ErreurApi } from "@/lib/api/navigateur";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";
import { Champ, ChampMotDePasse, Retour } from "./Champs";
import { fichesRattachables, PropositionRattachement } from "./Rattachement";

export function FormConnexion() {
  const params = useSearchParams();
  const retour = retourSur(params.get("retour"));
  const router = useRouter();
  const t = useT();
  const [pseudo, setPseudo] = useState("");
  const [mdp, setMdp] = useState("");
  const [erreurs, setErreurs] = useState<{ pseudo?: string; mdp?: string; general?: string }>({});
  const [envoi, setEnvoi] = useState(false);
  const [aRattacher, setARattacher] = useState(0);

  const partir = () => router.replace(retour);

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    const err = { pseudo: pseudo.trim() ? undefined : t("compte.errChamp"), mdp: mdp ? undefined : t("compte.errChamp") };
    setErreurs(err);
    if (err.pseudo || err.mdp) {
      document.getElementById(err.pseudo ? "pseudo" : "mdp")?.focus();
      return;
    }
    setEnvoi(true);
    try {
      const { compte } = await compteApi.connexion(pseudo.trim(), mdp);
      await compteAChange(compte);
      const n = await fichesRattachables();
      if (n > 0) setARattacher(n);
      else partir();
    } catch (er) {
      const code = er instanceof ErreurApi ? er.code : undefined;
      const status = er instanceof ErreurApi ? er.status : 0;
      setErreurs({ general: code === "identifiants_incorrects" || status === 401 ? t("compte.errIdentifiants") : (er as Error).message });
      setMdp("");
    } finally {
      setEnvoi(false);
    }
  }

  if (aRattacher > 0) return <PropositionRattachement nombre={aRattacher} onFini={partir} />;

  return (
    <form onSubmit={envoyer} noValidate className="space-y-s3">
      <Champ id="pseudo" label="compte.pseudo" autoComplete="username" autoCapitalize="none" spellCheck={false} required
        value={pseudo} onChange={(e) => setPseudo(e.target.value)} erreur={erreurs.pseudo} maxLength={30} />
      <ChampMotDePasse id="mdp" label="compte.mdp" autoComplete="current-password" required
        value={mdp} onChange={(e) => setMdp(e.target.value)} erreur={erreurs.mdp} maxLength={200} />
      <Retour message={erreurs.general ? { ok: false, texte: erreurs.general } : null} />
      <button type="submit" className="sf-btn w-full sm:w-auto" disabled={envoi}>
        {envoi ? t("compte.connexion.envoi") : t("compte.connexion.bouton")}
      </button>
      <p className="sf-micro text-texte-doux"><T k="compte.oubli" /></p>
      <p className="sf-small border-t border-bordure pt-s3">
        <T k="compte.connexion.pasDeCompte" />{" "}
        <Link href={`/inscription${params.get("retour") ? `?retour=${encodeURIComponent(retour)}` : ""}`}><T k="compte.connexion.creer" /></Link>
      </p>
    </form>
  );
}
