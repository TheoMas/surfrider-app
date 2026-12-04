"use client";
// Sous-navigation de l'espace équipe. « Comptes » n'apparaît que pour l'admin.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";
import type { Cle } from "@/lib/i18n";

const LIENS: Array<{ href: string; cle: Cle; admin?: boolean }> = [
  { href: "/admin", cle: "admin.nav.tableau" },
  { href: "/admin/documents", cle: "admin.nav.documents" },
  { href: "/admin/comptes", cle: "admin.nav.comptes", admin: true },
];

export function SousNav({ admin }: { admin: boolean }) {
  const chemin = usePathname();
  const t = useT();
  return (
    <nav aria-label={t("admin.nav.aria")} className="sf-nav border-b border-bordure">
      <ul className="justify-start">
        {LIENS.filter((l) => admin || !l.admin).map((l) => {
          const actif = l.href === "/admin" ? chemin === "/admin" : chemin === l.href || chemin.startsWith(`${l.href}/`);
          return (
            <li key={l.href}>
              <Link href={l.href} aria-current={actif ? "page" : undefined}><T k={l.cle} /></Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
