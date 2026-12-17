// Onglet Assets : galerie des assets du jeu (puces par type, recherche, tri, vignettes réelles), page de détail
// (grande visionneuse, informations, frise des versions, comparaison A/B au curseur), ateliers où un agent
// modifie ou crée un asset avec toi (« Modifier avec l'agent », « Nouvel asset »).
import { api, store, fileUrl, assetRevUrl, isMissingRoute, RESTART_HINT } from "./api.js";
import { h, fill, clear, toast, modal, fmtDateTime, fmtAgo } from "./ui.js";
import { icon } from "./icons.js";
import { imageAttacher } from "./images.js";
import {
  assetViewer, viewer3d, thumbnail3d, extOf, fmtBytes, fmtMeters, downloadBlob, IMAGE_EXT, TEXT_EXT,
} from "./viewer3d.js";

export const KINDS = [
  ["modele", "Modèles", "box"], ["texture", "Textures", "image"], ["materiau", "Matériaux", "palette"], ["shader", "Shaders", "code"],
  ["effet", "Effets", "flame"], ["son", "Sons", "music"], ["source", "Sources", "file"],
];
export const KIND_LABEL = { modele: "Modèle 3D", texture: "Texture", materiau: "Matériau", shader: "Shader", effet: "Effet", son: "Son", source: "Source" };
export const KIND_ICON = Object.fromEntries(KINDS.map(([k, , i]) => [k, i]));
export const ATELIER_STATUT = { preparation: "préparation", en_cours: "en cours", valide: "validé", abandonne: "abandonné" };
const SORTS = [["recent", "Plus récents"], ["nom", "Nom"], ["taille", "Taille"], ["versions", "Versions"]];
export const baseName = (p) => p.split("/").pop();
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const isImage = (ext) => IMAGE_EXT.has(ext);
const nf = (n) => Number(n).toLocaleString("fr-FR");

/**
 * Widget réutilisable de simplification de maillage (.glb via gltfpack) : presets, curseur 10-100 %,
 * mode agressif, aperçu 3D A/B et compteur avant/après (triangles, sommets, taille).
 */
export function createSimplifyWidget({ optional = false, defaultEnabled = !optional, initialRatio = 0.5, info = null, size = 0, previewFn, sourceUrlFn } = {}) {
  const budget = store.config?.budgets?.assets;
  const overTri = !!(info?.triangles && budget?.maxTriangles && info.triangles > budget.maxTriangles);
  const overSize = !!(size && budget?.maxGlbKb && size > budget.maxGlbKb * 1024);
  const overBudget = overTri || overSize;
  const suggested = overTri ? Math.max(0.1, Math.min(0.9, Math.round((budget.maxTriangles / info.triangles) * 20) / 20)) : initialRatio;
  let enabled = overBudget ? true : defaultEnabled;
  let ratio = overBudget ? suggested : initialRatio;
  let agressif = false;
  let cmp = null;

  const pctOut = h("span.mono.at-val", `${Math.round(ratio * 100)} %`);
  const slider = h("input", {
    type: "range", min: "10", max: "100", step: "5", value: String(Math.round(ratio * 100)),
    oninput: (e) => { ratio = Number(e.target.value) / 100; pctOut.textContent = `${Math.round(ratio * 100)} %`; syncPresets(); },
  });
  const aggCheck = h("input", { type: "checkbox", onchange: (e) => { agressif = e.target.checked; } });
  const statsBox = h("div.simp-stats", { hidden: true });
  const previewBox = h("div.simp-preview", { hidden: true });
  const prevBtn = h("button.btn.small.ghost", { type: "button", onclick: runPreview }, icon("compare", 13), "Prévisualiser & mesurer");

  const presets = [["0.25", "25 % Léger"], ["0.5", "50 % Moyen"], ["0.75", "75 % Fin"], ...(optional ? [] : [["0.9", "90 % Très fin"]])].map(([v, lbl]) => {
    const b = h("button.btn.small.ghost", {
      type: "button",
      onclick: () => { ratio = Number(v); slider.value = String(Math.round(ratio * 100)); pctOut.textContent = `${Math.round(ratio * 100)} %`; syncPresets(); },
    }, lbl);
    b.dataset.v = v;
    return b;
  });
  function syncPresets() {
    for (const b of presets) b.classList.toggle("on", Math.abs(Number(b.dataset.v) - ratio) < 0.01);
  }
  syncPresets();

  const body = h("div.simp-controls", { hidden: !enabled },
    h("div.simp-presets", presets),
    h("label.at-mat-row", h("span.field-label", "Triangles"), slider, pctOut),
    h("div.simp-opts",
      h("label.small.simp-check", aggCheck, " Mode agressif (force exactement le ratio)"),
      h("span.spacer"),
      prevBtn),
    statsBox,
    previewBox);

  const enCheck = optional ? h("input", {
    type: "checkbox", checked: enabled,
    onchange: (e) => { enabled = e.target.checked; body.hidden = !enabled; },
  }) : null;

  const budgetNote = overBudget ? h("div.error-box.small",
    overTri ? `Dépassement budget : ${nf(info.triangles)} triangles (max ${nf(budget.maxTriangles)}). ` : "",
    overSize ? `Poids ${fmtBytes(size)} (max ${nf(budget.maxGlbKb)} Ko). ` : "",
    `Ratio conseillé : ${Math.round(suggested * 100)} %.`) : null;

  const el = h("div.simp-box",
    optional
      ? h("label.simp-head", enCheck, h("strong", "Simplifier le maillage pour les performances du jeu"), h("span.muted.small", "(gltfpack)"))
      : h("div.simp-head", h("strong", "Simplification du maillage"), h("span.muted.small", "réduit les triangles pour les performances du jeu")),
    budgetNote,
    body);

  async function runPreview() {
    if (!previewFn) return;
    prevBtn.disabled = true;
    const oldTxt = prevBtn.textContent;
    prevBtn.textContent = "Calcul…";
    try {
      const res = await previewFn(ratio, agressif);
      const gain = res.before.triangles > 0 ? Math.round((1 - res.after.triangles / res.before.triangles) * 100) : 0;
      statsBox.hidden = false;
      fill(statsBox,
        h("span", h("strong", `${nf(res.before.triangles)} → ${nf(res.after.triangles)}`), ` triangles (${gain >= 0 ? `−${gain}` : `+${-gain}`} %)`),
        h("span.muted", " · "),
        h("span", `${fmtBytes(res.before.bytes)} → ${fmtBytes(res.after.bytes)}`),
        h("span.muted", ` · ${nf(res.after.vertices)} sommets`));
      cmp?.destroy();
      cmp = null;
      const srcUrl = sourceUrlFn ? sourceUrlFn(res) : (res.source ? fileUrl(res.source) : null);
      if (srcUrl && res.fichier) {
        previewBox.hidden = false;
        const dstUrl = `${fileUrl(res.fichier)}&t=${Date.now()}`;
        cmp = sliderCompare(".glb", { url: srcUrl, label: `Original (${nf(res.before.triangles)} tri)` }, { url: dstUrl, label: `Simplifié (${nf(res.after.triangles)} tri)` });
        fill(previewBox, cmp.el);
      }
    } catch (e) {
      toast(isMissingRoute(e) ? `Simplification ${RESTART_HINT}.` : e.message, "error");
    } finally {
      prevBtn.disabled = false;
      prevBtn.textContent = oldTxt;
    }
  }

  return {
    el,
    value() { return enabled && ratio < 1 ? { ratio, agressif } : null; },
    destroy() { cmp?.destroy(); cmp = null; },
  };
}

