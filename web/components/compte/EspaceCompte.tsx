"use client";
// « Mon compte » : identité, mot de passe, déconnexion(s), jeton personnel (équipe, admin), suppression.
// Un seul bouton principal (changer le mot de passe) ; le reste en secondaire, les actions destructrices en rouge
// et toujours confirmées.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { compteAChange, compteApi, estEquipe, MDP_MAX, MDP_MIN, type Compte } from "@/lib/api/compte";
import { ErreurApi } from "@/lib/api/navigateur";
import { dateLongue } from "@/lib/format";
import { Bi, T } from "@/components/i18n/T";
import { dateLongueEn, type Cle } from "@/lib/i18n";
import { useT } from "@/lib/i18n/client";
import { ChampMotDePasse, Confirmation, DANGER, Retour } from "./Champs";

type Message = { ok: boolean; texte: string } | null;

export function EspaceCompte({ compte }: { compte: Compte }) {
  return (
    <div className="space-y-s6">
      <header className="space-y-s2">
        <p className="sf-caption uppercase text-accent"><T k="compte.titre" /></p>
        <h1 className="sf-h1 break-words">{compte.pseudo}</h1>
        <p className="flex flex-wrap items-center gap-s2 sf-small text-texte-doux">
          <span className="sf-badge"><T k={`compte.role.${compte.role}` as Cle} /></span>
          <span><T k="compte.creeLe" /> <Bi fr={dateLongue(compte.cree_le)} en={dateLongueEn(compte.cree_le)} /></span>
        </p>
        <p><Link href="/sessions" className="sf-small"><T k="compte.voirSessions" /></Link></p>
      </header>
      <MotDePasse />
      <Appareils />
      {estEquipe(compte) && <JetonPersonnel />}
      <Suppression />
    </div>
  );
}

function Bloc({ id, titre, children }: { id: string; titre: Cle; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-s3 border-t border-bordure pt-s5">
      <h2 id={id} className="sf-h3"><T k={titre} /></h2>
      {children}
    </section>
  );
}

function MotDePasse() {
  const t = useT();
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [erreurs, setErreurs] = useState<{ actuel?: string; nouveau?: string }>({});
  const [message, setMessage] = useState<Message>(null);
  const [envoi, setEnvoi] = useState(false);

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const err = {
      actuel: actuel ? undefined : t("compte.errChamp"),
      nouveau: nouveau.length < MDP_MIN ? t("compte.errMdpCourt") : nouveau.length > MDP_MAX ? t("compte.errMdpLong") : undefined,
    };
    setErreurs(err);
    if (err.actuel || err.nouveau) {
      document.getElementById(err.actuel ? "mdp-actuel" : "mdp-nouveau")?.focus();
      return;
    }
    setEnvoi(true);
    try {
      await compteApi.motDePasse(actuel, nouveau);
      setActuel("");
      setNouveau("");
      setMessage({ ok: true, texte: t("compte.mdp.ok") });
    } catch (er) {
      const code = er instanceof ErreurApi ? er.code : undefined;
      // mot_de_passe_incorrect arrive en 403 : ce n'est pas une déconnexion.
      if (code === "mot_de_passe_incorrect") setErreurs({ actuel: t("compte.mdp.errActuel") });
      else if (code === "invalide") setErreurs({ nouveau: [(er as Error).message, ...((er as ErreurApi).details ?? [])].join(" · ") });
      else setMessage({ ok: false, texte: (er as Error).message });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Bloc id="b-mdp" titre="compte.mdp.titre">
      <form onSubmit={envoyer} noValidate className="max-w-md space-y-s3">
        <ChampMotDePasse id="mdp-actuel" label="compte.mdp.actuel" autoComplete="current-password" value={actuel}
          onChange={(e) => setActuel(e.target.value)} erreur={erreurs.actuel} maxLength={MDP_MAX} />
        <ChampMotDePasse id="mdp-nouveau" label="compte.mdp.nouveau" aide="compte.regle.mdp" autoComplete="new-password" value={nouveau}
          onChange={(e) => setNouveau(e.target.value)} erreur={erreurs.nouveau} maxLength={MDP_MAX} />
        <Retour message={message} />
        <button type="submit" className="sf-btn" disabled={envoi}>{envoi ? t("compte.envoi") : t("compte.mdp.bouton")}</button>
      </form>
    </Bloc>
  );
}

