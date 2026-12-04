"use client";
// « Hors ligne · 2 fiches en attente » : visible partout, et relance l'envoi de la file dès que le
// réseau revient (et au lancement de l'appli).
import { useEffect, useState } from "react";
import { enAttente, envoyerTout, surChangement } from "@/lib/file-envoi";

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
      {enLigne ? "En ligne" : "Hors ligne"}
      {attente > 0 && ` · ${attente} fiche${attente > 1 ? "s" : ""} en attente, envoi dès que possible`}
    </p>
  );
}