/** Modale de simplification directe d'un .glb déjà dans le dépôt (assets_utilisateur/ ou game/). */
export function openSimplifyAssetModal(path, onApplied, { info = null, size = 0 } = {}) {
  const widget = createSimplifyWidget({
    optional: false,
    initialRatio: 0.5,
    info,
    size,
    previewFn: (ratio, agressif) => api.simplifyAsset(path, ratio, agressif, true),
    sourceUrlFn: () => fileUrl(path),
  });
  modal({
    title: `Simplifier le maillage · ${baseName(path)}`,
    wide: true,
    onClose: () => widget.destroy(),
    body: h("div.ticket-form",
      h("p.muted.small", `Réduit le nombre de triangles de `, h("span.mono", path), ` via gltfpack puis commite le fichier simplifié (tu peux revenir en arrière dans l'historique des versions).`),
      widget.el),
    actions: [
      { label: "Annuler", onClick: (c) => c() },
      { label: "Appliquer et commiter", kind: "primary", onClick: async (c) => {
        const val = widget.value();
        if (!val) { toast("Choisis un ratio inférieur à 100 %.", "error"); return; }
        try {
          const res = await api.simplifyAsset(path, val.ratio, val.agressif, false);
          toast(`Simplifié : ${nf(res.before.triangles)} → ${nf(res.after.triangles)} triangles (${fmtBytes(res.before.bytes)} → ${fmtBytes(res.after.bytes)})`, "ok");
          c();
          onApplied?.(res);
        } catch (e) {
          toast(isMissingRoute(e) ? `Simplification ${RESTART_HINT}.` : e.message, "error");
        }
      } },
    ],
  });
}

/** Intentions rapides proposées pour modifier un asset (préremplissent la demande à l'agent). */
const INTENTS = {
  modele: [
    ["texture", "Ajouter une texture", "Ajouter une texture : matière, couleurs, usure… Garder la forme actuelle."],
    ["couleurs", "Changer les couleurs / le matériau", "Changer les couleurs / le matériau : "],
    ["details", "Plus de détails", "Ajouter des détails (sans changer la silhouette) : "],
    ["simplifier", "Simplifier (moins de polygones)", "Simplifier le modèle : moins de polygones, même silhouette."],
    ["defaut", "Corriger un défaut", "Corriger un défaut : où il est, ce qui ne va pas : "],
  ],
  texture: [
    ["raccord", "Rendre raccordable", "Rendre la texture raccordable (sans couture visible quand elle se répète)."],
    ["couleurs", "Changer les couleurs", "Changer les couleurs : "],
    ["details", "Plus de détails", "Ajouter du détail (grain, usure, variations) : "],
    ["defaut", "Corriger un défaut", "Corriger un défaut : où il est, ce qui ne va pas : "],
  ],
  autre: [
    ["couleurs", "Changer les couleurs / le rendu", "Changer les couleurs / le rendu : "],
    ["details", "Plus de détails", "Plus de détails : "],
    ["defaut", "Corriger un défaut", "Corriger un défaut : où il est, ce qui ne va pas : "],
  ],
};
const intentsOf = (kind) => INTENTS[kind] || INTENTS.autre;

/** Pastille de statut d'un atelier. */
export function atelierPill(statut) {
  return h("span.at-statut.at-" + statut, ATELIER_STATUT[statut] || statut);
}

/* ------------------------------------------------------------------ vignettes */

const codeCache = new Map();
function codePreview(url) {
  if (!codeCache.has(url)) {
    codeCache.set(url, fetch(url).then((r) => (r.ok ? r.text() : "")).then((t) => t.slice(0, 1400)).catch(() => ""));
  }
  return codeCache.get(url);
}

/**
 * Vignette : rendu 3D (un seul contexte WebGL partagé, cache IndexedDB par `key`) pour un .glb, l'image pour une
 * texture, les premières lignes pour un fichier texte (shader, matériau, source), sinon une icône.
 */
export function assetThumb(url, ext, kind, key = null) {
  const box = h("div.athumb", h("span.athumb-ico", icon(KIND_ICON[kind] || "file", 26), ext ? h("span.athumb-ext", ext.slice(1)) : null));
  if (ext === ".glb") {
    box.classList.add("loading");
    thumbnail3d(url, { key }).then((data) => {
      box.classList.remove("loading");
      if (data) fill(box, h("img", { src: data, alt: "" }));
    });
  } else if (isImage(ext)) {
    fill(box, h("img.checker", { src: url, alt: "", loading: "lazy" }));
  } else if (TEXT_EXT.has(ext)) {
    codePreview(url).then((t) => {
      if (!t.trim()) return;
      const lines = t.split("\n").filter((l) => l.trim()).slice(0, 14);
      fill(box, h("pre.athumb-code", lines.join("\n")), h("span.athumb-tag", ext.slice(1)));
    });
  }
  return box;
}
const thumbKey = (a) => `${a.path}@${a.commit?.hash || Math.round(a.mtime)}`;

/** Vignette d'un atelier : .glb assemblé, rendu Godot, dernière version ou icône d'attente. */
function atelierThumb(a) {
  if (a.assemblage?.placements?.length && a.assemblage.fichier) {
    return assetThumb(fileUrl(a.assemblage.fichier), ".glb", a.kind, `${a.id}:asm-r${a.assemblage.rev}`);
  }
  if (a.assemblage?.apercu) {
    return h("div.athumb", h("img", { src: fileUrl(a.assemblage.apercu), alt: a.titre, loading: "lazy" }));
  }
  const last = a.versions.at(-1);
  if (last) return assetThumb(fileUrl(last.fichier), extOf(last.fichier), a.kind, `${a.id}:v${last.n}`);
  return h("div.athumb", a.statut === "preparation" ? h("span.spinner") : h("span.athumb-ico", icon(KIND_ICON[a.kind] || "box", 22)));
}

/* ------------------------------------------------------------------ Modifier avec l'agent / Nouvel asset */

/**
 * Formulaire d'ouverture d'un atelier : modification de `cible` (avec intentions rapides) ou nouvel asset.
 * `intent` : clé d'intention présélectionnée ; `info` : informations du modèle (triangles…) pour préremplir.
 */
