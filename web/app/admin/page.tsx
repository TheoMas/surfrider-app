import type { Metadata } from "next";
import { TableauDeBord } from "@/components/admin/TableauDeBord";

export const metadata: Metadata = { title: "Tableau de bord Surfrider", robots: { index: false, follow: false } };

export default function PageAdmin() {
  return (
    <div className="sf-container py-s6">
      <h1 className="sf-h1 mb-s5">Tableau de bord</h1>
      <TableauDeBord />
    </div>
  );
}
