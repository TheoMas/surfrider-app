import { ImageResponse } from "next/og";

// Image de partage (réseaux sociaux, messageries) : aux couleurs du design system, sans logo officiel.
export const alt = "Fiches de session Surfrider : racontez votre session, protégez le spot.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function ImageOG() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#ffffff", color: "#1a3047" }}>
        <div style={{ fontSize: 28, fontWeight: 700, color: "#0273be", textTransform: "uppercase" }}>Fiches de session Surfrider</div>
        <div style={{ fontSize: 88, fontWeight: 800, lineHeight: 1, marginTop: 24, textTransform: "uppercase" }}>Racontez votre session.</div>
        <div style={{ fontSize: 88, fontWeight: 800, lineHeight: 1, color: "#0273be", textTransform: "uppercase" }}>Protégez le spot.</div>
        <div style={{ position: "absolute", right: 0, bottom: 0, width: 420, height: 180, background: "#0273be", borderRadius: "1000px 0 0 1000px" }} />
      </div>
    ),
    size,
  );
}