export function openAtelierForm({ cible = null, kind = null, intent = null, info = null } = {}) {
  const err = h("div.form-error", { hidden: true });
  const titre = h("input", { type: "text", placeholder: cible ? `ex. ${baseName(cible).replace(/\.\w+$/, "")} avec une texture métal usé` : "ex. Caisse de minerai", autocomplete: "off" });
  const description = h("textarea", { rows: "5", placeholder: cible
    ? "Ce que tu veux changer : matière, couleurs, détails, ce qui ne va pas… L'agent part de la version actuelle."
    : "Ce que tu veux voir : forme, style, taille en mètres, matériaux, références…" });
  const usage = h("textarea", { rows: "2", placeholder: "Où et comment il sert dans le jeu (pour le ticket d'intégration)." });
  const type = h("select", { value: kind || "modele" }, KINDS.filter(([k]) => k !== "source").map(([k]) => h("option", { value: k }, KIND_LABEL[k])));
  if (cible) type.disabled = true;
  const att = imageAttacher("atelier", { kind: "piece" });
  const zone = h("div.drop-zone", att.button, h("span.muted.small", "Références, croquis, captures : 📎, glisser-déposer ou Ctrl+V"), att.thumbs);
  att.bind(zone);
  att.bind(description);
  const field = (label, input, hint) => h("label.field", h("span.field-label", label), input, hint ? h("span.hint", hint) : null);

  // Intentions rapides : une ou plusieurs, ajoutées à la description (modifiable ensuite).
  const chosen = new Set();
  const chipBox = h("div.intent-chips");
  const intents = cible ? intentsOf(kind) : [];
  const textOf = ([k, , text]) => (k === "simplifier" && info?.triangles
    ? `Simplifier le modèle : viser environ ${nf(Math.max(100, Math.round(info.triangles / 2 / 100) * 100))} triangles (${nf(info.triangles)} aujourd'hui), même silhouette.`
    : text);
  const renderChips = () => fill(chipBox, intents.map((it) => h("button.intent-chip" + (chosen.has(it[0]) ? ".on" : ""), {
    type: "button", onclick: () => toggleIntent(it),
  }, chosen.has(it[0]) ? icon("check", 13) : icon("plus", 13), it[1])));
  function toggleIntent(it) {
    const t = textOf(it);
    if (chosen.has(it[0])) {
      chosen.delete(it[0]);
      description.value = description.value.split("\n").filter((l) => l !== t).join("\n");
    } else {
      chosen.add(it[0]);
      description.value = (description.value.trim() ? description.value.replace(/\s*$/, "\n") : "") + t;
      if (!titre.value.trim()) titre.value = `${baseName(cible).replace(/\.\w+$/, "")} : ${it[1].toLowerCase()}`;
    }
    renderChips();
    description.focus();
    description.setSelectionRange(description.value.length, description.value.length);
  }
  renderChips();
  const pre = intents.find((x) => x[0] === intent);
  if (pre) toggleIntent(pre);

  let busy = false;
  const close = modal({
    title: cible ? "Modifier avec l'agent" : "Nouvel asset",
    wide: true,
    body: h("div.ticket-form.atform",
      cible ? h("div.atform-cible", assetThumb(fileUrl(cible), extOf(cible), kind),
        h("div", h("strong", baseName(cible)), h("div.mono.muted.small", cible),
          h("div.muted.small", "L'agent part de cette version et te propose des variantes à regarder en 3D."))) : null,
      !cible ? h("p.muted", "Un agent « asset » crée une première version, te la montre en 3D et itère avec toi. " +
        "Quand une version te plaît, tu la valides : elle est commitée et un ticket l'intègre au jeu.") : null,
      cible ? h("div.field", h("span.field-label", "Que veux-tu changer ?"), chipBox) : null,
      field(cible ? "Ta demande *" : "Description *", description),
      h("div.form-row", field("Titre de l'atelier *", titre), cible ? field("Usage dans le jeu", usage) : field("Type", type)),
      !cible ? field("Usage dans le jeu", usage) : null,
      h("div.field", h("span.field-label", "Images"), zone),
      err),
    actions: [
      { label: "Annuler", onClick: (c) => c() },
      { label: cible ? "Lancer l'agent" : "Ouvrir l'atelier", kind: "primary", onClick: () => submit() },
    ],
  });
  setTimeout(() => (cible ? description : titre).focus(), 30);
  async function submit() {
    if (busy) return;
    err.hidden = true;
    if (!titre.value.trim() && cible) titre.value = `Retouche de ${baseName(cible)}`;
    if (!titre.value.trim() || !description.value.trim()) {
      err.textContent = cible ? "Dis à l'agent ce que tu veux changer." : "Le titre et la description sont obligatoires.";
      err.hidden = false;
      return;
    }
    busy = true;
    try {
      const a = await api.createAtelier({
        titre: titre.value.trim(), description: description.value.trim(), kind: cible ? kind || type.value : type.value,
        ...(cible ? { cible } : {}), usage: usage.value.trim(), images: att.paths(),
      });
      toast(`Atelier ${a.id} ouvert : l'agent prépare sa copie de travail`, "ok");
      close();
      location.hash = `#/atelier/${a.id}`;
    } catch (e) {
      err.textContent = isMissingRoute(e) ? `L'atelier d'assets sera ${RESTART_HINT}.` : e.message;
      err.hidden = false;
    } finally {
      busy = false;
    }
  }
}

/* ------------------------------------------------------------------ Comparaison de deux versions */

/** Deux visionneuses côte à côte (caméras liées pour la 3D). `a`/`b` : { url, label, sub }. */
export function compareView(ext, a, b) {
  const va = assetViewer(ext, { label: a.label });
  const vb = assetViewer(ext, { label: b.label });
  if (va.link && vb.link) va.link(vb);
  const delta = h("div.cmp-delta");
  const infos = [null, null];
  const showDelta = () => {
    const [x, y] = infos;
    if (!x || !y) return;
    fill(delta, icon("compare", 13), " ", deltaText(x, y));
  };
  va.load(a.url).then((i) => { infos[0] = i; showDelta(); });
  vb.load(b.url).then((i) => { infos[1] = i; showDelta(); });
  const head = (x) => h("div.cmp-info", h("strong", x.label), x.sub ? h("span.muted.small", x.sub) : null);
  const el = h("div.cmp",
    h("div.cmp-cols", h("div.cmp-col", head(a), va.el), h("div.cmp-col", head(b), vb.el)),
    h("div.cmp-foot", va.mode === "3d" ? h("span.muted.small", "Les deux vues tournent ensemble.") : null, delta));
  return { el, destroy() { va.destroy(); vb.destroy(); } };
}

function deltaText(x, y) {
  const d = (k) => { const v = y[k] - x[k]; return `${v > 0 ? "+" : v < 0 ? "−" : "±"}${nf(Math.abs(v))}`; };
  return `De A à B : ${d("triangles")} triangles, ${d("vertices")} sommets, ${d("materials")} matériau(x)`;
}

/**
 * Comparaison au curseur : B se superpose à A, on fait glisser la séparation. 3D (caméras liées) ou image.
 * Renvoie null si le type ne s'y prête pas (son, texte) : utiliser compareView.
 */
export function sliderCompare(ext, a, b) {
  let va, vb;
  if (ext === ".glb") { va = viewer3d(); vb = viewer3d(); va.link(vb); }
  else if (isImage(ext)) {
    const img = (x) => {
      const el = h("div.cmps-img", h("img", { src: x.url, alt: "", draggable: false }));
      return { el, destroy() {}, load: () => Promise.resolve(null) };
    };
    va = img(a); vb = img(b);
  } else return null;
  let pos = 50;
  const layerB = h("div.cmps-layer.b", vb.el);
  const handle = h("div.cmps-handle", { role: "slider", tabindex: "0", "aria-label": "Séparation A / B", "aria-valuemin": "0", "aria-valuemax": "100" },
    h("span.cmps-knob", icon("compare", 14)));
  const delta = h("div.cmps-delta", { hidden: true });
  const el = h("div.cmps", h("div.cmps-layer.a", va.el), layerB, handle,
    h("span.cmps-tag.a", h("b", "A"), " ", a.label), h("span.cmps-tag.b", h("b", "B"), " ", b.label), delta);
  const apply = () => {
    layerB.style.clipPath = `inset(0 0 0 ${pos}%)`;
    handle.style.left = `${pos}%`;
    handle.setAttribute("aria-valuenow", String(Math.round(pos)));
  };
  const setFrom = (clientX) => {
    const r = el.getBoundingClientRect();
    pos = Math.min(98, Math.max(2, ((clientX - r.left) / r.width) * 100));
    apply();
  };
  handle.addEventListener("pointerdown", (e) => { e.preventDefault(); handle.setPointerCapture(e.pointerId); handle.classList.add("drag"); });
  handle.addEventListener("pointermove", (e) => { if (handle.hasPointerCapture(e.pointerId)) setFrom(e.clientX); });
  handle.addEventListener("pointerup", () => handle.classList.remove("drag"));
  handle.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { pos = Math.max(2, pos - 5); apply(); e.preventDefault(); }
    if (e.key === "ArrowRight") { pos = Math.min(98, pos + 5); apply(); e.preventDefault(); }
  });
  apply();
  const infos = [null, null];
  const showDelta = () => {
    if (!infos[0] || !infos[1]) return;
    delta.hidden = false;
    fill(delta, deltaText(infos[0], infos[1]));
  };
  va.load(a.url).then((i) => { infos[0] = i; showDelta(); });
  vb.load(b.url).then((i) => { infos[1] = i; showDelta(); });
  return { el, destroy() { va.destroy(); vb.destroy(); } };
}

/* ------------------------------------------------------------------ Vue */

