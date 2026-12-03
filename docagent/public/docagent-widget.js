// <doc-agent> : widget à déposer dans n'importe quelle page du projet principal.
//
//   <script type="module" src="http://localhost:3000/docagent-widget.js"></script>
//   <doc-agent target="#mon-textarea"></doc-agent>
//
// Attributs :
//   target   sélecteur CSS de l'élément à analyser (textarea, input, contenteditable ou bloc de texte)
//   endpoint URL du serveur DocAgent (par défaut : l'origine du script)
//   agents   liste séparée par des virgules (par défaut : tous)
const SCRIPT_ORIGIN = new URL(import.meta.url).origin;

const AGENT_LABELS = {
  analyste: "Analyste", correcteur: "Correcteur", coherence: "Cohérence",
  structureur: "Structureur", fiabilite: "Fiabilité", synthese: "Synthèse",
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const CSS = `
:host { --da-bg:#fff; --da-fg:#1b1d22; --da-muted:#5d6470; --da-line:#e3e6eb; --da-accent:#5b4bdb; --da-ok:#1f8a4c; --da-warn:#b26b00; --da-bad:#c0392b; --da-soft:#f4f3ff;
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--da-fg); display:block; }
@media (prefers-color-scheme: dark) { :host { --da-bg:#17181c; --da-fg:#ececf1; --da-muted:#a1a7b3; --da-line:#2c2f36; --da-soft:#221f3d; --da-accent:#8f84ff; } }
button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--da-line); background: var(--da-bg); color: var(--da-fg); padding: 6px 12px; }
button:focus-visible, [role=tab]:focus-visible { outline: 3px solid var(--da-accent); outline-offset: 2px; }
.launch { background: var(--da-accent); color: #fff; border: none; padding: 10px 16px; font-weight: 600; }
.launch[disabled] { opacity: .6; cursor: progress; }
.panel { margin-top: 12px; border: 1px solid var(--da-line); border-radius: 12px; background: var(--da-bg); overflow: hidden; }
.agents { display: flex; flex-wrap: wrap; gap: 6px; padding: 12px; border-bottom: 1px solid var(--da-line); }
.pill { font-size: 13px; padding: 3px 10px; border-radius: 99px; background: var(--da-soft); color: var(--da-muted); }
.pill.running { color: var(--da-accent); animation: pulse 1s infinite alternate; }
.pill.ia { color: var(--da-ok); } .pill.degrade { color: var(--da-warn); }
@keyframes pulse { to { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .pill.running { animation: none; } }
[role=tablist] { display: flex; overflow-x: auto; border-bottom: 1px solid var(--da-line); }
[role=tab] { border: none; border-radius: 0; border-bottom: 2px solid transparent; padding: 10px 14px; color: var(--da-muted); white-space: nowrap; }
[role=tab][aria-selected=true] { color: var(--da-fg); border-bottom-color: var(--da-accent); font-weight: 600; }
.body { padding: 16px; max-height: 480px; overflow: auto; }
.body h4 { margin: 14px 0 6px; } .body ul { padding-left: 20px; margin: 6px 0; }
.score { font-size: 28px; font-weight: 700; } .muted { color: var(--da-muted); font-size: 13px; }
.issue { border-left: 3px solid var(--da-line); padding: 6px 10px; margin: 8px 0; }
.issue.haute { border-color: var(--da-bad); } .issue.moyenne { border-color: var(--da-warn); }
del { color: var(--da-bad); } ins { color: var(--da-ok); text-decoration: none; font-weight: 600; }
table { border-collapse: collapse; width: 100%; font-size: 14px; } td, th { border-bottom: 1px solid var(--da-line); padding: 6px; text-align: left; vertical-align: top; }
.bar { height: 6px; background: var(--da-line); border-radius: 3px; } .bar > i { display: block; height: 100%; border-radius: 3px; background: var(--da-accent); }
.footer { display: flex; gap: 8px; flex-wrap: wrap; padding: 12px; border-top: 1px solid var(--da-line); }
.local { padding: 8px 12px; font-size: 13px; color: var(--da-ok); border-bottom: 1px solid var(--da-line); }
.local.warn { color: var(--da-warn); }
.tag { display: inline-block; font-size: 12px; padding: 1px 8px; border-radius: 99px; background: var(--da-soft); color: var(--da-muted); }
.tag.ok { color: var(--da-ok); } .tag.warn { color: var(--da-warn); }
details { margin-top: 12px; } summary { cursor: pointer; color: var(--da-muted); }
.banner { padding: 8px 12px; background: var(--da-soft); color: var(--da-warn); font-size: 13px; }
pre { white-space: pre-wrap; font: inherit; }
`;

class DocAgentElement extends HTMLElement {
  connectedCallback() {
    this.endpoint = (this.getAttribute("endpoint") || SCRIPT_ORIGIN).replace(/\/$/, "");
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<style>${CSS}</style>
      <button class="launch" part="button">✨ Analyser avec DocAgent</button>
      <div class="live" aria-live="polite" style="position:absolute;left:-9999px"></div>
      <div class="panel" hidden></div>`;
    this.$ = (s) => this.shadowRoot.querySelector(s);
    this.$(".launch").addEventListener("click", () => this.analyze());
  }

  get targetEl() {
    const sel = this.getAttribute("target");
    return sel ? document.querySelector(sel) : null;
  }

  readText() {
    const el = this.targetEl;
    if (!el) return "";
    return "value" in el ? el.value : el.innerText;
  }

  announce(msg) { this.$(".live").textContent = msg; }

  async analyze() {
    const text = this.readText();
    if (!text.trim()) return this.announce("Rien à analyser : le champ est vide.");
    const agents = this.getAttribute("agents")?.split(",").map((s) => s.trim());
    this.report = null;
    this.runs = {};
    this.$(".launch").disabled = true;
    this.renderPanel();
    this.announce("Analyse en cours…");
    try {
      const res = await fetch(`${this.endpoint}/api/ia/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, agents }),
      });
      if (!res.ok) throw new Error((await res.json()).error || res.statusText);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const line = buf.slice(0, i).replace(/^data: /, "");
          buf = buf.slice(i + 2);
          if (line) this.onEvent(JSON.parse(line));
        }
      }
    } catch (e) {
      this.$(".panel").innerHTML = `<div class="body">Erreur : ${esc(e.message)}. Le serveur DocAgent est-il lancé ?</div>`;
    } finally {
      this.$(".launch").disabled = false;
    }
  }

  onEvent(e) {
    if (e.type === "agent_start") this.runs[e.agent] = { state: "running" };
    if (e.type === "agent_done") this.runs[e.agent] = { state: e.mode === "ia" ? "ia" : "degrade", ms: e.ms, reason: e.reason || e.served_by?.join(", "), tps: e.tokens_per_s };
    if (e.type === "done") {
      this.report = e.report;
      this.announce("Analyse terminée.");
      this.dispatchEvent(new CustomEvent("docagent:done", { detail: e.report, bubbles: true }));
    }
    if (e.type === "error") this.announce(`Erreur : ${e.message}`);
    this.renderPanel();
  }

  renderPanel() {
    const panel = this.$(".panel");
    panel.hidden = false;
    const pills = Object.keys(AGENT_LABELS)
      .filter((id) => this.runs[id])
      .map((id) => {
        const r = this.runs[id];
        const txt = r.state === "running" ? "en cours…" : r.state === "ia" ? `${(r.ms / 1000).toFixed(1)} s${r.tps ? ` · ${r.tps} tok/s` : ""}` : "sans modèle";
        return `<span class="pill ${r.state}" title="${esc(r.reason || "")}">${AGENT_LABELS[id]} : ${txt}</span>`;
      })
      .join("");
    if (!this.report) {
      panel.innerHTML = `<div class="agents">${pills || '<span class="pill running">Démarrage…</span>'}</div>`;
      return;
    }
    const degraded = !this.report.ai.available || Object.values(this.report.runs).some((r) => r.mode !== "ia");
    const tabs = [
      ["synthese", "Synthèse"], ["correcteur", "Corrections"], ["coherence", "Cohérence"],
      ["fiabilite", "Fiabilité"], ["structureur", "Données"], ["analyste", "Analyse"],
    ].filter(([id]) => this.report.results[id]);
    this.tab = tabs.some(([id]) => id === this.tab) ? this.tab : tabs[0]?.[0];
    const f = this.report.frugalite;
    panel.innerHTML = `
      <div class="local ${f.confidentialite === "internet" ? "warn" : ""}">${
        { machine: "🔒 Traitement 100 % local", "réseau privé": "🔒 Traitement sur les machines de l'équipe", internet: "⚠︎ Traitement par un serveur hors réseau privé" }[f.confidentialite]
      } · données envoyées hors de la machine : <strong>${esc(f.donnees_envoyees_hors_machine)}</strong> · ${f.tokens_generes} tokens générés en ${(f.duree_totale_ms / 1000).toFixed(1)} s${
        f.serveurs.length ? `<br><span class="muted">Exécuté par : ${f.serveurs.map(esc).join(" + ")}</span>` : ""
      }</div>
      <div class="agents">${pills}</div>
      ${degraded ? `<div class="banner">Mode dégradé : certains agents ont tourné sans modèle (${esc(this.report.ai.reason || "modèle momentanément indisponible")}). Les résultats sont plus simples mais le service continue.</div>` : ""}
      <div role="tablist" aria-label="Résultats DocAgent">${tabs
        .map(([id, label]) => `<button role="tab" id="tab-${id}" aria-selected="${id === this.tab}" aria-controls="tabpanel" tabindex="${id === this.tab ? 0 : -1}" data-tab="${id}">${label}</button>`)
        .join("")}</div>
      <div class="body" role="tabpanel" id="tabpanel" aria-labelledby="tab-${this.tab}" tabindex="0">${this.renderTab(this.tab)}</div>
      <div class="footer">
        <button data-export="md">⬇︎ Export Markdown</button>
        <button data-export="json">⬇︎ Export JSON</button>
      </div>`;
    panel.querySelectorAll("[role=tab]").forEach((b, i, all) => {
      b.addEventListener("click", () => { this.tab = b.dataset.tab; this.renderPanel(); this.$(`#tab-${this.tab}`).focus(); });
      b.addEventListener("keydown", (ev) => {
        const d = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
        if (d) { all[(i + d + all.length) % all.length].click(); }
      });
    });
    panel.querySelectorAll("[data-export]").forEach((b) =>
      b.addEventListener("click", () => window.open(`${this.endpoint}/api/ia/reports/${this.report.id}/export?format=${b.dataset.export}`, "_blank"))
    );
    panel.querySelector("[data-apply]")?.addEventListener("click", () => this.applyCorrection());
  }

  applyCorrection() {
    const el = this.targetEl;
    const fixed = this.report.results.correcteur?.texte_corrige;
    if (!el || !fixed) return;
    if ("value" in el) el.value = fixed;
    else el.innerText = fixed;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    this.announce("Texte corrigé appliqué.");
  }

  renderTab(id) {
    const r = this.report.results[id];
    const st = this.report.stats;
    switch (id) {
      case "synthese":
        return `<p><strong>${esc(r.tldr)}</strong></p><p>${esc(r.resume)}</p><h4>Points clés</h4><ul>${r.points_cles.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
      case "correcteur": {
        const editable = this.targetEl && ("value" in this.targetEl || this.targetEl.isContentEditable);
        return `<p class="muted">${r.corrections.length} modification(s) · lisibilité ${st.lisibilite_avant} → ${st.lisibilite_apres ?? "?"} /100</p>
          ${editable ? `<button data-apply>Appliquer le texte corrigé</button>` : ""}
          <ul>${r.corrections.map((c) => `<li><del>${esc(c.original)}</del> → <ins>${esc(c.correction)}</ins> <span class="muted">${esc(c.type)} : ${esc(c.explication)}</span></li>`).join("")}</ul>
          <h4>Texte corrigé</h4><pre>${esc(r.texte_corrige)}</pre>`;
      }
      case "coherence": {
        const v = r.verification ?? {};
        const verif =
          v.statut === "vérifié" ? `<span class="tag ok">✓ alertes relues par ${esc(v.par)}</span>`
          : v.statut === "non vérifié" ? `<span class="tag">non vérifié : ${esc(v.raison)}</span>` : "";
        const issue = (p, ecarte) => `<div class="issue ${ecarte ? "" : esc(p.gravite)}"><strong>${esc(p.type.replace("_", " "))}</strong> <span class="muted">(${esc(p.gravite)})</span>${
          p.verifie_par === "calcul" ? ' <span class="tag ok">🧮 vérifié par calcul</span>' : p.confirme ? ' <span class="tag ok">confirmé par 2 modèles</span>' : ""}<br>${esc(p.explication)}${p.extrait ? `<br><em>« ${esc(p.extrait)} »</em>` : ""}<br>→ ${esc(p.suggestion)}${
          p.source ? ` <span class="muted">source : ${esc(p.source)}</span>` : ""}${
          ecarte ? `<br><span class="muted">Écarté par le relecteur : ${esc(p.raison_ecart)}</span>` : p.commentaire_relecteur ? `<br><span class="muted">Relecteur : ${esc(p.commentaire_relecteur)}</span>` : ""}</div>`;
        return `<div class="score">${r.score_coherence}/100</div>
          <p class="muted">Détecté par ${esc(r.detecte_par)} ${verif} · score = ${esc(r.methode)}</p>
          ${r.problemes.length ? r.problemes.map((p) => issue(p)).join("") : "<p>Aucun problème confirmé.</p>"}
          ${r.ecartes?.length ? `<details><summary>${r.ecartes.length} alerte(s) écartée(s) par le second modèle</summary>${r.ecartes.map((p) => issue(p, true)).join("")}</details>` : ""}`;
      }
      case "fiabilite": {
        const deux = r.avis_independants === 2;
        return `<div class="score">${r.score_global}/100${r.incertitude_points != null ? ` <span class="muted">± ${r.incertitude_points}</span>` : ""} · ${esc(r.verdict)}</div>
          <p class="muted">${deux ? `Notes indépendantes de ${r.modeles.map(esc).join(" et ")}. ` : ""}Méthode : ${esc(r.methode)}.</p>
          <table><thead><tr><th>Critère</th><th>Poids</th><th>Note</th>${deux ? r.modeles.map((m) => `<th>${esc(m.split(" · ")[0])}</th>`).join("") : ""}<th>Pourquoi</th></tr></thead><tbody>${r.criteres
            .map((c) => `<tr><td>${esc(c.nom)}</td><td>${c.poids}</td><td>${c.score}/10<div class="bar"><i style="width:${c.score * 10}%"></i></div>${c.ecart >= 3 ? '<span class="tag warn">désaccord</span>' : ""}</td>${
              deux ? r.modeles.map((m) => `<td>${c.avis.find((a) => a.par === m)?.score ?? "—"}</td>`).join("") : ""
            }<td>${esc(c.justification)}${c.extraits?.length ? `<br><em class="muted">${c.extraits.map((x) => `« ${esc(x)} »`).join(" ")}</em>` : ""}</td></tr>`)
            .join("")}</tbody></table>
          ${r.incertitudes.length ? `<h4>Ce qui reste incertain</h4><ul>${r.incertitudes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`;
      }
      case "structureur":
        return `${r.champs.length ? `<h4>Champs</h4><table><tbody>${r.champs.map((c) => `<tr><th>${esc(c.cle)}</th><td>${esc(c.valeur)}</td><td class="muted">${esc(c.categorie)}</td></tr>`).join("")}</tbody></table>` : ""}
          ${r.dates.length ? `<h4>Chronologie</h4><ul>${r.dates.map((d) => `<li><strong>${esc(d.date)}</strong> : ${esc(d.evenement)}</li>`).join("")}</ul>` : ""}
          ${r.actions.length ? `<h4>Actions</h4><ul>${r.actions.map((a) => `<li>${esc(a.action)}${a.responsable ? ` — ${esc(a.responsable)}` : ""}${a.echeance ? ` <span class="muted">(${esc(a.echeance)})</span>` : ""}</li>`).join("")}</ul>` : ""}
          ${!r.champs.length && !r.dates.length && !r.actions.length ? "<p>Aucune donnée structurée trouvée.</p>" : ""}`;
      case "analyste":
        return `<table><tbody>${[["Titre", r.titre], ["Type", r.type_document], ["Langue", r.langue], ["Sujet", r.sujet], ["Public", r.public_cible], ["Ton", r.ton]].map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join("")}</tbody></table>
          ${r.sections.length ? `<h4>Sections</h4><ul>${r.sections.map((s) => `<li><strong>${esc(s.titre)}</strong>${s.resume ? ` — ${esc(s.resume)}` : ""}</li>`).join("")}</ul>` : ""}
          ${r.entites.length ? `<h4>Entités</h4><p>${r.entites.map((e) => `<span class="pill">${esc(e.type)} : ${esc(e.valeur)}</span>`).join(" ")}</p>` : ""}`;
    }
    return "";
  }
}

customElements.define("doc-agent", DocAgentElement);
