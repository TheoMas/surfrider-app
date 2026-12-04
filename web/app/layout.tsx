import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { Bebas_Neue, Montserrat } from "next/font/google";
import { SerwistProvider } from "@serwist/next/react";
import { IndicateurReseau } from "@/components/IndicateurReseau";
import { EnTete } from "@/components/coquille/EnTete";
import { PiedDePage } from "@/components/coquille/PiedDePage";
import { SCRIPT_THEME } from "@/components/coquille/liens";
import { SCRIPT_LANGUE } from "@/lib/i18n";
import { T } from "@/components/i18n/T";
import { BulleAssistant } from "@/components/bulle/BulleAssistant";
import "./globals.css";

// Deux familles seulement (design system Surfrider) : Bebas Neue 400 pour H1/H2, Montserrat 400 et 700 pour
// tout le reste : les mêmes graisses que les fichiers auto-hébergés de /docagent (docagent/public/fonts).
// next/font les télécharge au build et les sert avec l'appli : rien n'est chargé chez Google par le visiteur,
// et elles restent disponibles hors ligne (PWA).
const bebas = Bebas_Neue({ weight: "400", subsets: ["latin"], variable: "--font-bebas", display: "swap" });
const montserrat = Montserrat({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-montserrat", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://surfrider-app.nirox-server.com"),
  applicationName: "Surfrider App",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Surfrider App" },
  title: { default: "Surfrider App", template: "%s · Surfrider App" },
  description: "Racontez votre session, l'appli en fait une fiche pour Surfrider : temps dans l'eau, fréquentation, pollution observée, toute l'année.",
  openGraph: { siteName: "Surfrider App", locale: "fr_FR", type: "website" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0273be" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-theme est posé par SCRIPT_THEME avant l'hydratation : React ne doit pas s'en étonner.
    <html lang="fr" className={`${bebas.variable} ${montserrat.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Thème avant le premier rendu (pas de flash) : même clé et même script que /docagent. */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_THEME }} />
        {/* Langue (fr/en) avant le premier rendu, même principe que le thème. */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_LANGUE }} />
      </head>
      <body className="flex min-h-full flex-col">
        {/* reloadOnOnline désactivé : un rechargement au retour du réseau effacerait une fiche en cours. */}
        <SerwistProvider swUrl="/sw.js" reloadOnOnline={false}>
          <a href="#contenu" className="sf-evitement"><T k="coquille.evitement" /></a>
          <EnTete />
          <IndicateurReseau />
          <main id="contenu" tabIndex={-1} className="flex-1 focus:outline-none">{children}</main>
          <PiedDePage />
          {/* usePathname (bulle absente de /assistant) : hors du rendu statique, d'où le Suspense. */}
          <Suspense fallback={null}><BulleAssistant /></Suspense>
        </SerwistProvider>
      </body>
    </html>
  );
}
