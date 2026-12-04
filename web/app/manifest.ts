import type { MetadataRoute } from "next";

// Appli installable (PWA) : s'ouvre en plein écran depuis l'écran d'accueil, même sans réseau.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Surfrider App",
    short_name: "Surfrider App",
    description: "Racontez votre session : une fiche pour Surfrider, même sans réseau. Vérifiez aussi un document ou une info douteuse.",
    lang: "fr",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#0273be",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