export function mountAssets(root, { query = new URLSearchParams() } = {}) {
  const KEY = `usine-assets:${store.state?.project?.slug ?? "?"}`;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  const f = {
    kind: saved.kind || "",
    q: "",
    sort: saved.sort || "recent",
    layout: saved.layout || "grille",
    usage: saved.usage || "tous",
  };
  let data = null, selected = query.get("p") || null, dead = false, timer = 0, gridSig = "";
  const expandedAsm = new Set();
  let detail = null; // { path, stage: { destroy }, … }
  const persist = () => localStorage.setItem(KEY, JSON.stringify({
    kind: f.kind, sort: f.sort, layout: f.layout, usage: f.usage,
  }));

  const chips = h("div.kind-chips");
  const usageSeg = h("div.seg");
  const search = h("input.search", { type: "search", placeholder: "Chercher un asset…", oninput: (e) => { f.q = norm(e.target.value.trim()); renderGrid(); } });
  const sortSel = h("select", { title: "Tri", value: f.sort, onchange: (e) => { f.sort = e.target.value; persist(); renderGrid(); } },
    SORTS.map(([v, l]) => h("option", { value: v }, l)));
  const layoutBtns = h("div.seg",
    h("button", { type: "button", title: "Grille", onclick: () => setLayout("grille") }, icon("grid", 14)),
    h("button", { type: "button", title: "Liste", onclick: () => setLayout("liste") }, icon("list", 14)));
  const count = h("span.muted.small");
  const grid = h("div.agrid-sections");
  const gallery = h("div.assets-main",
    h("div.view-head",
      h("h2", "Assets"), h("span.sub", "Les modèles, textures et sons du jeu : classés par utilisation et par assemblage."), h("span.spacer"),
      h("button.btn.primary", { type: "button", onclick: () => openAtelierForm() }, icon("plus", 14), "Nouvel asset")),
    h("div.assets-tools", h("div.search-box", icon("search", 14), search), chips, usageSeg, h("span.spacer"), sortSel, layoutBtns),
    h("div.assets-count", count),
    grid);
  const page = h("div.adet", { hidden: true });
  const body = h("div.assets-body", gallery, page);
  root.append(h("div.assets", body));

  function setLayout(v) { f.layout = v; persist(); gridSig = ""; renderGrid(); }

  async function load() {
    clearTimeout(timer);
    try {
      const d = await api.assets();
      if (dead) return;
      data = d;
      renderGrid();
      if (selected && !detail) openDetail(selected);
      else if (detail) renderLinked();
    } catch (e) {
      if (dead) return;
      fill(body, h("div.unavailable",
        icon("box", 28),
        h("h3", isMissingRoute(e) ? "Inventaire des assets indisponible" : "Inventaire illisible"),
        h("p", isMissingRoute(e) ? `L'inventaire et la visionneuse 3D seront ${RESTART_HINT}.` : e.message),
        h("button.btn", { type: "button", onclick: () => location.reload() }, "Réessayer")));
      return;
    }
    timer = setTimeout(load, 30000);
  }

  function buildHierarchy(assets) {
    const byRoot = new Map();
    const roots = [];
    for (const a of assets) {
      if (a.assembly?.role === "root") {
        const g = { type: "assembly", root: a, children: [], usedInGame: !!a.usedInGame };
        byRoot.set(a.path, g);
        roots.push(g);
      }
    }
    const standalone = [];
    for (const a of assets) {
      if (a.assembly?.role === "root") continue;
      if (a.assembly?.root && byRoot.has(a.assembly.root)) {
        const g = byRoot.get(a.assembly.root);
        g.children.push(a);
        if (a.usedInGame) g.usedInGame = true;
      } else {
        standalone.push(a);
      }
    }
    return { assemblies: roots, standalone };
  }

  function matchesAsset(a) {
    if (f.kind && a.kind !== f.kind) return false;
    if (f.q && !norm(`${a.path} ${a.commit?.ticket || ""} ${a.commit?.subject || ""} ${a.usedBy?.join(" ") || ""}`).includes(f.q)) return false;
    return true;
  }

  function sortEntries(list, getEntry) {
    const by = {
      recent: (x, y) => {
        const a = getEntry(x), b = getEntry(y);
        return (b.commit?.at ?? b.mtime) - (a.commit?.at ?? a.mtime);
      },
      nom: (x, y) => baseName(getEntry(x).path).localeCompare(baseName(getEntry(y).path), "fr"),
      taille: (x, y) => getEntry(y).size - getEntry(x).size,
      versions: (x, y) => getEntry(y).versions - getEntry(x).versions,
    }[f.sort] ?? (() => 0);
    return list.sort(by);
  }

  function renderGrid() {
    if (!data) return;
    const { assemblies, standalone } = buildHierarchy(data.assets);
    const counts = {};
    for (const a of data.assets) counts[a.kind] = (counts[a.kind] || 0) + 1;
    fill(chips,
      h("button.kchip" + (!f.kind ? ".on" : ""), { type: "button", onclick: () => { f.kind = ""; persist(); renderGrid(); } }, "Tous", h("b", String(data.assets.length))),
      KINDS.filter(([k]) => counts[k]).map(([k, label, ico]) => h("button.kchip" + (f.kind === k ? ".on" : ""), {
        type: "button", onclick: () => { f.kind = f.kind === k ? "" : k; persist(); renderGrid(); },
      }, icon(ico, 13), label, h("b", String(counts[k])))));

    const usedTotal = assemblies.filter((g) => g.usedInGame).length + standalone.filter((a) => a.usedInGame).length;
    const unusedTotal = assemblies.filter((g) => !g.usedInGame).length + standalone.filter((a) => !a.usedInGame).length;
    fill(usageSeg,
      [["tous", `Tous`, usedTotal + unusedTotal], ["used", `Dans le jeu`, usedTotal], ["unused", `Non utilisés`, unusedTotal]].map(([k, lbl, n]) =>
        h("button" + (f.usage === k ? ".on" : ""), {
          type: "button",
          onclick: () => { f.usage = k; persist(); renderGrid(); },
        }, lbl, h("span.muted.small", ` (${n})`))));

    for (const [i, b] of [...layoutBtns.children].entries()) b.classList.toggle("on", (i === 0) === (f.layout === "grille"));

    const matchAsm = (g) => {
      if (f.usage === "used" && !g.usedInGame) return false;
      if (f.usage === "unused" && g.usedInGame) return false;
      return matchesAsset(g.root) || g.children.some(matchesAsset);
    };
    const matchItem = (a) => {
      if (f.usage === "used" && !a.usedInGame) return false;
      if (f.usage === "unused" && a.usedInGame) return false;
      return matchesAsset(a);
    };

    const visAsms = sortEntries(assemblies.filter(matchAsm), (g) => g.root);
    const visItems = sortEntries(standalone.filter(matchItem), (a) => a);
    const totalShown = visAsms.length + visItems.length;
    const totalAll = assemblies.length + standalone.length;
    count.textContent = `${totalShown} élément${totalShown > 1 ? "s" : ""}${totalShown !== totalAll ? ` sur ${totalAll}` : ""} (${assemblies.length} assemblage${assemblies.length > 1 ? "s" : ""})`;

    const sig = JSON.stringify([f, [...expandedAsm], visAsms.map((g) => [g.root.path, g.children.length]), visItems.map((a) => [a.path, a.size, a.versions, a.usedInGame, a.commit?.hash])]);
    if (sig === gridSig) return;
    gridSig = sig;
    if (!totalShown) {
      fill(grid, h("div.empty", data.assets.length ? "Aucun asset ne correspond." : "Pas encore d'asset dans le jeu : « Nouvel asset » en fait créer un par un agent."));
      return;
    }

    const renderGroupSection = (title, isUsed, secAsms, secItems) => {
      if (!secAsms.length && !secItems.length) return null;
      return h("section.assets-sec",
        h("div.assets-sec-head",
          h("span.badge." + (isUsed ? "used" : "unused"), isUsed ? "Dans le jeu" : "Hors jeu / Réserve"),
          h("h3", title),
          h("span.muted.small", `${secAsms.length} assemblage${secAsms.length > 1 ? "s" : ""} · ${secItems.length} item${secItems.length > 1 ? "s" : ""} seul${secItems.length > 1 ? "s" : ""}`)),
        secAsms.length ? [
          h("div.assets-subhead.muted.small", "Assemblages"),
          h("div.asm-list", secAsms.map(assemblyBlock)),
        ] : null,
        secItems.length ? [
          secAsms.length ? h("div.assets-subhead.muted.small", "Items seuls") : null,
          h("div.agrid." + f.layout, secItems.map((a) => assetCard(a))),
        ] : null);
    };

    const usedAsms = visAsms.filter((g) => g.usedInGame);
    const usedItems = visItems.filter((a) => a.usedInGame);
    const unusedAsms = visAsms.filter((g) => !g.usedInGame);
    const unusedItems = visItems.filter((a) => !a.usedInGame);

    fill(grid,
      renderGroupSection("Utilisés dans le jeu", true, usedAsms, usedItems),
      renderGroupSection("Non utilisés dans le jeu", false, unusedAsms, unusedItems));
  }

  function assemblyBlock(g) {
    const a = g.root;
    const childMatches = g.children.filter((c) => !f.q || matchesAsset(c));
    const shownChildren = f.q ? childMatches : g.children;
    const isOpen = expandedAsm.has(a.path) || (!!f.q && !matchesAsset(a) && childMatches.length > 0);
    const origin = a.commit?.ticket
      ? h("a.tid", { href: `#/ticket/${a.commit.ticket}`, onclick: (e) => e.stopPropagation() }, a.commit.ticket)
      : a.commit ? h("span.muted.small.mono", a.commit.hash) : h("span.muted.small", "non commité");
    const piecesOnly = g.children.filter((c) => c.assembly?.role === "piece");
    const texOnly = g.children.filter((c) => c.assembly?.role === "texture");
    return h("div.asm-group" + (isOpen ? ".open" : ""),
      h("div.asm-head",
        h("a.asm-main", {
          href: `#/assets?p=${encodeURIComponent(a.path)}`,
          onclick: (e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); select(a.path); },
        },
          assetThumb(fileUrl(a.path), a.ext, a.kind, thumbKey(a)),
          h("div.asm-info",
            h("div.acard-head",
              h("span.badge.asm", "Assemblage"),
              a.assembly?.atelier ? h("span.mono.muted.small", a.assembly.atelier) : null,
              h("span.badge." + (g.usedInGame ? "used" : "unused"), g.usedInGame ? "en jeu" : "hors jeu"),
              h("span.spacer"), origin,
              a.commit ? h("span.muted.small", fmtAgo(a.commit.at)) : null),
            h("strong.acard-title", baseName(a.path)),
            h("div.acard-meta",
              h("span", `${piecesOnly.length || a.assembly?.piecesCount || 0} pièce${(piecesOnly.length || a.assembly?.piecesCount || 0) > 1 ? "s" : ""}`),
              texOnly.length ? h("span", `${texOnly.length} texture${texOnly.length > 1 ? "s" : ""}`) : null,
              h("span", fmtBytes(a.size))))),
        g.children.length ? h("button.btn.small.ghost.asm-toggle", {
          type: "button",
          onclick: () => { if (expandedAsm.has(a.path)) expandedAsm.delete(a.path); else expandedAsm.add(a.path); gridSig = ""; renderGrid(); },
        }, icon(isOpen ? "collapse" : "expand", 13), isOpen ? "Masquer les sous-éléments" : `Voir les ${g.children.length} sous-éléments`) : null),
      isOpen && shownChildren.length ? h("div.asm-children",
        h("div.agrid." + f.layout, shownChildren.map((c) => assetCard(c, true)))) : null);
  }

  function assetCard(a, inAsm = false) {
    const url = fileUrl(a.path);
    const meta = [
      inAsm && a.assembly?.role ? h("span.akind", a.assembly.role === "piece" ? "Pièce" : a.assembly.role === "texture" ? "Texture" : a.assembly.role === "preview" ? "Rendu" : KIND_LABEL[a.kind]) : h("span", KIND_LABEL[a.kind] || a.kind),
      h("span", fmtBytes(a.size)),
      a.versions > 1 ? h("span", { title: "Commits qui ont touché ce fichier" }, `${a.versions} versions`) : null,
    ];
    const origin = a.commit?.ticket
      ? h("a.tid", { href: `#/ticket/${a.commit.ticket}`, onclick: (e) => e.stopPropagation(), title: a.commit.subject }, a.commit.ticket)
      : a.commit ? h("span.muted.small.mono", { title: a.commit.subject }, a.commit.hash) : h("span.muted.small", "non commité");
    const usageBadge = !inAsm ? h("span.badge." + (a.usedInGame ? "used" : "unused"), {
      title: a.usedInGame ? `Utilisé dans : ${a.usedBy.join(", ")}` : "Aucune référence détectée dans game/",
    }, a.usedInGame ? "en jeu" : "hors jeu") : null;
    const props = { href: `#/assets?p=${encodeURIComponent(a.path)}`, title: a.path, onclick: (e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); select(a.path); } };
    if (f.layout === "liste") {
      return h("a.acard.row", props,
        assetThumb(url, a.ext, a.kind, thumbKey(a)),
        h("span.acard-name", h("strong", baseName(a.path)), h("span.mono.muted.small", a.path)),
        h("span.acard-meta", meta), origin, usageBadge || (a.fournie ? h("span.badge.fourni", "fourni") : h("span")),
        h("span.muted.small", a.commit ? fmtAgo(a.commit.at) : ""));
    }
    return h("a.acard", props,
      assetThumb(url, a.ext, a.kind, thumbKey(a)),
      a.fournie ? h("span.badge.fourni.on-thumb", "fourni") : null,
      h("div.acard-body",
        h("strong.acard-title", baseName(a.path)),
        h("div.acard-meta", meta),
        h("div.acard-origin", origin, usageBadge, h("span.spacer"), h("span.muted.small", a.commit ? fmtAgo(a.commit.at) : ""))));
  }

  function select(path) {
    selected = path;
    history.replaceState(null, "", `#/assets?p=${encodeURIComponent(path)}`);
    openDetail(path);
  }

  function closeDetail() {
    detail?.stage?.destroy();
    detail = null;
    selected = null;
    page.hidden = true;
    gallery.hidden = false;
    clear(page);
    history.replaceState(null, "", "#/assets");
  }

  /* -------------------------------------------------------------- page de détail */

  function openDetail(path) {
    const a = data?.assets.find((x) => x.path === path);
    if (!a) { selected = null; return; }
    detail?.stage?.destroy();
    const d = (detail = { path, a, stage: null, hist: null, rev: null, info: null, mode: a.ext === ".glb" ? "3d" : isImage(a.ext) ? "image" : "auto", cmp: null, cmpStyle: "curseur" });
    gallery.hidden = true;
    page.hidden = false;

    const stageBox = h("div.adet-viewer");
    const stageBar = h("div.adet-stagebar");
    const infoList = h("dl.adet-facts");
    const histBox = h("div.atl", h("div.muted.small", "Chargement de l'historique…"));
    const linkedBox = h("div.adet-linked");
    const cmpBtn = h("button.btn.small", { type: "button", hidden: true, onclick: () => toggleCompare() }, icon("compare", 13), "Comparer deux versions");
    d.els = { stageBox, stageBar, infoList, histBox, linkedBox, cmpBtn };

    const agent = h("section.adet-agent",
      h("button.btn.primary.big", { type: "button", onclick: () => openAtelierForm({ cible: path, kind: a.kind, info: d.info }) },
        icon("sparkles", 16), "Modifier avec l'agent"),
      h("div.adet-intents", intentsOf(a.kind).map(([k, label]) => h("button.intent-chip", {
        type: "button", onclick: () => openAtelierForm({ cible: path, kind: a.kind, intent: k, info: d.info }),
      }, label))),
      h("p.muted.small", "Un agent ouvre un atelier sur une copie : il te montre ses versions en 3D, tu commentes, tu valides la bonne."));

    fill(page,
      h("div.adet-head",
        h("button.btn.ghost.small", { type: "button", onclick: closeDetail, title: "Retour à la galerie (Échap)" }, icon("chevron-left", 15), "Assets"),
        h("div.adet-title",
          h("h2", baseName(path)),
          h("span.mono.muted.small", path)),
        h("span.spacer"),
        a.ext === ".glb" ? h("button.btn.small.ghost", { type: "button", title: "Simplifier le maillage (.glb) pour les performances du jeu", onclick: () => openSimplifyAssetModal(path, () => { load(); loadHistory(); renderStage(); }, { info: d.info, size: a.size }) }, icon("gauge", 14), "Simplifier") : null,
        a.ext === ".glb" ? h("button.btn.small.ghost", { type: "button", title: "Enregistrer la vue en PNG", onclick: () => captureView() }, icon("camera", 14), "Capture") : null,
        h("a.btn.small.ghost", { href: fileUrl(path), download: baseName(path) }, icon("download", 14), "Télécharger")),
      h("div.adet-body",
        h("div.adet-stage", stageBar, stageBox),
        h("aside.adet-side",
          agent,
          h("section.adet-sec", h("h3", "Informations"), infoList),
          h("section.adet-sec", h("div.section-head", h("h3", "Versions"), h("span.spacer"), cmpBtn), histBox),
          linkedBox)));
    renderStage();
    renderFacts();
    renderLinked();
    loadHistory();
  }

  const urlOf = (x) => (!x || x.hash === detail.hist?.[0]?.hash ? fileUrl(detail.path) : assetRevUrl(detail.path, x.hash));
  const revLabel = (x) => (!x || x.hash === detail.hist?.[0]?.hash ? "version actuelle" : `${x.hash} · ${fmtDateTime(x.at)}`);

  async function captureView() {
    try { downloadBlob(await detail.stage.capture(), `${baseName(detail.path).replace(/\.\w+$/, "")}-vue.png`); }
    catch (e) { toast(e.message, "error"); }
  }

  function renderStage() {
    const d = detail;
    const { a } = d;
    d.stage?.destroy();
    d.stage = null;
    const { stageBox, stageBar } = d.els;
    const seg = (items, cur, on) => h("div.seg", items.map(([v, l, ic]) => h("button" + (cur === v ? ".on" : ""), { type: "button", onclick: () => on(v) }, ic ? icon(ic, 13) : null, l)));

    if (d.cmp) {
      const hist = d.hist;
      const [x, y] = [hist.find((r) => r.hash === d.cmp.a), hist.find((r) => r.hash === d.cmp.b)];
      const A = { url: urlOf(x), label: revLabel(x), sub: x?.subject };
      const B = { url: urlOf(y), label: revLabel(y), sub: y?.subject };
      const canSlide = a.ext === ".glb" || isImage(a.ext);
      const style = canSlide ? d.cmpStyle : "cote";
      fill(stageBar,
        h("span.adet-mode", icon("compare", 14), "Comparaison ", h("b", "A"), " ", A.label, " → ", h("b", "B"), " ", B.label),
        h("span.spacer"),
        canSlide ? seg([["curseur", "Curseur"], ["cote", "Côte à côte"]], style, (v) => { d.cmpStyle = v; renderStage(); }) : null,
        h("button.btn.small.ghost", { type: "button", onclick: () => toggleCompare() }, icon("x", 13), "Fermer"));
      const cmp = style === "curseur" ? sliderCompare(a.ext, A, B) : compareView(a.ext, A, B);
      d.stage = cmp;
      fill(stageBox, cmp.el);
      return;
    }

    const rev = d.hist?.find((r) => r.hash === d.rev) || null;
    const url = urlOf(rev);
    const label = d.rev && d.rev !== d.hist?.[0]?.hash ? `Ancienne version · ${revLabel(rev)}` : "";
    if (isImage(a.ext)) {
      fill(stageBar,
        seg([["image", "Image", "image"], ["plan", "Répétée sur un plan", "grid"], ["sphere", "Sur une sphère", "box"]], d.mode, (v) => { d.mode = v; renderStage(); }),
        h("span.spacer"), label ? h("span.adet-revnote", icon("history", 13), label) : null);
      if (d.mode === "image") {
        const v = assetViewer(a.ext, {});
        v.load(url);
        d.stage = v;
      } else {
        const v = viewer3d({});
        v.loadTexture(url, d.mode);
        d.stage = v;
      }
    } else {
      fill(stageBar,
        h("span.adet-mode", icon(KIND_ICON[a.kind] || "file", 14), KIND_LABEL[a.kind] || a.kind),
        h("span.spacer"), label ? h("span.adet-revnote", icon("history", 13), label,
          h("button.link-btn", { type: "button", onclick: () => showRev(null) }, "revenir à l'actuelle")) : null);
      const v = assetViewer(a.ext, { onInfo: (i) => { if (!d.rev || d.rev === d.hist?.[0]?.hash) { d.info = i; renderFacts(); } } });
      v.load(url);
      d.stage = v;
    }
    fill(stageBox, d.stage.el);
  }

  function renderFacts() {
    const d = detail;
    const { a, info } = d;
    const row = (k, ...v) => [h("dt", k), h("dd", ...v)];
    fill(d.els.infoList,
      row("Type", h("span.akind", icon(KIND_ICON[a.kind] || "file", 13), KIND_LABEL[a.kind] || a.kind), a.fournie ? h("span.badge.fourni", "fourni par toi") : null),
      row("Fichier", h("span.mono", fmtBytes(a.size)), " ", h("span.muted", a.ext)),
      info ? row("Géométrie", h("span.mono", nf(info.triangles)), " triangles · ", h("span.mono", nf(info.vertices)), " sommets") : null,
      info ? row("Dimensions", h("span.mono", `${fmtMeters(info.size.x)} × ${fmtMeters(info.size.y)} × ${fmtMeters(info.size.z)}`)) : null,
      info ? row("Matériaux", h("span.mono", String(info.materials))) : null,
      d.imgDims ? row("Image", h("span.mono", d.imgDims)) : null,
      row("Utilisation", h("span.badge." + (a.usedInGame ? "used" : "unused"), a.usedInGame ? "Utilisé dans le jeu" : "Non utilisé dans le jeu"),
        a.usedBy?.length ? h("span.mono.small.muted", a.usedBy.join(", ")) : null),
      a.assembly && a.assembly.role !== "root" ? row("Assemblage",
        h("a.link", { href: `#/assets?p=${encodeURIComponent(a.assembly.root)}`, onclick: (e) => { e.preventDefault(); select(a.assembly.root); } }, baseName(a.assembly.root))) : null,
      row("Origine", a.commit?.ticket ? h("a.tid", { href: `#/ticket/${a.commit.ticket}` }, a.commit.ticket) : null,
        a.commit ? h("span.muted", " ", fmtAgo(a.commit.at)) : h("span.muted", "pas encore commité")),
      row("Chemin", h("span.mono.small.adet-path", a.path)));
    if (isImage(a.ext) && !d.imgDims) {
      const im = new Image();
      im.onload = () => { if (detail === d) { d.imgDims = `${im.naturalWidth} × ${im.naturalHeight} px`; renderFacts(); } };
      im.src = fileUrl(a.path);
    }
  }

  function renderLinked() {
    const d = detail;
    if (!d || !data) return;
    const list = data.ateliers.filter((x) => x.cible === d.path);
    const asmChildren = d.a.assembly?.role === "root"
      ? data.assets.filter((x) => x.assembly?.root === d.path && x.assembly.role !== "root")
      : [];
    fill(d.els.linkedBox,
      asmChildren.length ? h("section.adet-sec", h("h3", `Éléments de cet assemblage (${asmChildren.length})`),
        h("div.adet-atlist", asmChildren.map((c) => h("a.adet-at", {
          href: `#/assets?p=${encodeURIComponent(c.path)}`,
          onclick: (e) => { e.preventDefault(); select(c.path); },
        }, h("span.badge", c.assembly?.role || c.kind), h("span.adet-at-title", baseName(c.path)), h("span.muted.small", fmtBytes(c.size)))))) : null,
      list.length ? h("section.adet-sec", h("h3", "Ateliers sur cet asset"),
        h("div.adet-atlist", list.map((x) => h("a.adet-at", { href: `#/atelier/${x.id}` },
          atelierPill(x.statut), h("span.adet-at-title", x.titre), h("span.mono.muted.small", x.id))))) : null);
  }

  async function loadHistory() {
    const d = detail;
    try {
      d.hist = (await api.assetHistory(d.path)).history;
    } catch (e) {
      if (detail === d) fill(d.els.histBox, h("div.muted.small", isMissingRoute(e) ? `Historique ${RESTART_HINT}.` : `Historique illisible : ${e.message}`));
      return;
    }
    if (detail !== d) return;
    d.els.cmpBtn.hidden = d.hist.length < 2;
    renderHist();
  }

  function showRev(hash) {
    const d = detail;
    d.rev = hash;
    if (d.cmp) d.cmp = null;
    renderStage();
    renderHist();
  }

  function toggleCompare() {
    const d = detail;
    if (d.cmp) d.cmp = null;
    else if (d.hist?.length >= 2) d.cmp = { a: d.hist[1].hash, b: d.hist[0].hash };
    d.els.cmpBtn.classList.toggle("on", !!d.cmp);
    renderStage();
    renderHist();
  }

  function setAB(which, hash) {
    const d = detail;
    d.cmp[which] = hash;
    if (d.cmp.a === d.cmp.b) {
      const other = d.hist.find((r) => r.hash !== hash);
      d.cmp[which === "a" ? "b" : "a"] = other.hash;
    }
    renderStage();
    renderHist();
  }

  function renderHist() {
    const d = detail;
    const hist = d.hist;
    if (!hist) return;
    if (!hist.length) { fill(d.els.histBox, h("div.muted.small", "Pas encore commité : aucune version précédente.")); return; }
    const shown = d.rev ?? hist[0].hash;
    fill(d.els.histBox,
      d.cmp ? h("div.atl-hint.muted.small", "Choisis A et B dans la liste ; fais glisser le curseur sur la vue.") : null,
      hist.map((x, i) => {
        const on = !d.cmp && shown === x.hash;
        const isA = d.cmp?.a === x.hash, isB = d.cmp?.b === x.hash;
        return h("div.atl-row" + (on ? ".on" : "") + (isA || isB ? ".picked" : ""),
          h("span.atl-dot" + (i === 0 ? ".head" : "")),
          h("button.atl-main", { type: "button", onclick: () => (d.cmp ? null : showRev(i === 0 ? null : x.hash)), title: d.cmp ? "" : "Afficher cette version", disabled: !!d.cmp },
            h("span.atl-top",
              h("span.atl-name", i === 0 ? "Actuelle" : `v${hist.length - i}`),
              h("span.mono.muted.small", x.hash),
              x.ticket ? h("a.tid.small", { href: `#/ticket/${x.ticket}`, onclick: (e) => e.stopPropagation() }, x.ticket) : null,
              h("span.spacer"), h("span.muted.small", fmtAgo(x.at))),
            h("span.atl-subject", { title: `${fmtDateTime(x.at)} — ${x.subject}` }, x.subject)),
          d.cmp ? h("span.atl-ab",
            h("button.abtn" + (isA ? ".on" : ""), { type: "button", title: "Mettre en A", onclick: () => setAB("a", x.hash) }, "A"),
            h("button.abtn" + (isB ? ".on" : ""), { type: "button", title: "Mettre en B", onclick: () => setAB("b", x.hash) }, "B")) : null);
      }));
  }

  const onKey = (e) => {
    if (e.key === "Escape" && detail && !document.querySelector(".overlay")) closeDetail();
  };
  document.addEventListener("keydown", onKey);
  // Le même onglet reste monté quand seul « ?p= » change (onglet Assets cliqué depuis un détail, précédent…).
  const onHash = () => {
    const m = location.hash.match(/^#\/assets(?:\?(.*))?$/);
    if (!m) return;
    const p = new URLSearchParams(m[1] || "").get("p");
    if (!p && detail) closeDetail();
    else if (p && p !== detail?.path && data) { selected = p; openDetail(p); }
  };
  window.addEventListener("hashchange", onHash);

  load();
  return {
    update() {},
    unmount() { dead = true; clearTimeout(timer); detail?.stage?.destroy(); document.removeEventListener("keydown", onKey); window.removeEventListener("hashchange", onHash); },
  };
}

