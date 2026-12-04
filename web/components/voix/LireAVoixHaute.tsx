"use client";
// Lecture à voix haute (questions de relance, réponses de l'assistant) avec la synthèse vocale du téléphone
// ou de l'ordinateur (speechSynthesis) : rien ne part sur le réseau, ça marche hors ligne et en mode avion.
// Utile sur la plage, mains mouillées ou soleil dans l'écran. La langue suit le texte lu (questions posées
// dans la langue du récit : français, anglais, espagnol, portugais, arabe). Absent si le navigateur ne sait pas lire.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { detecterLangue } from "../../../api/src/surf/surf-heuristiques.js";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";

const BCP47: Record<string, string> = { fr: "fr-FR", en: "en-GB", es: "es-ES", pt: "pt-PT", ar: "ar" };

const rien = () => () => {};
const disponible = () => typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

/** Voix installée pour cette langue (la voix locale d'abord), sinon celle que le navigateur choisira. */
function voixPour(lang: string) {
  const voix = window.speechSynthesis.getVoices();
  const base = lang.slice(0, 2);
  return voix.find((v) => v.lang === lang && v.localService) ?? voix.find((v) => v.lang.startsWith(base) && v.localService)
    ?? voix.find((v) => v.lang.startsWith(base)) ?? null;
}

export function LireAVoixHaute({ textes, libelle = "voix.ecouter", compact = false }: {
  textes: string[];
  libelle?: "voix.ecouter" | "voix.ecouterMsg";
  compact?: boolean;
}) {
  const ok = useSyncExternalStore(rien, disponible, () => false);
  const [lecture, setLecture] = useState(false);
  const enCours = useRef(false);
  const t = useT();

  // On coupe la voix si le composant disparaît (changement de page, nouvelle question).
  useEffect(() => () => { if (enCours.current) window.speechSynthesis.cancel(); }, []);

  if (!ok || !textes.length) return null;

  function lire() {
    const synth = window.speechSynthesis;
    if (lecture) {
      synth.cancel();
      enCours.current = false;
      setLecture(false);
      return;
    }
    synth.cancel(); // une seule lecture à la fois dans tout le site
    const phrases = textes.map((s) => s.trim()).filter(Boolean);
    phrases.forEach((texte, i) => {
      const u = new SpeechSynthesisUtterance(texte);
      u.lang = BCP47[detecterLangue(texte)] ?? "fr-FR";
      const v = voixPour(u.lang);
      if (v) u.voice = v;
      u.rate = 0.95;
      if (i === phrases.length - 1) u.onend = u.onerror = () => { enCours.current = false; setLecture(false); };
      synth.speak(u);
    });
    enCours.current = true;
    setLecture(true);
  }

  const etiquette = lecture ? t("voix.arreter") : t(libelle);
  return (
    <button
      type="button"
      onClick={lire}
      aria-pressed={lecture}
      aria-label={compact ? etiquette : undefined}
      title={compact ? etiquette : undefined}
      className={compact ? "sf-voix sf-voix--compact" : "sf-voix"}
    >
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 5 6 9H2v6h4l5 4V5z" />
        {lecture ? <path d="M22 9l-6 6M16 9l6 6" /> : <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></>}
      </svg>
      {!compact && <T k={lecture ? "voix.arreter" : libelle} />}
    </button>
  );
}
