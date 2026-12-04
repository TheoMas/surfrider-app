"use client";
// « Hors ligne · 2 fiches en attente » : visible partout, et relance l'envoi de la file dès que le
// réseau revient (et au lancement de l'appli).
import { useEffect, useState } from "react";
import { enAttente, envoyerTout, surChangement } from "@/lib/file-envoi";
import { T } from "@/components/i18n/T";

export function IndicateurReseau() {
  const [enLigne, setEnLigne] = useState(true);
  const [attente, setAttente] = useState(0);

  useEffect(() => {
    const compter = async () => setAttente((await enAttente()).filter((e) => !e.erreur).length);
    const majReseau = () => {
      setEnLigne(navigator.onLine);
      if (navigator.onLine) envoyerTout();
    };
    majReseau();
    compter();
    window.addEventListener("online", majReseau);
    window.addEventListener("offline", majReseau);
    const stop = surChangement(compter);
    return () => {
      window.removeEventListener("online", majReseau);
      window.removeEventListener("offline", majReseau);
      stop();
    };
  }, []);

  if (enLigne && attente === 0) return null;
  return (
    <p role="status" className="bg-navy px-s3 py-s2 text-center text-white sf-small">
      <T k={enLigne ? "reseau.enLigne" : "reseau.horsLigne"} />
      {attente > 0 && <T k={attente > 1 ? "reseau.attenteN" : "reseau.attente1"} v={{ n: attente }} />}
    </p>
  );
}