const ATELIER_SORTS = [["recent", "Plus récents"], ["nom", "Nom"], ["versions", "Versions"]];

/** Onglet Ateliers : liste complète des ateliers avec filtres, tri et bascule Cartes / Liste. */
export function mountAteliers(root) {
  const KEY = `usine-ateliers:${store.state?.project?.slug ?? "?"}`;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  const f = {
    filter: saved.filter || "tous",
    q: "",
    sort: saved.sort || "recent",
    layout: saved.layout === "liste" ? "liste" : "cartes",
  };
  let data = null, dead = false, timer = 0, listSig = "";
  const expandedAt = new Set();
  const persist = () => localStorage.setItem(KEY, JSON.stringify({ filter: f.filter, sort: f.sort, layout: f.layout }));

  const filterChips = h("div.kind-chips");
  const search = h("input.search", { type: "search", placeholder: "Chercher un atelier…", oninput: (e) => { f.q = norm(e.target.value.trim()); render(); } });
  const sortSel = h("select", { title: "Tri", value: f.sort, onchange: (e) => { f.sort = e.target.value; persist(); render(); } },
    ATELIER_SORTS.map(([v, l]) => h("option", { value: v }, l)));
  const layoutBtns = h("div.seg",
    [["cartes", "Cartes", "grid"], ["liste", "Liste", "list"]].map(([k, lbl, ico]) =>
      h("button", { type: "button", title: lbl, onclick: () => { f.layout = k; persist(); listSig = ""; render(); } }, icon(ico, 14), lbl)));
  const count = h("span.muted.small");
  const listBox = h("div.at-list-wrap");
  const view = h("div.assets-main",
    h("div.view-head",
      h("h2", "Ateliers"), h("span.sub", "Création, retouche et assemblage d'assets en 3D avec un agent."), h("span.spacer"),
      h("button.btn.primary", { type: "button", onclick: () => openAtelierForm() }, icon("plus", 14), "Nouvel atelier")),
    h("div.assets-tools", h("div.search-box", icon("search", 14), search), filterChips, h("span.spacer"), sortSel, layoutBtns),
    h("div.assets-count", count),
    listBox);
  const body = h("div.assets-body", view);
  root.append(h("div.assets", body));

  async function load() {
    clearTimeout(timer);
    try {
      const d = await api.assets();
      if (dead) return;
      data = d;
      render();
    } catch (e) {
      if (dead) return;
      fill(body, h("div.unavailable",
        icon("sparkles", 28),
        h("h3", isMissingRoute(e) ? "Ateliers indisponibles" : "Ateliers illisibles"),
        h("p", isMissingRoute(e) ? `L'atelier d'assets sera ${RESTART_HINT}.` : e.message),
        h("button.btn", { type: "button", onclick: () => location.reload() }, "Réessayer")));
      return;
    }
    timer = setTimeout(load, data.ateliers.some((a) => a.statut === "en_cours" || a.statut === "preparation") ? 8000 : 30000);
  }

  function matches(a) {
    if (f.filter === "en_cours" && a.statut !== "en_cours" && a.statut !== "preparation") return false;
    if (f.filter === "valide" && a.statut !== "valide") return false;
    if (f.filter === "abandonne" && a.statut !== "abandonne") return false;
    if (f.filter === "assemblages" && !a.assemblage?.placements?.length) return false;
    if (f.q) {
      const pieces = a.assemblage?.placements?.map((p) => p.piece).join(" ") || "";
      if (!norm(`${a.id} ${a.titre} ${a.cible || ""} ${a.ticketId || ""} ${pieces}`).includes(f.q)) return false;
    }
    return true;
  }

  function sortAteliers(items) {
    const rank = (s) => (s === "en_cours" || s === "preparation" ? 0 : s === "valide" ? 1 : 2);
    return items.sort((a, b) => {
      if (f.sort === "nom") return a.titre.localeCompare(b.titre, "fr");
      if (f.sort === "versions") return (b.versions.length - a.versions.length) || (b.updatedAt - a.updatedAt);
      if (f.filter === "tous" && rank(a.statut) !== rank(b.statut)) return rank(a.statut) - rank(b.statut);
      return b.updatedAt - a.updatedAt;
    });
  }

  function render() {
    if (!data) return;
    const all = data.ateliers;
    const openCount = all.filter((a) => a.statut === "en_cours" || a.statut === "preparation").length;
    const valCount = all.filter((a) => a.statut === "valide").length;
    const abCount = all.filter((a) => a.statut === "abandonne").length;
    const asmCount = all.filter((a) => a.assemblage?.placements?.length).length;

    const filters = [
      ["tous", "Tous", all.length],
      ["en_cours", "En cours", openCount],
      ["valide", "Validés", valCount],
      ["abandonne", "Abandonnés", abCount],
      ["assemblages", "Assemblages", asmCount],
    ].filter(([, , n]) => n > 0 || f.filter === "tous");
    fill(filterChips, filters.map(([k, lbl, n]) => h("button.kchip" + (f.filter === k ? ".on" : ""), {
      type: "button",
      onclick: () => { f.filter = k; persist(); listSig = ""; render(); },
    }, lbl, h("b", String(n)))));

    for (const [i, b] of [...layoutBtns.children].entries()) b.classList.toggle("on", (i === 0) === (f.layout === "cartes"));

    const shown = sortAteliers(all.filter(matches));
    count.textContent = `${shown.length} atelier${shown.length > 1 ? "s" : ""}${shown.length !== all.length ? ` sur ${all.length}` : ""} (${openCount} en cours, ${asmCount} assemblage${asmCount > 1 ? "s" : ""})`;

    const sig = JSON.stringify([
      f, [...expandedAt],
      shown.map((a) => [a.id, a.statut, a.titre, a.cible, a.versions.length, a.updatedAt, a.ticketId, a.assemblage?.rev, a.assemblage?.fichier, a.assemblage?.placements?.length, a.assemblage?.animations?.length, a.assemblage?.points?.length]),
    ]);
    if (sig === listSig) return;
    listSig = sig;

    if (!all.length) {
      fill(listBox, h("div.at-empty",
        h("span.at-empty-ico", icon("sparkles", 16)),
        h("div", h("strong", "Aucun atelier pour le moment"),
          h("span.muted", " — ouvre un nouvel atelier pour créer ou modifier un asset 3D avec l'agent.")),
        h("span.spacer"),
        h("button.btn.small.primary", { type: "button", onclick: () => openAtelierForm() }, icon("plus", 13), "Nouvel atelier")));
      return;
    }
    if (!shown.length) {
      fill(listBox, h("div.empty", "Aucun atelier ne correspond à ces filtres."));
      return;
    }
    fill(listBox, f.layout === "liste"
      ? h("div.at-cards.liste", shown.map(atelierRow))
      : h("div.at-cards.cartes", shown.map(atelierAssemblyCard)));
  }

  function atelierAssemblyCard(a) {
    const pls = a.assemblage?.placements ?? [];
    const pieces = [...new Set(pls.map((p) => p.piece))];
    const animCount = a.assemblage?.animations?.length ?? 0;
    const ptCount = a.assemblage?.points?.length ?? 0;
    const openPieces = expandedAt.has(a.id);
    return h("div.at-card.asm.at-" + a.statut,
      h("a.at-asm-thumb-link", { href: `#/atelier/${a.id}` }, atelierThumb(a)),
      h("div.at-card-body",
        h("div.at-card-head",
          atelierPill(a.statut),
          h("span.mono.muted.small", a.id),
          pieces.length ? h("span.badge.asm", `${pieces.length} pièce${pieces.length > 1 ? "s" : ""} · ${pls.length} plac.`) : null,
          animCount ? h("span.badge", `${animCount} anim.`) : null,
          ptCount ? h("span.badge", `${ptCount} pts`) : null,
          h("span.spacer"),
          a.ticketId ? h("a.tid.small", { href: `#/ticket/${a.ticketId}` }, a.ticketId) : null),
        h("a.at-card-title", { href: `#/atelier/${a.id}` }, h("strong", a.titre)),
        a.cible ? h("div.mono.muted.small", a.cible) : null,
        pieces.length ? h("div.at-card-pieces",
          (openPieces ? pieces : pieces.slice(0, 6)).map((p) => {
            const countOf = pls.filter((x) => x.piece === p).length;
            return h("span.tag", countOf > 1 ? `${p} ×${countOf}` : p);
          }),
          pieces.length > 6 ? h("button.link-btn.small", {
            type: "button",
            onclick: () => { if (openPieces) expandedAt.delete(a.id); else expandedAt.add(a.id); listSig = ""; render(); },
          }, openPieces ? "Réduire" : `+${pieces.length - 6} autres`) : null)
          : h("div.muted.small", a.versions.length ? `${a.versions.length} version${a.versions.length > 1 ? "s" : ""}` : "En attente de version"),
        h("div.at-card-head",
          h("span.muted.small", fmtAgo(a.updatedAt)),
          h("span.spacer"),
          h("a.btn.small.ghost", { href: `#/atelier/${a.id}` }, "Ouvrir l'atelier →"))));
  }

  function atelierRow(a) {
    const pls = a.assemblage?.placements ?? [];
    const pieces = [...new Set(pls.map((p) => p.piece))];
    const animCount = a.assemblage?.animations?.length ?? 0;
    const meta = [
      h("span", KIND_LABEL[a.kind] || a.kind),
      pieces.length ? h("span", `${pieces.length} pièce${pieces.length > 1 ? "s" : ""}`) : null,
      animCount ? h("span", `${animCount} anim.`) : null,
      h("span", a.versions.length ? `${a.versions.length} version${a.versions.length > 1 ? "s" : ""}` : "en attente"),
    ];
    return h("a.at-row.at-" + a.statut, { href: `#/atelier/${a.id}`, title: a.titre },
      atelierThumb(a),
      h("div.at-row-main",
        h("div.at-row-top", h("strong.at-row-title", a.titre), h("span.mono.muted.small", a.id)),
        h("div.at-row-sub.muted.small",
          pieces.length ? pieces.slice(0, 5).join(", ") + (pieces.length > 5 ? ` (+${pieces.length - 5})` : "")
            : (a.cible || "Nouvel asset")),
        h("div.acard-meta", meta)),
      atelierPill(a.statut),
      a.ticketId ? h("a.tid.small", { href: `#/ticket/${a.ticketId}`, onclick: (e) => e.stopPropagation() }, a.ticketId) : h("span"),
      h("span.muted.small", fmtAgo(a.updatedAt)));
  }

  load();
  return {
    update() {},
    unmount() { dead = true; clearTimeout(timer); },
  };
}