function Appareils() {
  const router = useRouter();
  const [confirmer, setConfirmer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  async function sortir(partout: boolean) {
    setEnvoi(true);
    setMessage(null);
    try {
      await (partout ? compteApi.deconnexionPartout() : compteApi.deconnexion());
      await compteAChange(null);
      router.replace("/");
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, texte: (e as Error).message });
      setEnvoi(false);
      setConfirmer(false);
    }
  }

  return (
    <Bloc id="b-appareils" titre="compte.appareils.titre">
      <div className="flex flex-wrap gap-s2">
        <button type="button" className="sf-btn sf-btn--ghost" onClick={() => sortir(false)} disabled={envoi}><T k="compte.deconnexion" /></button>
        <button type="button" className="sf-btn sf-btn--ghost" onClick={() => setConfirmer(true)} disabled={envoi}><T k="compte.deconnexionPartout" /></button>
      </div>
      <p className="sf-micro text-texte-doux"><T k="compte.deconnexionPartoutAide" /></p>
      <Retour message={message} />
      <Confirmation ouverte={confirmer} titre={<T k="compte.deconnexionPartout" />} texte={<T k="compte.deconnexionPartoutConfirmer" />}
        confirmer={<T k="compte.deconnexionPartout" />} occupe={envoi} onConfirmer={() => sortir(true)} onAnnuler={() => setConfirmer(false)} />
    </Bloc>
  );
}

