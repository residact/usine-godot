// Petits outils d'interface : création d'éléments, Markdown assaini, formats, toasts, modales.
import { marked } from "/vendor/marked.esm.js";
import { icon } from "./icons.js";

export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  if (props && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  let value;
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = (el.className ? el.className + " " : "") + v;
      else if (k === "value") value = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "dataset") Object.assign(el.dataset, v);
      else if (k === "style" && typeof v === "object") {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith("--")) el.style.setProperty(sk, sv); else el.style[sk] = sv;
        }
      }
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  if (value !== undefined) el.value = value;
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Vide l'élément puis y ajoute les enfants (null/false ignorés, tableaux aplatis). */
export function fill(el, ...children) {
  return append(clear(el), children);
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

/* ---------- Markdown assaini ---------- */

const FORBIDDEN = new Set(["SCRIPT", "IFRAME", "OBJECT", "EMBED", "STYLE", "LINK", "META", "BASE", "FORM",
  "FRAME", "FRAMESET", "SVG", "MATH", "TEMPLATE", "NOSCRIPT", "BUTTON", "TEXTAREA", "SELECT"]);
const URL_ATTRS = new Set(["href", "src", "xlink:href", "action", "formaction", "poster", "background"]);

export function sanitize(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const walker = [...tpl.content.querySelectorAll("*")];
  for (const node of walker) {
    if (FORBIDDEN.has(node.tagName)) { node.remove(); continue; }
    if (node.tagName === "INPUT" && node.getAttribute("type") !== "checkbox") { node.remove(); continue; }
    for (const attr of [...node.attributes]) {
      const n = attr.name.toLowerCase();
      const v = attr.value.trim().toLowerCase();
      if (n.startsWith("on") || n === "style" || n === "srcdoc") node.removeAttribute(attr.name);
      else if (URL_ATTRS.has(n) && (/^(javascript|vbscript):/.test(v) || (v.startsWith("data:") && !v.startsWith("data:image/"))))
        node.removeAttribute(attr.name);
    }
    if (node.tagName === "A") { node.setAttribute("target", "_blank"); node.setAttribute("rel", "noopener noreferrer"); }
    if (node.tagName === "INPUT") node.setAttribute("disabled", "");
  }
  return tpl.content;
}

export function md(text, cls = "") {
  const el = h("div.md" + (cls ? "." + cls : ""));
  try {
    el.append(sanitize(marked.parse(text || "", { gfm: true, async: false })));
  } catch {
    el.append(h("pre", text || ""));
  }
  return el;
}

/* ---------- Formats ---------- */

export function fmtTime(ms) {
  return new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
export function fmtDateTime(v) {
  const d = new Date(v);
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) + " " +
    d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}
export function fmtDur(ms) {
  if (ms == null || !isFinite(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}
export function fmtAgo(v) {
  const ms = Date.now() - new Date(v).getTime();
  if (ms < 60_000) return "à l'instant";
  if (ms < 3_600_000) return `il y a ${Math.floor(ms / 60_000)} min`;
  if (ms < 86_400_000) return `il y a ${Math.floor(ms / 3_600_000)} h`;
  return `il y a ${Math.floor(ms / 86_400_000)} j`;
}
export function fmtTokens(n) {
  if (n == null) return "—";
  if (n < 1000) return String(n);
  if (n < 1_000_000) return (n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(".", ",") + "\u202fk";
  return (n / 1_000_000).toFixed(2).replace(".", ",") + "\u202fM";
}
export function splitList(s) {
  return String(s || "").split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
}
export function splitComma(s) {
  return String(s || "").split(/[,;]/).map((x) => x.trim()).filter(Boolean);
}
export function splitLines(s) {
  return String(s || "").split("\n").map((x) => x.trim()).filter(Boolean);
}

/* ---------- Domaine : statuts, phases ---------- */

export const PHASES = ["preparation", "travail", "controles", "relecture", "integration"];
export const PHASE_LABELS = {
  preparation: "Préparation", travail: "Travail", controles: "Contrôles", relecture: "Relecture",
  integration: "Intégration", fini: "Fini", echec: "Échec",
};
export const RUN_STATUS = { running: "en cours", ok: "réussi", ko: "échec", aborted: "arrêté" };
export const IN_FACTORY = ["en_cours", "verification", "revue"];

/* ---------- Domaine : phases du projet ---------- */

export const PROJECT_PHASE = {
  conception: "Conception", validation_conception: "Validation", architecture: "Architecture", production: "Production",
};
export const IN_DESIGN = ["conception", "validation_conception"];

export function projectPhaseBadge(phase) {
  return h("span.badge.pphase.pphase-" + (phase || "inconnue"), PROJECT_PHASE[phase] || "Phase inconnue");
}

/** Bandeau « les tickets partiront plus tard » (null en production). */
export function phaseNotice(phase, cycle = 1) {
  if (IN_DESIGN.includes(phase) && cycle >= 2) {
    return h("div.note.phase-note.cc-cycle-note",
      `Cycle ${cycle} de conception en cours : la production continue sur les jalons ouverts ; les nouveaux jalons arriveront après l'approbation. `,
      h("a.link", { href: "#/conception" }, "Aller à la conception"));
  }
  if (IN_DESIGN.includes(phase)) {
    return h("div.note.phase-note",
      phase === "conception" ? "Conception en cours : " : "Conception soumise, elle attend ton approbation : ",
      "aucun ticket ne part tant que la conception n'est pas approuvée. ",
      h("a.link", { href: "#/conception" }, "Aller à la conception"));
  }
  if (phase === "architecture") {
    return h("div.note.phase-note",
      "Architecture : seul le ticket d'architecture tourne ; le pilote découpera les jalons en tickets ensuite. ",
      h("a.link", { href: "#/conception" }, "Voir la conception"));
  }
  return null;
}

/* ---------- Domaine : jalons ---------- */

export const MS_STATUS = { a_venir: "à venir", en_cours: "en cours", test_humain: "test humain", valide: "validé" };

/** Pastille d'état de la porte d'un jalon. */
export function gatePill(status) {
  return h("span.gate.gate-" + (status || "a_venir"), MS_STATUS[status] || status || "à venir");
}

/** Jalon courant : le premier en cours ou en test humain, sinon le premier à venir. */
export function currentMilestone(milestones) {
  return milestones.find((m) => m.status === "en_cours" || m.status === "test_humain")
    ?? milestones.find((m) => m.status === "a_venir") ?? null;
}

/**
 * Barre segmentée : `parts` = [{ n, color, label? }] cumulés sur `total` ; au plus `max` cases
 * (au-delà, chaque case représente plusieurs tickets et prend la couleur de la part majoritaire).
 */
export function segBar(parts, total, { max = 32, title = "" } = {}) {
  const cells = Math.max(1, Math.min(total || 1, max));
  const bar = h("div.segbar", { title });
  if (!total) { for (let i = 0; i < Math.min(cells, 12); i++) bar.append(h("i")); bar.classList.add("none"); return bar; }
  const bounds = [];
  let acc = 0;
  for (const p of parts) { acc += p.n; bounds.push([acc, p]); }
  for (let i = 0; i < cells; i++) {
    const mid = ((i + 0.5) / cells) * total;
    const part = bounds.find(([b]) => mid < b)?.[1];
    bar.append(h("i", part ? { style: { "--c": part.color }, class: "on" } : null));
  }
  return bar;
}

/** Tuile de statistique : grand chiffre et légende. */
export function statTile(value, label, cls = "") {
  return h("div.stat" + (cls ? "." + cls : ""), h("div.stat-value", value), h("div.stat-label", label));
}

/** Libellé de section en capitales espacées, avec un complément à droite. */
export function sectionLabel(text, ...right) {
  return h("div.section-label", h("span", text), right.length ? h("span.section-label-right", ...right) : null);
}

export function statusInfo(config, id) {
  return config.statuses.find((s) => s.id === id) || { id, label: id, color: "#888" };
}
export function typeLabel(config, id) {
  return config.types.find((t) => t.id === id)?.label || id;
}
export function statusPill(config, id) {
  const s = statusInfo(config, id);
  return h("span.pill.status", { style: { "--c": s.color } }, s.label);
}

export function phaseBar(run, withLabels = false) {
  const failed = run.status === "ko" || run.status === "aborted" || run.phase === "echec";
  const at = failed ? run.failedPhase : run.phase;
  const idx = run.phase === "fini" ? PHASES.length : PHASES.indexOf(at);
  const times = run.phaseTimes || {};
  const bar = h("div.phasebar" + (withLabels ? ".labels" : ""));
  PHASES.forEach((p, i) => {
    let st = i < idx ? "done" : i === idx ? "current" : "todo";
    if (failed && i === idx) st = run.status === "aborted" ? "todo" : "fail";
    // Durée de la phase : jusqu'à l'entrée dans la suivante, ou jusqu'à maintenant / la fin du run.
    const start = times[p];
    const nextStart = PHASES.slice(i + 1).map((q) => times[q]).find((x) => x !== undefined);
    const end = nextStart ?? (i === idx ? (run.endedAt ?? Date.now()) : undefined);
    const dur = start !== undefined && end !== undefined ? ` · ${Math.max(0, Math.round((end - start) / 1000))} s` : "";
    bar.append(h("div.seg." + st, { title: PHASE_LABELS[p] + dur }, withLabels ? PHASE_LABELS[p] : null));
  });
  return bar;
}

/* ---------- Toasts, modales, visionneuse ---------- */

export function toast(message, kind = "info") {
  const host = document.getElementById("toasts");
  const t = h("div.toast." + kind, h("span.toast-dot"), h("span", message));
  host.append(t);
  setTimeout(() => t.classList.add("out"), kind === "error" ? 6000 : 3000);
  setTimeout(() => t.remove(), kind === "error" ? 6500 : 3500);
}

export function modal({ title, body, actions = [], wide = false, onClose }) {
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.remove();
    document.removeEventListener("keydown", onKey, true);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  const box = h("div.modal" + (wide ? ".wide" : ""),
    h("div.modal-head", h("h2", title), h("button.icon-btn", { onclick: close, title: "Fermer (Échap)", type: "button" }, icon("x", 18))),
    h("div.modal-body", body),
    h("div.modal-foot", actions.map((a) => h("button.btn" + (a.kind ? "." + a.kind : ""), {
      onclick: () => a.onClick(close), type: "button",
    }, a.label))));
  const overlay = h("div.overlay", { onmousedown: (e) => { if (e.target === overlay) close(); } }, box);
  document.body.append(overlay);
  document.addEventListener("keydown", onKey, true);
  setTimeout(() => box.querySelector("input, textarea, select")?.focus(), 0);
  return close;
}

export function confirmBox(title, text, label, kind = "danger") {
  return new Promise((resolve) => {
    let done = false;
    const close = modal({
      title, body: h("p", text),
      onClose: () => { if (!done) resolve(false); },
      actions: [
        { label: "Annuler", onClick: (c) => { done = true; c(); resolve(false); } },
        { label, kind, onClick: (c) => { done = true; c(); resolve(true); } },
      ],
    });
    void close; void done;
  });
}

export function lightbox(src) {
  const ov = h("div.overlay.lightbox", { onclick: () => ov.remove() }, h("img", { src, alt: "capture" }));
  document.body.append(ov);
}

export function thumbs(urls) {
  if (!urls?.length) return null;
  return h("div.thumbs", urls.map((u) => h("img.thumb", { src: u, loading: "lazy", alt: "capture", onclick: (e) => { e.stopPropagation(); lightbox(u); } })));
}

/** <details> dont l'état ouvert survit aux re-rendus (clé stable). */
export function det(key, openKeys, summary, ...body) {
  const d = h("details", { dataset: { key } }, h("summary", summary), ...body);
  if (openKeys?.has(key)) d.open = true;
  d.addEventListener("toggle", () => { if (!openKeys) return; d.open ? openKeys.add(key) : openKeys.delete(key); });
  return d;
}

export function empty(text) {
  return h("div.empty", text);
}

/** Met à jour tous les compteurs « depuis » (data-since en ms epoch). */
export function tickElapsed() {
  const now = Date.now();
  for (const el of document.querySelectorAll("[data-since]")) el.textContent = fmtDur(now - Number(el.dataset.since));
}
