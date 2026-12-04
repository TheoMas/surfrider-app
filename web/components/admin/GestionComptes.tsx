"use client";
// /admin/comptes (admin seulement) : liste, création, changement de rôle, réinitialisation du mot de passe,
// suppression. Chaque modification passe par une confirmation. Votre propre compte se gère depuis « Mon compte ».
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { adminApi, MDP_MAX, MDP_MIN, PSEUDO_RE } from "@/lib/api/compte";
import { ErreurApi } from "@/lib/api/navigateur";
import type { CompteAdmin, Role } from "@/lib/api/types";
import { dateCourte } from "@/lib/format";
import { Bi, T } from "@/components/i18n/T";
import { dateCourteEn, texte, type Cle } from "@/lib/i18n";
import { useLangue, useT } from "@/lib/i18n/client";
import { CHAMP, Champ, ChampMotDePasse, Confirmation, DANGER, Retour } from "@/components/compte/Champs";

const ROLES: Role[] = ["equipe", "admin", "surfeur"];
type Message = { ok: boolean; texte: string } | null;
type Action =
  | { type: "role"; c: CompteAdmin; role: Role }
  | { type: "reset"; c: CompteAdmin }
  | { type: "supprimer"; c: CompteAdmin };

export function GestionComptes({ moi }: { moi: string }) {
  const t = useT();
  const [comptes, setComptes] = useState<CompteAdmin[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [action, setAction] = useState<Action | null>(null);

  const charger = useCallback(() => {
    adminApi
      .comptes()
      .then((r) => { setComptes(r.comptes); setErreur(null); })
      .catch((e) => setErreur((e as Error).message));
  }, []);
  useEffect(charger, [charger]);

  const fini = (m: Message) => {
    setMessage(m);
    setAction(null);
    charger();
  };

  return (
    <div className="space-y-s6">
      <Creation onCree={(pseudo) => fini({ ok: true, texte: t("admin.comptes.cree", { p: pseudo }) })} />

      <section aria-labelledby="liste-comptes" className="space-y-s3">
        <h2 id="liste-comptes" className="sf-h3">
          {comptes ? <T k="admin.comptes.liste" v={{ n: comptes.length }} /> : <T k="admin.comptes.listeTitre" />}
        </h2>
        <Retour message={message} />
        {erreur && <p role="alert" className="sf-small font-bold text-erreur">{erreur}</p>}
        {!comptes && !erreur && <p className="sf-small"><T k="admin.tdb.chargementCourt" /></p>}
        {comptes && (
          <ul className="divide-y divide-bordure rounded-btn border-2 border-bordure">
            {comptes.map((c) => (
              <LigneCompte key={c.id} c={c} moi={c.id === moi} onAction={(a) => { setMessage(null); setAction(a); }} />
            ))}
          </ul>
        )}
      </section>

      {action && <FenetreAction action={action} onAnnuler={() => setAction(null)} onFini={fini} />}
    </div>
  );
}

function Creation({ onCree }: { onCree: (pseudo: string) => void }) {
  const t = useT();
  const [pseudo, setPseudo] = useState("");
  const [mdp, setMdp] = useState("");
  const [role, setRole] = useState<Role>("equipe");
  const [erreurs, setErreurs] = useState<{ pseudo?: string; mdp?: string; general?: string }>({});
  const [envoi, setEnvoi] = useState(false);

  async function creer(e: React.FormEvent) {
    e.preventDefault();
    const err = {
      pseudo: PSEUDO_RE.test(pseudo.trim()) ? undefined : t("compte.errPseudo"),
      mdp: mdp.length < MDP_MIN ? t("compte.errMdpCourt") : mdp.length > MDP_MAX ? t("compte.errMdpLong") : undefined,
    };
    setErreurs(err);
    if (err.pseudo || err.mdp) {
      document.getElementById(err.pseudo ? "n-pseudo" : "n-mdp")?.focus();
      return;
    }
    setEnvoi(true);
    try {
      await adminApi.creer(pseudo.trim(), mdp, role);
      onCree(pseudo.trim());
      setPseudo("");
      setMdp("");
      setRole("equipe");
    } catch (er) {
      const e = er instanceof ErreurApi ? er : null;
      setErreurs(e?.code === "pseudo_pris" ? { pseudo: t("compte.errPseudoPris") } : { general: [(er as Error).message, ...(e?.details ?? [])].join(" · ") });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section aria-labelledby="creer-compte" className="space-y-s3 rounded-btn bg-mist p-s3">
      <h2 id="creer-compte" className="sf-h3"><T k="admin.comptes.creer" /></h2>
      <form onSubmit={creer} noValidate className="grid gap-s3 md:grid-cols-[1fr_1fr_auto] md:items-start">
        <Champ id="n-pseudo" label="compte.pseudo" aide="compte.regle.pseudo" autoComplete="off" autoCapitalize="none" spellCheck={false}
          value={pseudo} onChange={(e) => setPseudo(e.target.value)} erreur={erreurs.pseudo} maxLength={30} />
        <ChampMotDePasse id="n-mdp" label="compte.mdp" aide="compte.regle.mdp" autoComplete="new-password"
          value={mdp} onChange={(e) => setMdp(e.target.value)} erreur={erreurs.mdp} maxLength={MDP_MAX} />
        <SelectRole id="n-role" valeur={role} onChange={setRole} avecAide />
        <div className="space-y-s2 md:col-span-3">
          <Retour message={erreurs.general ? { ok: false, texte: erreurs.general } : null} />
          <button type="submit" className="sf-btn" disabled={envoi}>{envoi ? t("compte.envoi") : t("admin.comptes.creerBouton")}</button>
        </div>
      </form>
    </section>
  );
}

function SelectRole({ id, valeur, onChange, avecAide = false, compact = false, decrit }: { id: string; valeur: Role; onChange: (r: Role) => void; avecAide?: boolean; compact?: boolean; decrit?: string }) {
  const t = useT();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={compact ? "sr-only" : "sf-caption block"}><T k="admin.comptes.role" /></label>
      {avecAide && <p id={`${id}-aide`} className="sf-micro text-texte-doux"><T k="admin.comptes.roleAide" /></p>}
      <select id={id} value={valeur} onChange={(e) => onChange(e.target.value as Role)} className={CHAMP}
        aria-describedby={avecAide ? `${id}-aide` : decrit}>
        {ROLES.map((r) => <option key={r} value={r}>{t(`compte.role.${r}` as Cle)}</option>)}
      </select>
    </div>
  );
}

function LigneCompte({ c, moi, onAction }: { c: CompteAdmin; moi: boolean; onAction: (a: Action) => void }) {
  const [role, setRole] = useState<Role>(c.role);
  const date = (iso: string) => <Bi fr={dateCourte(iso)} en={dateCourteEn(iso)} />;
  return (
    <li className="grid gap-s2 p-s3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-s2">
          <span id={`pseudo-${c.id}`} className="sf-h4 break-all">{c.pseudo}</span>
          <span className="sf-badge"><T k={`compte.role.${c.role}` as Cle} /></span>
          {moi && <span className="sf-micro font-bold text-texte-doux"><T k="admin.comptes.vous" /></span>}
        </p>
        <p className="sf-micro text-texte-doux">
          <T k="admin.comptes.creeLe" /> {date(c.cree_le)} · {c.derniere_connexion ? <><T k="admin.comptes.derniere" /> {date(c.derniere_connexion)}</> : <T k="admin.comptes.jamais" />}
          {" · "}<T k={c.fiches === 1 ? "admin.comptes.uneFiche" : "admin.comptes.nFiches"} v={{ n: c.fiches }} />
        </p>
      </div>
      {moi ? (
        <p className="sf-small"><Link href="/compte"><T k="admin.comptes.gererLeMien" /></Link></p>
      ) : (
        <div className="flex flex-wrap items-end gap-s2">
          <form className="flex items-end gap-s1" onSubmit={(e) => { e.preventDefault(); if (role !== c.role) onAction({ type: "role", c, role }); }}>
            <SelectRole id={`role-${c.id}`} valeur={role} onChange={setRole} compact decrit={`pseudo-${c.id}`} />
            <button type="submit" className="sf-btn sf-btn--ghost" disabled={role === c.role} aria-describedby={`pseudo-${c.id}`}><T k="admin.comptes.appliquer" /></button>
          </form>
          {/* aria-describedby : le lecteur d'écran dit de quel compte il s'agit (« Supprimer », puis le pseudo). */}
          <button type="button" className="sf-btn sf-btn--ghost" aria-describedby={`pseudo-${c.id}`} onClick={() => onAction({ type: "reset", c })}><T k="admin.comptes.reset" /></button>
          <button type="button" className={DANGER} aria-describedby={`pseudo-${c.id}`} onClick={() => onAction({ type: "supprimer", c })}><T k="admin.comptes.supprimer" /></button>
        </div>
      )}
    </li>
  );
}

function FenetreAction({ action, onAnnuler, onFini }: { action: Action; onAnnuler: () => void; onFini: (m: Message) => void }) {
  const t = useT();
  const langue = useLangue();
  const [mdp, setMdp] = useState("");
  const [erreur, setErreur] = useState<string | undefined>();
  const [envoi, setEnvoi] = useState(false);
  const p = action.c.pseudo;

  async function confirmer() {
    if (action.type === "reset" && (mdp.length < MDP_MIN || mdp.length > MDP_MAX)) {
      setErreur(t(mdp.length < MDP_MIN ? "compte.errMdpCourt" : "compte.errMdpLong"));
      document.getElementById("reset-mdp")?.focus();
      return;
    }
    setEnvoi(true);
    try {
      if (action.type === "role") {
        await adminApi.modifier(action.c.id, { role: action.role });
        onFini({ ok: true, texte: t("admin.comptes.roleOk", { p, r: texte(langue, `compte.role.${action.role}` as Cle) }) });
      } else if (action.type === "reset") {
        await adminApi.modifier(action.c.id, { mot_de_passe: mdp });
        onFini({ ok: true, texte: t("admin.comptes.resetOk", { p }) });
      } else {
        await adminApi.supprimer(action.c.id);
        onFini({ ok: true, texte: t("admin.comptes.supprime", { p }) });
      }
    } catch (e) {
      // dernier_admin (409) : on ne peut ni supprimer ni rétrograder le dernier admin.
      onFini({ ok: false, texte: e instanceof ErreurApi && e.code === "dernier_admin" ? t("admin.comptes.dernierAdmin") : (e as Error).message });
    }
  }

  const titre: Cle = action.type === "role" ? "admin.comptes.changerRole" : action.type === "reset" ? "admin.comptes.reset" : "admin.comptes.supprimerTitre";
  const corps =
    action.type === "role"
      ? t("admin.comptes.confirmerRole", { p, r: texte(langue, `compte.role.${action.role}` as Cle) }) +
        (action.role === "surfeur" && action.c.role !== "surfeur" ? ` ${t("admin.comptes.perdJeton")}` : "")
      : action.type === "reset"
        ? t("admin.comptes.confirmerReset", { p })
        : t("admin.comptes.confirmerSupp", { p, n: action.c.fiches });
  return (
    <Confirmation ouverte titre={<T k={titre} />} texte={corps} destructif={action.type === "supprimer"} occupe={envoi}
      confirmer={<T k={action.type === "role" ? "admin.comptes.appliquer" : action.type === "reset" ? "admin.comptes.resetBouton" : "admin.comptes.supprimer"} />}
      onConfirmer={confirmer} onAnnuler={onAnnuler}>
      {action.type === "reset" && (
        <ChampMotDePasse id="reset-mdp" label="admin.comptes.nouveauMdp" aide="compte.regle.mdp" autoComplete="new-password" autoFocus
          value={mdp} onChange={(e) => setMdp(e.target.value)} erreur={erreur} maxLength={MDP_MAX} />
      )}
    </Confirmation>
  );
}