function JetonPersonnel() {
  const t = useT();
  const [jeton, setJeton] = useState<string | null>(null);
  const [action, setAction] = useState<null | "generer" | "revoquer">(null);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [copie, setCopie] = useState<null | "jeton" | "commande">(null);

  const site = typeof window === "undefined" ? "" : window.location.origin;
  const commande = jeton ? `curl -H "Authorization: Bearer ${jeton}" \\\n  -F fichier=@rapport.pdf \\\n  ${site}/verifier` : "";

  async function confirmer() {
    setEnvoi(true);
    setMessage(null);
    try {
      if (action === "generer") setJeton((await compteApi.creerJeton()).jeton);
      else {
        await compteApi.revoquerJeton();
        setJeton(null);
        setMessage({ ok: true, texte: t("compte.jeton.revoque") });
      }
    } catch (e) {
      setMessage({ ok: false, texte: (e as Error).message });
    } finally {
      setEnvoi(false);
      setAction(null);
    }
  }

  async function copier(quoi: "jeton" | "commande") {
    try {
      await navigator.clipboard.writeText(quoi === "jeton" ? jeton ?? "" : commande);
      setCopie(quoi);
    } catch {
      setMessage({ ok: false, texte: t("compte.jeton.copieImpossible") });
    }
  }

  return (
    <Bloc id="b-jeton" titre="compte.jeton.titre">
      <p className="sf-small sf-texte"><T k="compte.jeton.aide" /></p>
      {jeton && (
        <div className="space-y-s2 rounded-btn bg-mist p-s3">
          <p role="status" className="sf-small font-bold"><T k="compte.jeton.unefois" /></p>
          <div className="flex flex-wrap items-center gap-s2">
            <code className="min-w-0 flex-1 break-all rounded-btn bg-surface p-s2 font-mono text-[14px]">{jeton}</code>
            <button type="button" className="sf-btn sf-btn--ghost" onClick={() => copier("jeton")}>
              {copie === "jeton" ? t("compte.jeton.copie") : t("compte.jeton.copier")}
            </button>
          </div>
          <p className="sf-caption"><T k="compte.jeton.commande" /></p>
          <pre className="overflow-x-auto rounded-btn bg-surface p-s2 font-mono text-[13px]">{commande}</pre>
          <button type="button" className="sf-btn sf-btn--ghost" onClick={() => copier("commande")}>
            {copie === "commande" ? t("compte.jeton.copie") : t("compte.jeton.copierCommande")}
          </button>
          <p aria-live="polite" className="sr-only">{copie ? t("compte.jeton.copie") : ""}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-s2">
        <button type="button" className="sf-btn sf-btn--ghost" onClick={() => { setCopie(null); setAction("generer"); }} disabled={envoi}>
          <T k="compte.jeton.generer" />
        </button>
        <button type="button" className={DANGER} onClick={() => setAction("revoquer")} disabled={envoi}><T k="compte.jeton.revoquer" /></button>
      </div>
      <Retour message={message} />
      <Confirmation ouverte={action !== null} occupe={envoi} destructif={action === "revoquer"}
        titre={<T k={action === "revoquer" ? "compte.jeton.revoquer" : "compte.jeton.generer"} />}
        texte={<T k={action === "revoquer" ? "compte.jeton.confirmerRevoquer" : "compte.jeton.confirmerGenerer"} />}
        confirmer={<T k={action === "revoquer" ? "compte.jeton.revoquer" : "compte.jeton.generer"} />}
        onConfirmer={confirmer} onAnnuler={() => setAction(null)} />
    </Bloc>
  );
}

function Suppression() {
  const t = useT();
  const router = useRouter();
  const [fiches, setFiches] = useState<"anonymiser" | "supprimer">("anonymiser");
  const [mdp, setMdp] = useState("");
  const [erreur, setErreur] = useState<string | undefined>();
  const [confirmer, setConfirmer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  function demander(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (!mdp) {
      setErreur(t("compte.errChamp"));
      document.getElementById("supp-mdp")?.focus();
      return;
    }
    setErreur(undefined);
    setConfirmer(true);
  }

  async function supprimer() {
    setEnvoi(true);
    try {
      await compteApi.supprimer(mdp, fiches);
      await compteAChange(null);
      router.replace("/");
      router.refresh();
    } catch (er) {
      const code = er instanceof ErreurApi ? er.code : undefined;
      setConfirmer(false);
      setEnvoi(false);
      if (code === "mot_de_passe_incorrect") {
        setErreur(t("compte.mdp.errActuel"));
        document.getElementById("supp-mdp")?.focus();
      } else setMessage({ ok: false, texte: (er as Error).message });
    }
  }

  const choix: Array<{ v: "anonymiser" | "supprimer"; titre: Cle; aide: Cle }> = [
    { v: "anonymiser", titre: "compte.supp.anonymiser", aide: "compte.supp.anonymiserAide" },
    { v: "supprimer", titre: "compte.supp.supprimer", aide: "compte.supp.supprimerAide" },
  ];
  return (
    <Bloc id="b-supp" titre="compte.supp.titre">
      <form onSubmit={demander} noValidate className="max-w-md space-y-s3">
        <p className="sf-small"><T k="compte.supp.aide" /></p>
        <fieldset className="space-y-s2">
          <legend className="sf-caption mb-s1"><T k="compte.supp.fiches" /></legend>
          {choix.map((c) => (
            <label key={c.v} className="flex min-h-11 cursor-pointer items-start gap-s2 rounded-btn border-2 border-bordure p-s2 has-[:checked]:border-blue">
              <input type="radio" name="fiches" value={c.v} checked={fiches === c.v} onChange={() => setFiches(c.v)} className="mt-1 size-5 shrink-0 accent-[var(--sf-blue)]" />
              <span>
                <span className="block font-bold"><T k={c.titre} /></span>
                <span className="sf-small block text-texte-doux"><T k={c.aide} /></span>
              </span>
            </label>
          ))}
        </fieldset>
        <ChampMotDePasse id="supp-mdp" label="compte.supp.mdp" autoComplete="current-password" value={mdp}
          onChange={(e) => setMdp(e.target.value)} erreur={erreur} maxLength={MDP_MAX} />
        <Retour message={message} />
        <button type="submit" className={DANGER}><T k="compte.supp.bouton" /></button>
      </form>
      <Confirmation ouverte={confirmer} destructif occupe={envoi} titre={<T k="compte.supp.bouton" />}
        texte={<T k={fiches === "supprimer" ? "compte.supp.confirmerSupprimer" : "compte.supp.confirmerAnonymiser"} />}
        confirmer={<T k="compte.supp.confirmerBouton" />} onConfirmer={supprimer} onAnnuler={() => setConfirmer(false)} />
    </Bloc>
  );
}
