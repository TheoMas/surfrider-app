import { readFile } from "node:fs/promises";
import { ImageResponse } from "next/og";

// Image de partage (réseaux sociaux, messageries) : aux couleurs du design system, sans logo officiel.
// Générée au build. Polices : Bebas Neue et Montserrat 700 (OFL, @fontsource 5.3.0, sous-ensemble latin), en
// .woff car le moteur d'image ne lit pas le .woff2.
export const alt = "Surfrider App : racontez votre session, protégez le spot.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Fichiers lus une fois puis mis en cache : l'image reste générée au build (page statique). */
async function polices() {
  "use cache";
  // En base64 : une chaîne passe le cache telle quelle, un Buffer non.
  return Promise.all([
    readFile(new URL("./og-bebas-neue.woff", import.meta.url), "base64"),
    readFile(new URL("./og-montserrat-700.woff", import.meta.url), "base64"),
  ]);
}

function octets(b64: string): ArrayBuffer {
  const b = Buffer.from(b64, "base64");
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

export default async function ImageOG() {
  const [bebas, montserrat] = await polices();
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#ffffff", color: "#1a3047", fontFamily: "Montserrat" }}>
        <div style={{ display: "flex", fontFamily: "Bebas Neue", fontSize: 56, lineHeight: 1, letterSpacing: 1 }}>
          Surfrider<span style={{ color: "#0273be", marginLeft: 14 }}>App</span>
        </div>
        <div style={{ fontFamily: "Bebas Neue", fontSize: 116, lineHeight: 1, marginTop: 36 }}>Racontez votre session.</div>
        <div style={{ fontFamily: "Bebas Neue", fontSize: 116, lineHeight: 1, color: "#0273be" }}>Protégez le spot.</div>
        <div style={{ fontSize: 24, fontWeight: 700, marginTop: 36, maxWidth: 640 }}>
          Une fiche pour Surfrider, même sans réseau. Projet étudiant, sans lien officiel avec Surfrider Foundation Europe.
        </div>
        <div style={{ position: "absolute", right: 0, bottom: 0, width: 360, height: 160, background: "#0273be", borderRadius: "1000px 0 0 1000px" }} />
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Bebas Neue", data: octets(bebas), weight: 400, style: "normal" },
        { name: "Montserrat", data: octets(montserrat), weight: 700, style: "normal" },
      ],
    },
  );
}
