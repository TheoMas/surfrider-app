// <doc-agent> : widget à déposer dans n'importe quelle page du projet principal.
//
//   <script type="module" src="https://surfrider-app.nirox-server.com/docagent/docagent-widget.js"></script>
//   <doc-agent target="#mon-textarea"></doc-agent>
//
// Attributs :
//   target   sélecteur CSS de l'élément à analyser (textarea, input, contenteditable ou bloc de texte)
//   endpoint URL du serveur DocAgent (par défaut : l'origine du script)
//   agents   liste séparée par des virgules (par défaut : tous)
//
// Méthodes : analyze() (texte de la cible), analyzeFile(File) (.txt .md .pdf .docx, via /api/ia/verifier).
// Événements (bubbles) : docagent:start, docagent:agent {agent, etat, ms}, docagent:document {nom, texte…},
// docagent:done (rapport), docagent:erreur (message). Couleurs : variables --da-* (voir :host).
const SCRIPT_ORIGIN = new URL(import.meta.url).origin;

const AGENT_LABELS = {
  analyste: "Analyste", correcteur: "Correcteur", coherence: "Cohérence",
  structureur: "Structureur", fiabilite: "Fiabilité", synthese: "Synthèse",
};

const n = (x) => Number(x ?? 0).toLocaleString("fr-FR");
const sec = (ms) => `${(Number(ms ?? 0) / 1000).toFixed(1).replace(".", ",")} s`;
/** Mesures d'un agent : durée, tokens générés et lus, débit, modèle (désigné par son rôle en public). */
export function mesures(r, { avecModele = true } = {}) {
  if (!r) return "";
  const out = [sec(r.ms)];
  if (r.tokens) out.push(`${n(r.tokens)} tokens générés`);
  if (r.prompt_tokens) out.push(`${n(r.prompt_tokens)} lus`);
  if (r.tokens_per_s) out.push(`${String(r.tokens_per_s).replace(".", ",")} tok/s`);
  if (avecModele && r.served_by?.length) out.push(r.served_by.join(" + "));
  return out.join(" · ");
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const CSS = `
:host {
  /* Valeurs par défaut = tokens de la Surfrider App (tokens.css), repli codé seulement hors de l'appli. */
  --da-bg: var(--sf-surface, #fff); --da-fg: var(--sf-text, #1a3047); --da-muted: var(--sf-text-muted, #3f5267);
  --da-line: var(--sf-border, rgb(26 48 71 / .2)); --da-strong: var(--sf-border-strong, #1a3047);
  --da-accent: var(--sf-action, #0273be); --da-accent-text: var(--sf-action-text, #fff);
  --da-accent-hover: var(--sf-action-hover, #f07143); --da-accent-hover-text: var(--sf-action-hover-text, #1a3047);
  --da-ok: var(--sf-ok, #1b6e3c); --da-warn: var(--sf-warn, #8a4b00); --da-bad: var(--sf-bad, #b3261e);
  --da-soft: var(--sf-bg-soft, #eef8ff); --da-focus: var(--sf-focus, #1a3047); --da-radius: var(--sf-radius-btn, 4px);
  --da-tap: var(--sf-tap, 44px);
  font: inherit; color: var(--da-fg); display:block; }
/* Boutons alignés sur .sf-btn--ghost (secondaire, contour 2 px) et .sf-btn (principal) de l'appli. */
button { font: inherit; font-size: 15px; font-weight: 700; line-height: 1.2; cursor: pointer; border-radius: var(--da-radius); border: 0;
  box-shadow: inset 0 0 0 2px var(--da-strong); background: transparent; color: var(--da-fg); min-height: var(--da-tap); padding: 0 20px;
  transition: background-color .15s, color .15s, box-shadow .15s; }
button:hover { background: var(--da-accent-hover); color: var(--da-accent-hover-text); box-shadow: none; }
button:focus-visible, [role=tab]:focus-visible, .body:focus-visible { outline: 3px solid var(--da-focus); outline-offset: 2px; }
.launch { background: var(--da-accent); color: var(--da-accent-text); box-shadow: none; padding: 14px 24px; font-size: 16px; }
.launch:hover, .launch:focus-visible { background: var(--da-accent-hover); color: var(--da-accent-hover-text); }
.launch:active, button:active { transform: translateY(1px); }
.launch[disabled] { opacity: .6; cursor: progress; }
.panel { margin-top: 20px; border: 1px solid var(--da-line); border-radius: var(--da-radius); background: var(--da-bg); overflow: hidden; }
.agents { display: flex; flex-wrap: wrap; gap: 8px; padding: 14px; border-bottom: 1px solid var(--da-line); }
.pill { font-size: 13px; font-weight: 700; padding: 4px 12px; border-radius: 100px; background: var(--da-soft); color: var(--da-muted); }
.pill.running { color: var(--da-fg); }
.pill.ia { color: var(--da-ok); } .pill.degrade { color: var(--da-warn); }
@media (prefers-reduced-motion: no-preference) { .pill.running { animation: pulse 1s infinite alternate; } }
@keyframes pulse { to { opacity: .5; } }
.squelette { height: 12px; border-radius: 4px; background: var(--da-soft); margin: 14px; }
.squelette:nth-child(2) { width: 70%; } .squelette:nth-child(3) { width: 45%; }
[role=tablist] { display: flex; overflow-x: auto; border-bottom: 1px solid var(--da-line); }
[role=tab] { box-shadow: none; border-radius: 0; border-bottom: 3px solid transparent; padding: 0 16px; color: var(--da-muted); white-space: nowrap; }
[role=tab][aria-selected=true] { color: var(--da-fg); border-bottom-color: var(--da-accent); }
[role=tab]:hover { background: var(--da-soft); color: var(--da-fg); }
.body { padding: 18px; max-height: 520px; overflow: auto; line-height: 1.6; }
.body h4 { margin: 16px 0 6px; font-size: 15px; text-transform: uppercase; } .body ul { padding-left: 20px; margin: 6px 0; }
.score { font-size: 30px; font-weight: 700; } .muted { color: var(--da-muted); font-size: 14px; }
.issue { padding: 10px 12px; margin: 10px 0; background: var(--da-soft); border-radius: var(--da-radius); }
.issue > strong:first-child::before { content: ""; display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 8px; background: var(--da-muted); }
.issue.haute > strong:first-child::before { background: var(--da-bad); } .issue.moyenne > strong:first-child::before { background: var(--da-warn); }
del { color: var(--da-bad); } ins { color: var(--da-ok); text-decoration: none; font-weight: 700; }
table { border-collapse: collapse; width: 100%; font-size: 14px; } td, th { border-bottom: 1px solid var(--da-line); padding: 8px 6px; text-align: left; vertical-align: top; }
.bar { height: 6px; margin-top: 4px; } .bar > i { display: block; height: 100%; border-radius: 3px; background: var(--da-accent); }
.footer { display: flex; gap: 10px; flex-wrap: wrap; padding: 14px; border-top: 1px solid var(--da-line); }
.local { padding: 10px 14px; font-size: 14px; color: var(--da-ok); border-bottom: 1px solid var(--da-line); }
.local.warn { color: var(--da-warn); }
.tag { display: inline-block; font-size: 12px; font-weight: 700; padding: 2px 10px; border-radius: 100px; background: var(--da-soft); color: var(--da-muted); }
.tag.ok { color: var(--da-ok); } .tag.warn { color: var(--da-warn); }
details { margin-top: 12px; } summary { cursor: pointer; color: var(--da-muted); min-height: 44px; display: flex; align-items: center; }
.banner { padding: 10px 14px; background: var(--da-soft); color: var(--da-warn); font-size: 14px; }
pre { white-space: pre-wrap; font: inherit; }
`;

class DocAgentElement extends HTMLElement {
  connectedCallback() {
    this.endpoint = (this.getAttribute("endpoint") || SCRIPT_ORIGIN).replace(/\/$/, "");
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<style>${CSS}</style>
      <button class="launch" part="button">Analyser le texte</button>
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

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true })); }

  async analyze() {
    const text = this.readText();
    if (!text.trim()) return this.announce("Rien à analyser : le champ est vide.");
    const agents = this.getAttribute("agents")?.split(",").map((s) => s.trim());
    return this.stream(`${this.endpoint}/api/ia/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, agents }),
    });
  }

  /** Document (.txt .md .pdf .docx) : le serveur en extrait le texte puis lance le même pipeline. */
  async analyzeFile(file) {
    const fd = new FormData();
    fd.append("fichier", file, file.name);
    return this.stream(`${this.endpoint}/api/ia/verifier`, { method: "POST", body: fd });
  }

  async stream(url, init) {
    this.report = null;
    this.runs = {};
    this.debut = Date.now();
    this.$(".launch").disabled = true;
    this.renderPanel();
    this.announce("Analyse en cours…");
    this.emit("docagent:start");
    try {
      const res = await fetch(url, init);
      if (!res.ok) {
        const err = new Error((await res.json().catch(() => ({}))).error || `Erreur ${res.status} : ${res.statusText}`);
        err.status = res.status;
        err.retryAfter = Number(res.headers.get("Retry-After")) || null;
        throw err;
      }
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
      this.$(".panel").innerHTML = `<div class="body" role="alert">${esc(e.message)}</div>`;
      this.announce(e.message);
      this.emit("docagent:erreur", e.message);
      this.emit("docagent:refus", { message: e.message, status: e.status ?? null, retryAfter: e.retryAfter ?? null });
    } finally {
      this.$(".launch").disabled = false;
    }
  }

  onEvent(e) {
    if (e.type === "document") {
      const el = this.targetEl;
      if (el) { if ("value" in el) el.value = e.texte; else el.innerText = e.texte; }
      this.emit("docagent:document", e);
    }
    if (e.type === "agent_start") {
      this.runs[e.agent] = { state: "running", debut: Date.now() };
      this.emit("docagent:agent", { agent: e.agent, etat: "running", debut: this.runs[e.agent].debut });
      this.chrono();
    }
    if (e.type === "agent_done") {
      const state = e.mode === "ia" ? "ia" : e.mode === "annulé" ? "annule" : "degrade";
      const { ms, tokens, prompt_tokens, tokens_per_s, served_by, reason } = e;
      this.runs[e.agent] = { state, ms, tokens, prompt_tokens, tokens_per_s, served_by, reason };
      this.emit("docagent:agent", { agent: e.agent, etat: state, ...this.runs[e.agent] });
    }
    if (e.type === "done") {
      this.report = e.report;
      this.announce("Analyse terminée.");
      this.emit("docagent:done", e.report);
    }
    if (e.type === "error") { this.announce(`Erreur : ${e.message}`); this.emit("docagent:erreur", e.message); }
    this.renderPanel();
  }

  /** Tant qu'un agent tourne, son temps défile (toutes les 200 ms). */
  chrono() {
    if (this.tic) return;
    this.tic = setInterval(() => {
      if (!Object.values(this.runs).some((r) => r.state === "running") || this.report) { clearInterval(this.tic); this.tic = null; return; }
      if (!this.report) this.renderPanel();
    }, 200);
  }

  /** Totaux en direct : agents terminés, tokens générés et lus, temps écoulé. */
  totaux() {
    const runs = Object.values(this.runs);
    const finis = runs.filter((r) => r.state !== "running");
    return {
      finis: finis.length, total: runs.length,
      tokens: finis.reduce((a, r) => a + (r.tokens ?? 0), 0),
      lus: finis.reduce((a, r) => a + (r.prompt_tokens ?? 0), 0),
      ms: this.debut ? Date.now() - this.debut : 0,
    };
  }

  renderPanel() {
    const panel = this.$(".panel");
    panel.hidden = false;
    const pills = Object.keys(AGENT_LABELS)
      .filter((id) => this.runs[id])
      .map((id) => {
        const r = this.runs[id];
        const txt = r.state === "running" ? `en cours · ${sec(Date.now() - r.debut)}`
          : r.state === "ia" ? mesures(r, { avecModele: false })
          : r.state === "annule" ? "annulé" : `règles simples · ${sec(r.ms)}`;
        return `<span class="pill ${r.state}" title="${esc(r.state === "ia" ? (r.served_by ?? []).join(" + ") : r.reason || "")}">${AGENT_LABELS[id]} : ${txt}</span>`;
      })
      .join("");
    if (!this.report) {
      const t = this.totaux();
      panel.innerHTML = `<div class="local">En cours · ${t.finis}/${t.total || "?"} agents terminés · ${n(t.tokens)} tokens générés · ${n(t.lus)} lus · ${sec(t.ms)}</div>
        <div class="agents">${pills || '<span class="pill running">Démarrage</span>'}</div><div aria-hidden="true"><div class="squelette"></div><div class="squelette"></div><div class="squelette"></div></div>`;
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
        { machine: "Traitement local", "réseau privé": "Traitement sur les machines de l'équipe, rien ne part ailleurs", internet: "Attention : traitement par un serveur hors réseau privé" }[f.confidentialite]
      } · données envoyées hors de la machine : <strong>${esc(f.donnees_envoyees_hors_machine)}</strong> · ${n(f.tokens_generes)} tokens générés, ${n(f.tokens_lus)} lus, en ${sec(f.duree_totale_ms)}${
        f.serveurs?.length ? `<br><span class="muted">Exécuté par : ${f.serveurs.map(esc).join(" + ")}</span>` : ""
      }</div>
      <div class="agents">${pills}</div>
      ${degraded ? `<div class="banner">Mode dégradé : certains agents ont tourné sans modèle (${esc(this.report.ai.reason || "modèle momentanément indisponible")}). Les résultats sont plus simples mais le service continue.</div>` : ""}
      <div role="tablist" aria-label="Résultats DocAgent">${tabs
        .map(([id, label]) => `<button role="tab" id="tab-${id}" aria-selected="${id === this.tab}" aria-controls="tabpanel" tabindex="${id === this.tab ? 0 : -1}" data-tab="${id}">${label}</button>`)
        .join("")}</div>
      <div class="body" role="tabpanel" id="tabpanel" aria-labelledby="tab-${this.tab}" tabindex="0">${this.renderTab(this.tab)}</div>
      <div class="footer">
        <button data-export="md">Télécharger en Markdown</button>
        <button data-export="json">Télécharger en JSON</button>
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
          v.statut === "vérifié" ? `<span class="tag ok">alertes relues par ${esc(v.par)}</span>`
          : v.statut === "non vérifié" ? `<span class="tag">non vérifié : ${esc(v.raison)}</span>` : "";
        const issue = (p, ecarte) => `<div class="issue ${ecarte ? "" : esc(p.gravite)}"><strong>${esc(p.type.replace("_", " "))}</strong> <span class="muted">(${esc(p.gravite)})</span>${
          p.verifie_par === "calcul" ? ' <span class="tag ok">vérifié par calcul</span>' : p.confirme ? ' <span class="tag ok">confirmé par 2 modèles</span>' : ""}<br>${esc(p.explication)}${p.extrait ? `<br><em>« ${esc(p.extrait)} »</em>` : ""}<br>→ ${esc(p.suggestion)}${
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
              deux ? r.modeles.map((m) => `<td>${c.avis.find((a) => a.par === m)?.score ?? "-"}</td>`).join("") : ""
            }<td>${esc(c.justification)}${c.extraits?.length ? `<br><em class="muted">${c.extraits.map((x) => `« ${esc(x)} »`).join(" ")}</em>` : ""}</td></tr>`)
            .join("")}</tbody></table>
          ${r.incertitudes.length ? `<h4>Ce qui reste incertain</h4><ul>${r.incertitudes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`;
      }
      case "structureur":
        return `${r.champs.length ? `<h4>Champs</h4><table><tbody>${r.champs.map((c) => `<tr><th>${esc(c.cle)}</th><td>${esc(c.valeur)}</td><td class="muted">${esc(c.categorie)}</td></tr>`).join("")}</tbody></table>` : ""}
          ${r.dates.length ? `<h4>Chronologie</h4><ul>${r.dates.map((d) => `<li><strong>${esc(d.date)}</strong> : ${esc(d.evenement)}</li>`).join("")}</ul>` : ""}
          ${r.actions.length ? `<h4>Actions</h4><ul>${r.actions.map((a) => `<li>${esc(a.action)}${a.responsable ? ` : ${esc(a.responsable)}` : ""}${a.echeance ? ` <span class="muted">(${esc(a.echeance)})</span>` : ""}</li>`).join("")}</ul>` : ""}
          ${!r.champs.length && !r.dates.length && !r.actions.length ? "<p>Aucune donnée structurée trouvée.</p>" : ""}`;
      case "analyste":
        return `<table><tbody>${[["Titre", r.titre], ["Type", r.type_document], ["Langue", r.langue], ["Sujet", r.sujet], ["Public", r.public_cible], ["Ton", r.ton]].map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join("")}</tbody></table>
          ${r.sections.length ? `<h4>Sections</h4><ul>${r.sections.map((s) => `<li><strong>${esc(s.titre)}</strong>${s.resume ? ` : ${esc(s.resume)}` : ""}</li>`).join("")}</ul>` : ""}
          ${r.entites.length ? `<h4>Entités</h4><p>${r.entites.map((e) => `<span class="pill">${esc(e.type)} : ${esc(e.valeur)}</span>`).join(" ")}</p>` : ""}`;
    }
    return "";
  }
}

customElements.define("doc-agent", DocAgentElement);
