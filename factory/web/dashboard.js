// Vue Usine : serveur de modèles, commandes, métriques, tickets actifs, jalons, fil d'événements.
import { api, store } from "./api.js";
import { h, fill, toast, phaseBar, fmtDur, fmtTokens, PHASE_LABELS, statusPill, phaseNotice, gatePill, currentMilestone } from "./ui.js";
import { timelineList, verdictBadge } from "./runs.js";
import { openContinueModal, cycleOf } from "./continue.js";
import { icon } from "./icons.js";
const LEVELS = [["info", "Info"], ["ok", "Succès"], ["warn", "Alertes"], ["error", "Erreurs"]];

export function mountDashboard(root) {
  const sections = {
    notice: h("div.dash-notice"), model: h("section.panel"), control: h("section.panel"), metrics: h("section.panel.metrics-panel"),
    running: h("section.panel"), milestones: h("section.panel"), timeline: h("section.panel.timeline-panel"),
  };
  const sigs = {};
  const levels = new Set(["info", "ok", "warn", "error"]);
  const noFactory = h("div.empty", { hidden: true }, "Aucun projet ouvert : l'usine n'a rien à faire tourner.");
  const grid = h("div.dash-grid",
    h("div.dash-top", sections.model, sections.control, sections.metrics),
    sections.running,
    h("div.dash-bottom", sections.milestones, sections.timeline));
  root.append(h("div.dashboard",
    h("div.view-head", { style: { padding: "0 0 2px" } }, h("h2", "Usine"), h("span.sub", "Serveur de modèles, ouvriers, métriques, jalons et événements en direct.")),
    sections.notice, noFactory, grid));

  /** Ne re-rend une section que si ses données ont changé (évite de casser un clic en cours). */
  function section(name, data, fn) {
    const sig = JSON.stringify(data);
    if (sigs[name] === sig) return;
    sigs[name] = sig;
    const scrollTop = sections[name].querySelector(".tl-scroll")?.scrollTop || 0;
    fill(sections[name], ...[fn(data)].flat());
    const sc = sections[name].querySelector(".tl-scroll");
    if (sc) sc.scrollTop = scrollTop;
  }

  function render() {
    const { factory: f, tickets, milestones, timeline } = store.state;
    const phase = store.phase;
    section("notice", [phase, store.state.conception?.cycle], () => phaseNotice(phase, store.state.conception?.cycle ?? 1));
    noFactory.hidden = !!f;
    grid.hidden = !f;
    if (!f) return;
    section("model", f.model, renderModel);
    section("control", { paused: f.paused, parallel: f.parallel, running: f.running.length }, renderControl);
    section("metrics", f.metrics, renderMetrics);
    const active = f.running.map((id) => tickets.find((t) => t.id === id)).filter(Boolean);
    section("running", active.map((t) => [t.id, t.title, t.status, t.run]), () => renderRunning(active));
    section("milestones", [milestones, phase, cycleOf(store.state.conception)], () => renderMilestones(milestones));
    section("timeline", [timeline.length, timeline.at(-1)?.at, [...levels]], () => renderTimeline(timeline));
  }

  function renderModel(m) {
    return [
      h("h3", "Serveur de modèles"),
      h("div.big-state." + (m.ok ? "ok" : "err"), m.ok ? "Joignable" : "Injoignable"),
      h("div.mono.muted.small", m.url),
      m.error ? h("div.error-box.small", m.error) : null,
      m.models.length ? h("ul.models", m.models.map((x) => h("li.mono", x))) : h("div.muted", "Aucun modèle annoncé."),
    ];
  }

  function renderControl(c) {
    const toggle = h("button.btn" + (c.paused ? ".primary" : ".warn"), {
      onclick: async () => {
        toggle.disabled = true;
        try {
          store.state.factory = await api.factory(c.paused ? "resume" : "pause");
          store.emit("state");
        } catch (e) { toast(e.message, "error"); toggle.disabled = false; }
      },
    }, c.paused ? "Reprendre" : "Mettre en pause");
    const par = h("select", {
      value: String(c.parallel),
      onchange: async (e) => {
        try {
          store.state.factory = await api.setParallel(Number(e.target.value));
          store.emit("state");
          toast(`Parallélisme : ${e.target.value}`, "ok");
        } catch (err) { toast(err.message, "error"); delete sigs.control; render(); }
      },
    }, [1, 2, 3, 4, 5, 6, 7, 8].map((n) => h("option", { value: String(n) }, String(n))));
    return [
      h("h3", "Usine"),
      h("div.big-state." + (c.paused ? "warn" : "ok"), c.paused ? "En pause" : "En marche"),
      h("div.muted.small", c.paused ? "Aucun nouveau ticket ne sera pris ; les ouvriers en cours terminent." : `${c.running} ouvrier(s) au travail`),
      h("div.control-row", toggle),
      h("label.control-row", h("span", "Ouvriers simultanés"), par),
    ];
  }

  function renderMetrics(m) {
    const tile = (label, value, cls = "") => h("div.tile" + cls, h("div.tile-value", value), h("div.tile-label", label));
    return [
      h("h3", "Métriques"),
      h("div.tiles",
        tile("Terminés", String(m.done), ".ok"),
        tile("Échecs", String(m.failed), m.failed ? ".err" : ""),
        tile("Réussite au 1er essai", m.firstTryRate == null ? "—" : `${Math.round(m.firstTryRate * 100)} %`),
        tile("Durée médiane", m.medianMinutes == null ? "—" : `${m.medianMinutes.toFixed(1).replace(".", ",")} min`),
        tile("Jetons entrée", fmtTokens(m.tokensIn)),
        tile("Jetons sortie", fmtTokens(m.tokensOut))),
    ];
  }

  function renderRunning(active) {
    const cfg = store.config;
    return [
      h("h3", "En cours maintenant ", h("span.muted", `${active.length}`)),
      active.length ? h("div.running-grid", active.map((t) => {
        const r = t.run;
        return h("article.run-tile",
          h("div.card-head", h("a.tid.link", { href: `#/ticket/${t.id}` }, t.id), statusPill(cfg, t.status), h("span.spacer"),
            r ? h("span.mono.muted", { dataset: { since: r.startedAt } }, fmtDur(Date.now() - r.startedAt)) : null),
          h("a.run-title", { href: `#/ticket/${t.id}` }, t.title),
          r ? [
            h("div.run-line", h("span.phase", PHASE_LABELS[r.phase] || r.phase), h("span.muted", `essai ${r.attempt} · ${r.worker.model}`)),
            phaseBar(r, true),
            r.reviews.length ? h("div.rev-chips", r.reviews.map((rv) => h("span.rev-chip", rv.label, " ", verdictBadge(rv)))) : null,
            h("div.run-links",
              r.worker.conversationId != null ? h("a.link", { href: `#/conversation/${r.worker.conversationId}` }, "Suivre l'ouvrier") : null,
              h("span.muted.small", `jetons ${fmtTokens(r.tokens.input)} / ${fmtTokens(r.tokens.output)}`)),
          ] : h("div.muted", "Préparation…"));
      })) : h("div.empty", store.state.factory.paused ? "Usine en pause." : "Aucun ticket en cours : l'usine attend des tickets prêts."),
    ];
  }

  function renderMilestones(ms) {
    const cur = currentMilestone(ms);
    const prod = store.phase === "production";
    return [
      h("div.section-head", h("h3", "Jalons ", h("span.muted", `cycle ${cycleOf(store.state.conception)}`)), h("span.spacer"),
        h("a.btn.small.ghost", { href: "#/arbre", title: "Vue en arbre du projet" }, icon("tree", 13), "Arbre"),
        prod ? h("button.btn.small", { type: "button", onclick: openContinueModal, title: "Ouvrir un nouveau cycle de conception" }, icon("sparkles", 13), "Continuer le jeu") : null),
      ms.length ? h("div.milestones", ms.map((m) => {
        const pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
        return h("a.ms-row.ms-" + m.status + (cur?.id === m.id ? ".current" : ""), { href: `#/tickets?m=${encodeURIComponent(m.id)}` },
          h("div.ms-head", h("strong", m.id), h("span.ms-title", { title: m.title }, m.title), h("span.spacer"),
            h("span.mono.muted.small", `${m.done}/${m.total}`), gatePill(m.status)),
          h("div.ms-bar", h("div.ms-fill", { style: { width: pct + "%" } })));
      })) : h("div.empty", "Aucun jalon."),
    ];
  }

  function renderTimeline(tl) {
    const filters = h("div.level-filters", LEVELS.map(([lv, label]) => h("label.lvl-" + lv,
      h("input", { type: "checkbox", checked: levels.has(lv), onchange: (e) => { e.target.checked ? levels.add(lv) : levels.delete(lv); render(); } }),
      " ", label)));
    const events = tl.filter((e) => levels.has(e.level)).slice(-200).reverse();
    return [
      h("div.section-head", h("h3", "Fil d'événements"), h("span.spacer"), filters),
      events.length ? h("div.tl-scroll", timelineList(events)) : h("div.empty", "Rien pour l'instant."),
    ];
  }

  render();
  return {
    update(kind) { if (kind === "state" || kind === "timeline") render(); },
    unmount() {},
  };
}
