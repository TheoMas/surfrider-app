import type { Metadata, Viewport } from "next";
import { Bebas_Neue, Montserrat } from "next/font/google";
import Link from "next/link";
import { SerwistProvider } from "@serwist/next/react";
import { IndicateurReseau } from "@/components/IndicateurReseau";
import "./globals.css";

// Deux familles seulement (design system Surfrider) : Bebas Neue pour H1/H2, Montserrat pour tout le
// reste. next/font les télécharge au build et les sert avec l'appli : rien n'est chargé chez Google
// par le visiteur, et elles restent disponibles hors ligne (PWA).
const bebas = Bebas_Neue({ weight: "400", subsets: ["latin"], variable: "--font-bebas", display: "swap" });
const montserrat = Montserrat({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-montserrat", display: "swap" });

export const metadata: Metadata = {
  applicationName: "Fiches de session Surfrider",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Sessions" },
  title: { default: "Fiches de session Surfrider", template: "%s · Fiches de session Surfrider" },
  description: "Racontez votre session, l'appli en fait une fiche pour Surfrider : temps dans l'eau, fréquentation, pollution observée, toute l'année.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0273be" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${bebas.variable} ${montserrat.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {/* reloadOnOnline désactivé : un rechargement au retour du réseau effacerait une fiche en cours. */}
        <SerwistProvider swUrl="/sw.js" reloadOnOnline={false}>
        <a href="#contenu" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:bg-white focus:p-2">
          Aller au contenu
        </a>
        <header className="border-b border-bordure bg-white">
          <nav className="sf-container flex items-center justify-between gap-4 py-3" aria-label="Navigation principale">
            <Link href="/" className="sf-caption uppercase no-underline">Fiches de session Surfrider</Link>
            <ul className="flex items-center gap-5 sf-small">
              <li><Link href="/spots" className="no-underline hover:underline">Spots</Link></li>
              <li><Link href="/sessions" className="no-underline hover:underline">Mes sessions</Link></li>
            </ul>
          </nav>
        </header>
        <IndicateurReseau />
        <main id="contenu" className="flex-1">{children}</main>
        <footer className="bg-navy text-white">
          <div className="sf-container flex flex-col gap-2 py-s5 sf-micro sm:flex-row sm:justify-between">
            <p>Act positive. Protect the ocean.</p>
            <p>
              Données météo : <a className="text-white underline" href="https://open-meteo.com/">Open-Meteo.com</a> · modèles
              d&apos;IA sur les machines de l&apos;équipe · <Link className="text-white underline" href="/methode">méthode</Link>
            </p>
          </div>
        </footer>
        </SerwistProvider>
      </body>
    </html>
  );
}
