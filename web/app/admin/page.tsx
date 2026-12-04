import type { Metadata } from "next";
import { TableauDeBord } from "@/components/admin/TableauDeBord";
import { T } from "@/components/i18n/T";

export const metadata: Metadata = { title: "Tableau de bord", robots: { index: false, follow: false } };

export default function PageAdmin() {
  return (
    <>
      <h1 className="sf-h1"><T k="admin.tdb.titre" /></h1>
      <TableauDeBord />
    </>
  );
}
