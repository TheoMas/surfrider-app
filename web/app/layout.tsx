import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Fiches de session Surfrider", template: "%s · Fiches de session Surfrider" },
  description: "Racontez votre session, l'appli en fait une fiche pour Surfrider : temps dans l'eau, fréquentation, pollution observée, toute l'année.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" data-theme="clair" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <header className="border-b border-ligne">
          <nav className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3">
            <Link href="/" className="font-semibold">Fiches de session Surfrider</Link>
            <Link href="/spots" className="text-sm text-texte-doux hover:text-texte">Spots</Link>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">{children}</main>
        <footer className="border-t border-ligne px-4 py-4 text-center text-xs text-texte-doux">
          Données météo : <a className="underline" href="https://open-meteo.com/">Open-Meteo.com</a> · modèles d&apos;IA sur les machines de l&apos;équipe
        </footer>
      </body>
    </html>
  );
}
