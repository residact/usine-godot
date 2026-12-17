// Vue Atelier (#/atelier/A-n) : un agent « asset » propose des versions, l'humain les regarde en 3D, commente
// (texte, images, capture annotée de la visionneuse) et valide celle qui lui plaît : elle est commitée et un ticket
// l'intègre au jeu. Statut validé ou abandonné : lecture seule.
// Asset en plusieurs pièces : un onglet par pièce (ses versions) et un onglet « Assemblage » où l'humain place les
// pièces (gizmo ou valeurs), choisit la version de chacune et règle la matière/texture de chaque élément ; les
// changements sont enregistrés par le serveur, qui les signale à l'agent avec le message suivant.
import { api, fileUrl, isMissingRoute, RESTART_HINT } from "./api.js";
import { h, fill, clear, toast, modal, confirmBox, lightbox, fmtDateTime, fmtAgo } from "./ui.js";
import { icon } from "./icons.js";
import { imageAttacher } from "./images.js";
import { conversationComponent } from "./conversation.js";
import { assetViewer, viewer3d, annotateCapture, extOf } from "./viewer3d.js";
import { atelierPill, compareView, sliderCompare, assetThumb, createSimplifyWidget, KIND_LABEL, KIND_ICON, baseName } from "./assets.js";

const SHAPE_DEFS = [
  ["box", "Boîte", [["lx", "Largeur X (m)", 1], ["ly", "Hauteur Y (m)", 1], ["lz", "Profondeur Z (m)", 1]]],
  ["cyl", "Cylindre", [["r", "Rayon (m)", 0.5], ["h", "Hauteur Y (m)", 1], ["segs", "Segments", 24]]],
  ["sphere", "Sphère", [["r", "Rayon (m)", 0.5], ["segs", "Segments", 24]]],
  ["cone", "Cône", [["r0", "Rayon bas (m)", 0.6], ["r1", "Rayon haut (m)", 0.1], ["h", "Hauteur Y (m)", 1], ["segs", "Segments", 24]]],
  ["torus", "Tore", [["R", "Grand rayon (m)", 0.8], ["r", "Petit rayon (m)", 0.25], ["segs", "Segments", 24]]],
  ["pipe", "Tube creux", [["ro", "Rayon ext. (m)", 0.6], ["ri", "Rayon int. (m)", 0.35], ["h", "Hauteur Y (m)", 1]]],
];

const ANIM_PRESETS = [
  ["pivot", "Pivot / Volet", "bascule", 1.2, "smooth", { position: [0, 0, 0], rotation: [90, 0, 0], echelle: [1, 1, 1] }, "Pivoter/ouvrir autour d'une charnière"],
  ["boucle", "Rotation continue", "boucle", 2.0, "linear", { position: [0, 0, 0], rotation: [0, 360, 0], echelle: [1, 1, 1] }, "Tourner en continu (roue, hélice, radar…)"],
  ["glisser", "Coulissement", "bascule", 1.0, "smooth", { position: [0, 0.5, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] }, "Glisser le long d'un axe (piston, trappe…)"],
  ["osciller", "Oscillation", "ping_pong", 1.6, "smooth", { position: [0, 0, 0], rotation: [0, 0, 12], echelle: [1, 1, 1] }, "Va-et-vient doux"],
  ["libre", "Personnalisée", "une_fois", 1.0, "smooth", { position: [0, 0, 0], rotation: [0, 45, 0], echelle: [1, 1, 1] }, "Animation libre"],
];

export function mountAtelier(root, id) {
  let a = null, dead = false, timer = 0, selV = null, followLast = true;
  let cmp = null;            // { a, b } numéros de versions comparées (0 = l'asset d'origine), ou null
  let cmpStyle = "curseur";  // « curseur » (superposées) ou « cote » (côte à côte)
  let viewer = null, viewerExt = null, cmpView = null;
  let conv = null, convId = null, sig = "", headSig = "", stageSig = "", versSig = "", tabsSig = "";
  // Pièces et assemblage
  let view = null;           // « assemblage » ou « version » (null : choisi au premier rendu)
  let pieceSel = null;       // pièce affichée dans la frise (null : toutes)
  let scope = null;          // vue « assemblage » limitée à une pièce (ses matières et textures), null : tout l'assemblage
  let showVersions = false;  // afficher la frise des versions dans l'onglet Assemblage (pliée par défaut pour alléger l'UI)
  let inspTab = "pieces";    // onglet d'inspecteur : "pieces" | "textures" | "animations"
  let texMode = "zones";     // sous-mode de Textures : "zones" | "piece"
  let chatScope = { cible: "assemblage", piece: null }; // cible du message envoyé à l'agent
  let chatScopeBar = null, chatTextarea = null;
  let draft = null, draftRev = -1, dirty = false, saving = false, again = false, saveTimer = 0, draftEpoch = 0;
  const MAX_UNDO = 50;
  let undoStack = [], redoStack = [], lastSnap = null;
  let asmViewer = null, selPls = [], gizmoMode = "translate", inspSig = "";
  const primaryPl = () => selPls[0] ?? null;
  let zoneSel = null;        // zone de couleur choisie (couleur d'origine #rrggbb)
  let texTarget = null;      // { kind: "zone", key } | { kind: "mat", key } | { kind: "group", keys } : mode « glisser dans la vue »
  let activeUvRefresh = null; // fonction de rafraîchissement des curseurs UV pendant le glisser dans la vue
  let shapeDraft = null;     // création/édition d'une forme simple (ghost 3D)
  let ghostInputs = null;    // champs Position/Rotation/Échelle du ghost synchronisés pendant le drag
  let boolRemoveTool = true; // retirer B après une opération booléenne A ± B
  // Animations & points d'attache
  let selAnimId = null, selPtId = null, animPlaying = false, animTime = 0, animRaf = 0, animLastTs = 0;
  let animPresetOpen = false;
  let animScrubber = null, animTimeEl = null, animPlayBtn = null;
  let markerTarget = null;   // { kind: "pivot", animId, trackIdx } | { kind: "point", ptId }
  let markerInputs = null;   // [inputX, inputY, inputZ] synchronisés pendant le drag du marqueur 3D
  let texLib = null, texLibLoading = false; // textures réutilisables : celles de l'atelier, envoyées, et du jeu
  const sent = new Set();    // textures envoyées pendant cette visite
  const tabs = h("div.at-tabs");
  const insp = h("aside.at-insp");

  const head = h("div.view-head.at-head");
  const stage = h("div.at-stage");
  const versions = h("div.at-versions");
  const about = h("div.at-about");
  const chatBox = h("div.at-chat-conv");
  const composerBox = h("div.at-composer");
  const body = h("div.at-body",
    h("div.at-left", tabs, stage, versions),
    h("aside.at-chat", h("div.at-chat-head", icon("chat", 15), h("strong", "Discussion avec l'agent"), h("span.spacer"), h("span.muted.small", "il voit tes images")), about, chatBox, composerBox));
  root.append(h("div.atelier", head, body));

  /* ---------- Chargement ---------- */

  async function load() {
    clearTimeout(timer);
    try {
      const next = await api.atelier(id);
      if (dead) return;
      a = next;
      render();
    } catch (e) {
      if (dead) return;
      fill(head, h("a.btn.ghost.small", { href: "#/assets" }, "← Assets"), h("h2", `Atelier ${id}`));
      fill(body, h("div.unavailable", icon("sparkles", 28),
        h("h3", isMissingRoute(e) ? "Atelier d'assets indisponible" : "Atelier introuvable"),
        h("p", isMissingRoute(e) ? `L'atelier d'assets sera ${RESTART_HINT}.` : e.message),
        h("a.btn", { href: "#/assets" }, "Retour aux assets")));
      return;
    }
    // En préparation ou en cours : on suit les nouvelles versions.
    timer = setTimeout(load, a.statut === "preparation" ? 1500 : a.statut === "en_cours" ? 4000 : 30000);
  }
  let refetch = 0;
  const soon = () => { clearTimeout(refetch); refetch = setTimeout(load, 400); };

  /* ---------- Rendu ---------- */

  function render() {
    if (view === null) view = a.assemblage?.placements.length ? "assemblage" : "version";
    syncDraft();
    if (view === "assemblage" && !draft) view = "version";
    const shown = shownVersions();
    const last = shown.at(-1);
    if (followLast || !shown.some((v) => v.n === selV)) selV = last?.n ?? null;
    renderTabs();
    const s = JSON.stringify([a.statut, a.titre, a.ticketId, a.versions.length, a.cible, view]);
    if (s !== sig) { sig = s; renderAbout(); renderComposer(); }
    const hs = s + selV;
    if (hs !== headSig) { headSig = hs; renderHead(); }
    renderStage();
    renderVersions();
    updateChatScopeBar();
    if (a.conversationId !== convId) {
      conv?.destroy();
      convId = a.conversationId;
      conv = conversationComponent(a.conversationId, { agentLabel: "Agent d'atelier", userLabel: "Toi", onView: soon });
      fill(chatBox, conv.el);
    }
  }

  const open = () => a.statut === "en_cours";

  function renderHead() {
    const cur = a.versions.find((v) => v.n === selV);
    fill(head,
      h("a.btn.ghost.small", { href: a.cible ? `#/assets?p=${encodeURIComponent(a.cible)}` : "#/assets" }, icon("chevron-left", 15), "Assets"),
      h("h2", a.titre), h("span.mono.muted.small", a.id),
      atelierPill(a.statut),
      h("span.akind", icon(KIND_ICON[a.kind] || "box", 12), KIND_LABEL[a.kind] || a.kind),
      a.cible ? h("a.small", { href: `#/assets?p=${encodeURIComponent(a.cible)}`, title: "Asset modifié" }, icon("box", 12), " ", h("span.mono", a.cible))
        : h("span.muted.small", "nouvel asset"),
      h("span.spacer"),
      open() ? [
        h("button.btn.danger.ghost", { type: "button", onclick: abandon }, "Abandonner"),
        h("button.btn.primary", { type: "button", disabled: !a.versions.length, onclick: validate,
          title: a.versions.length ? "Commiter cette version et créer le ticket d'intégration" : "Attends la première version de l'agent" },
          icon("check", 14), view === "assemblage" ? "Valider l'assemblage" : cur ? `Valider la version ${cur.n}` : "Valider cette version"),
      ] : a.statut === "valide" ? h("div.note.at-done", icon("check", 14), " Validé : asset commité dans assets_utilisateur/atelier/ ; ",
        a.ticketId ? h("a.link", { href: `#/ticket/${a.ticketId}` }, `ticket d'intégration ${a.ticketId} →`) : "ticket en création")
        : a.statut === "abandonne" ? h("div.note.at-done", "Atelier abandonné : consultation seule.") : null);
  }

  function renderAbout() {
    fill(about,
      h("details.at-desc", { open: !a.versions.length },
        h("summary", "Demande de départ"),
        h("div.small", a.description),
        a.usage ? h("div.small", h("span.field-label", "Usage dans le jeu"), " ", a.usage) : null,
        h("div.muted.small", `Ouvert ${fmtAgo(a.createdAt)} · copie de travail `, h("span.mono", a.worktree || "—"))));
  }

  function ensureViewer(ext) {
    if (viewer && viewerExt === ext) return viewer;
    viewer?.destroy();
    viewer = assetViewer(ext, {});
    viewerExt = ext;
    return viewer;
  }

  function renderStage() {
    if (view === "assemblage") { renderAssemblyStage(); return; }
    const s = JSON.stringify([view, a.statut, selV, cmp, a.versions.map((v) => v.fichier)]);
    if (s === stageSig) return;
    stageSig = s;
    asmViewer?.destroy(); asmViewer = null; inspSig = "";
    if (!a.versions.length) {
      viewer?.destroy(); viewer = null; cmpView?.destroy(); cmpView = null;
      fill(stage, h("div.at-wait",
        a.statut === "preparation" ? [h("div.spinner"), h("strong", "Préparation de la copie de travail…"), h("span.muted.small", "L'usine crée un dossier de travail pour l'agent ; il démarre ensuite.")]
          : a.statut === "en_cours" ? [h("div.spinner"), h("strong", "L'agent prépare la première version…"), h("span.muted.small", "Tu peux déjà lui écrire à droite.")]
            : [icon("box", 30), h("strong", "Aucune version proposée.")]));
      return;
    }
    if (cmp) {
      viewer?.destroy(); viewer = null;
      cmpView?.destroy();
      const side = (n) => (n === 0
        ? { url: fileUrl(a.cible), label: "original", sub: a.cible }
        : (({ fichier, at }) => ({ url: fileUrl(fichier), label: `v${n}`, sub: fmtDateTime(at) }))(a.versions.find((v) => v.n === n)));
      const ext = extOf(a.versions.at(-1).fichier);
      const A = side(cmp.a), B = side(cmp.b);
      cmpView = (cmpStyle === "curseur" && sliderCompare(ext, A, B))
        || compareView(ext, { ...A, label: `A · ${A.label}` }, { ...B, label: `B · ${B.label}` });
      fill(stage, cmpView.el);
      return;
    }
    cmpView?.destroy(); cmpView = null;
    const v = a.versions.find((x) => x.n === selV);
    const vw = ensureViewer(extOf(v.fichier));
    if (!stage.contains(vw.el)) fill(stage, vw.el);
    const pv = a.versions.filter((x) => pieceOfV(x) === pieceOfV(v));
    vw.setLabel?.(`${hasPieces() ? `${pieceOfV(v)} · ` : ""}version ${v.n}${v.n === pv.at(-1).n ? " · la plus récente" : ""}`);
    vw.load(fileUrl(v.fichier));
  }

  function renderVersions() {
    const list = shownVersions();
    const inAsm = view === "assemblage";
    const hideFrise = inAsm && !showVersions && !cmp;
    versions.hidden = hideFrise;
    if (hideFrise) { versSig = "hidden"; clear(versions); return; }
    const usedN = inAsm && pieceSel ? usedVersion(pieceSel)?.n : null;
    const s = JSON.stringify([selV, cmp, cmpStyle, a.statut, a.versions, a.cible, view, pieceSel, usedN, showVersions]);
    if (s === versSig) return;
    versSig = s;
    const n = list.length;
    // Avec un asset d'origine, on peut comparer n'importe quelle version à lui (« original », n = 0).
    const canCmp = !inAsm && (n >= 2 || (n >= 1 && a.cible));
    const cmpToggle = canCmp ? h("button.btn.small" + (cmp ? ".on" : ".ghost"), {
      type: "button", title: a.cible ? "Comparer une version à l'original ou à une autre version" : "Comparer deux versions",
      onclick: () => { cmp = cmp ? null : { a: a.cible ? 0 : list.at(-2).n, b: list.at(-1).n }; view = "version"; render(); },
    }, icon("compare", 13), cmp ? "Fin de la comparaison" : a.cible ? "Comparer à l'original" : "Comparer A/B") : null;
    const styleSeg = cmp ? h("div.seg", [["curseur", "Curseur"], ["cote", "Côte à côte"]].map(([k, l]) =>
      h("button" + (cmpStyle === k ? ".on" : ""), { type: "button", onclick: () => { cmpStyle = k; stageSig = ""; render(); } }, l))) : null;
    const ab = (k) => cmp ? h("span.ab",
      h("button" + (cmp.a === k ? ".on" : ""), { type: "button", title: "Mettre en A", onclick: (e) => { e.stopPropagation(); if (k !== cmp.b) { cmp.a = k; render(); } } }, "A"),
      h("button" + (cmp.b === k ? ".on" : ""), { type: "button", title: "Mettre en B", onclick: (e) => { e.stopPropagation(); if (k !== cmp.a) { cmp.b = k; render(); } } }, "B")) : null;
    const original = a.cible ? h("div.at-ver.orig" + (cmp && (cmp.a === 0 || cmp.b === 0) ? ".picked" : ""), {
      title: `Asset d'origine : ${a.cible}`,
      onclick: () => { if (!cmp) { cmp = { a: 0, b: selV ?? list.at(-1)?.n }; if (cmp.b == null) cmp = null; view = "version"; render(); } },
    },
      assetThumb(fileUrl(a.cible), extOf(a.cible), a.kind),
      h("div.at-ver-head", h("span.at-ver-n", "Original"), ab(0))) : null;
    fill(versions,
      h("div.section-head", h("h3", inAsm && pieceSel ? `Versions de « ${pieceSel} » ` : pieceSel ? `Versions de « ${pieceSel} » ` : "Versions ", h("span.muted", String(n))), h("span.spacer"),
        cmp ? h("span.muted.small", "Choisis A et B") : inAsm ? h("span.muted.small", pieceSel ? "Clique une version pour l'utiliser dans l'assemblage" : "Sélectionne une pièce pour choisir sa version") : n ? h("span.muted.small", "Clique une version pour l'afficher") : null, styleSeg, cmpToggle),
      h("div.at-frise", inAsm ? null : original, a.cible && !inAsm ? h("span.at-arrow", icon("chevron", 16)) : null,
        n ? list.map((v) => {
          const on = inAsm ? v.n === usedN : !cmp && v.n === selV;
          const lastOfPiece = v.n === a.versions.filter((x) => pieceOfV(x) === pieceOfV(v)).at(-1).n;
          const pick = () => {
            if (cmp) return;
            if (inAsm) { if (pieceSel && open()) { draft.versions[pieceSel] = v.n; if (lastOfPiece) delete draft.versions[pieceSel]; changed(true); } return; }
            selV = v.n; followLast = v.n === list.at(-1).n; render();
          };
          return h("div.at-ver" + (on ? ".on" : "") + (cmp && (cmp.a === v.n || cmp.b === v.n) ? ".picked" : ""), {
            role: "button", tabindex: "0", title: v.note,
            onclick: pick,
            onkeydown: (e) => { if (e.key === "Enter") pick(); },
          },
            assetThumb(fileUrl(v.fichier), extOf(v.fichier), a.kind, `${a.id}:${v.fichier}`),
            h("div.at-ver-head", h("span.at-ver-n", `v${v.n}`), hasPieces() && !pieceSel ? h("span.badge", pieceOfV(v)) : null,
              inAsm && on ? h("span.badge.accent", "assemblée") : lastOfPiece ? h("span.badge.accent", "dernière") : null,
              h("span.spacer"), ab(v.n) || h("span.muted.small", fmtAgo(v.at))),
            h("div.at-ver-note", v.note));
        }) : h("div.at-ver.pending", h("div.athumb", h("span.spinner")), h("div.at-ver-note.muted", a.statut === "preparation" || a.statut === "en_cours" ? "Première version en préparation…" : "Aucune version."))));
  }

  /* ---------- Pièces ---------- */

  const pieceOfV = (v) => v.piece || "principal";
  const pieces = () => [...new Set(a.versions.map(pieceOfV))];
  const hasPieces = () => pieces().length > 1 || !!a.assemblage;
  /** Un modèle 3D suffit pour l'onglet Assemblage (zones de couleur, textures), même d'une seule pièce. */
  const hasGlb = () => a.versions.some((v) => extOf(v.fichier) === ".glb");
  /** Versions montrées dans la frise : celles de la pièce choisie, sinon toutes. */
  const shownVersions = () => (pieceSel ? a.versions.filter((v) => pieceOfV(v) === pieceSel) : a.versions);
  /** Version d'une pièce utilisée dans l'assemblage (brouillon courant). */
  function usedVersion(piece) {
    const vs = a.versions.filter((v) => pieceOfV(v) === piece);
    const want = draft?.versions[piece];
    return vs.find((v) => v.n === want) ?? vs.at(-1);
  }

  function renderTabs() {
    const ps = pieces();
    const s = JSON.stringify([view, pieceSel, scope, ps, a.versions.length, !!a.assemblage, draft?.placements.map((p) => p.piece), undoStack.length, redoStack.length, open(), showVersions]);
    if (s === tabsSig) return;
    tabsSig = s;
    if (!hasPieces() && !hasGlb()) { clear(tabs); tabs.hidden = true; return; }
    tabs.hidden = false;
    const placed = new Set((draft?.placements ?? []).map((p) => p.piece));
    fill(tabs,
      draft ? h("button.at-tab" + (view === "assemblage" && !scope ? ".on" : ""), {
        type: "button", title: "Vue d'ensemble : placer, tourner, texturer et animer l'assemblage complet",
        onclick: () => {
          stopAnim(true);
          view = "assemblage"; scope = null; cmp = null; clearShape(); clearMarker();
          pieceSel = primaryPl() ? draft?.placements.find((p) => p.id === primaryPl())?.piece ?? null : null;
          chatScope = { cible: "assemblage", piece: chatScope.piece ?? ps[0] ?? null };
          render();
        },
      }, icon("layers", 14), hasPieces() ? "Assemblage" : "Textures et matières") : null,
      h("span.at-tabs-sep"),
      ps.map((p) => {
        const isGlb = a.versions.some((v) => pieceOfV(v) === p && extOf(v.fichier) === ".glb");
        const active = (scope === p) || (view === "version" && pieceSel === p);
        return h("button.at-tab" + (active ? ".on" : ""), {
          type: "button", title: `Isoler et modifier la pièce « ${p} »`,
          onclick: () => {
            stopAnim(true);
            clearShape(); clearMarker(); cmp = null; pieceSel = p; followLast = true;
            chatScope = { cible: "piece", piece: p };
            if (draft && isGlb) {
              view = "assemblage"; scope = p; selPls = []; zoneSel = null; texTarget = null;
              if (inspTab === "animations") inspTab = "pieces";
              inspSig = "";
            } else {
              view = "version"; scope = null;
            }
            render();
          },
        }, h("span", p), h("span.muted.small", String(a.versions.filter((v) => pieceOfV(v) === p).length)),
          a.assemblage && !placed.has(p) ? h("span.at-tab-dot", { title: "non placée" }) : null);
      }),
      h("span.spacer"),
      view === "assemblage" && open() && draft ? [
        h("button.btn.ghost.small", { type: "button", disabled: !undoStack.length, title: "Annuler la dernière action (Ctrl+Z)", onclick: () => undo() }, icon("history", 13), "Annuler"),
        h("button.btn.ghost.small", { type: "button", disabled: !redoStack.length, title: "Rétablir l'action annulée (Ctrl+Y / Ctrl+Maj+Z)", onclick: () => redo() }, icon("refresh", 13), "Rétablir"),
      ] : null,
      view === "assemblage" ? h("button.btn.small" + (showVersions ? ".on" : ".ghost"), {
        type: "button", title: "Afficher/masquer l'historique des versions",
        onclick: () => { showVersions = !showVersions; tabsSig = ""; renderTabs(); renderVersions(); },
      }, icon("history", 13), `Versions (${shownVersions().length})`) : null,
      view === "version" && pieceSel ? h("button.btn.ghost.small", { type: "button", onclick: () => { pieceSel = null; followLast = true; render(); } }, "Toutes les versions") : null);
  }

  /* ---------- Assemblage : brouillon local, historique Ctrl+Z, enregistrement serveur ---------- */

  const clone = (x) => JSON.parse(JSON.stringify(x));
  const snapDraft = () => (draft ? {
    placements: clone(draft.placements),
    versions: clone(draft.versions),
    materiaux: clone(draft.materiaux),
    animations: clone(draft.animations ?? []),
    points: clone(draft.points ?? []),
  } : null);

  /** Figer explicitement les numéros de versions utilisés (utile avant une opération CSG ou un undo/redo). */
  function pinVersions(snap) {
    if (!snap) return null;
    const out = clone(snap);
    for (const p of out.placements) {
      const vs = a.versions.filter((v) => pieceOfV(v) === p.piece);
      const v = vs.find((x) => x.n === out.versions[p.piece]) ?? vs.at(-1);
      if (v) out.versions[p.piece] = v.n;
    }
    return out;
  }

  function recordHistory(beforeOverride = null) {
    const cur = snapDraft();
    if (!cur) return;
    const prev = beforeOverride ?? lastSnap;
    if (!prev) { lastSnap = cur; return; }
    if (JSON.stringify(prev) === JSON.stringify(cur)) return;
    undoStack.push(clone(prev));
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack = [];
    lastSnap = cur;
    tabsSig = "";
    renderTabs();
  }

  function applySnapshot(snap) {
    draft = clone(snap);
    lastSnap = clone(snap);
    selPls = selPls.filter((pid) => draft.placements.some((p) => p.id === pid));
    asmViewer?.select(selPls, gizmoMode);
    inspSig = "";
    tabsSig = "";
    changed(true, true);
  }

  function undo() {
    if (!open() || view !== "assemblage" || !draft || !undoStack.length) return;
    stopAnim(true);
    clearShape(); clearMarker();
    const cur = pinVersions(snapDraft());
    const prev = undoStack.pop();
    if (cur) redoStack.push(cur);
    applySnapshot(prev);
  }

  function redo() {
    if (!open() || view !== "assemblage" || !draft || !redoStack.length) return;
    stopAnim(true);
    clearShape(); clearMarker();
    const cur = pinVersions(snapDraft());
    const next = redoStack.pop();
    if (cur) undoStack.push(cur);
    applySnapshot(next);
  }

  function syncDraft() {
    if (!a.assemblage) {
      // Pas encore d'assemblage : brouillon implicite (chaque pièce à l'origine), créé au premier changement.
      if (dirty || saving) return;
      const ps = [...new Set(a.versions.filter((v) => extOf(v.fichier) === ".glb").map(pieceOfV))];
      if (draftRev !== -2 || draft?._pieces !== ps.join()) {
        draft = ps.length ? { _pieces: ps.join(), placements: ps.map((p) => ({ id: `${p}-1`, piece: p, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] })), versions: {}, materiaux: {}, animations: [], points: [] } : null;
        draftRev = -2;
        inspSig = "";
        if (!lastSnap && draft) lastSnap = snapDraft();
      }
      return;
    }
    if (dirty || saving || a.assemblage.rev === draftRev) return;
    draft = {
      placements: clone(a.assemblage.placements),
      versions: clone(a.assemblage.versions),
      materiaux: clone(a.assemblage.materiaux),
      animations: clone(a.assemblage.animations ?? []),
      points: clone(a.assemblage.points ?? []),
    };
    draftRev = a.assemblage.rev;
    inspSig = "";
    if (!lastSnap || a.assemblage.parHumain === false) lastSnap = snapDraft();
  }

  /** Le brouillon a changé : vue mise à jour tout de suite, enregistrement un peu plus tard. */
  function changed(structure = false, skipHistory = false) {
    dirty = true;
    draftEpoch++;
    if (structure) { inspSig = ""; renumber(); }
    if (!skipHistory) recordHistory();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 600);
    renderAssemblyStage(true);
    renderTabs();
    renderVersions();
  }

  /** Mêmes identifiants que le serveur (« piece-1 », « piece-2 »… dans l'ordre) : pas de rechargement après l'enregistrement. */
  function renumber() {
    const count = new Map();
    const renamed = new Map();
    for (const p of draft.placements) {
      const k = (count.get(p.piece) ?? 0) + 1;
      count.set(p.piece, k);
      const nid = `${p.piece}-${k}`;
      renamed.set(p.id, nid);
      p.id = nid;
    }
    selPls = selPls.map((id) => renamed.get(id) ?? id).filter((id, i, arr) => arr.indexOf(id) === i);
    const valid = new Set(draft.placements.map((p) => p.id));
    if (draft.animations?.length) {
      draft.animations = draft.animations
        .map((clip) => ({
          ...clip,
          pistes: clip.pistes.map((tr) => ({ ...tr, cible: renamed.get(tr.cible) ?? tr.cible })).filter((tr) => valid.has(tr.cible)),
        }))
        .filter((clip) => clip.pistes.length > 0);
    }
    if (draft.points?.length) {
      draft.points = draft.points.map((pt) => {
        const np = pt.parent ? (renamed.get(pt.parent) ?? pt.parent) : undefined;
        return { ...pt, parent: np && valid.has(np) ? np : undefined };
      });
    }
  }

  async function save() {
    if (saving) { again = true; return; }
    saving = true;
    const ep = draftEpoch;
    try {
      const res = await api.atelierAssemblage(id, draft);
      if (dead) return;
      a = res;
      if (ep !== draftEpoch) {
        // Une modification (ou Ctrl+Z) est survenue pendant l'enregistrement : on ré-enregistre l'état local sans l'écraser.
        again = true;
      } else if (!again) {
        dirty = false; draftRev = -1;
        syncDraft();
        renderAssemblyStage(true);
      }
    } catch (e) {
      toast(isMissingRoute(e) ? `L'assemblage sera ${RESTART_HINT}.` : e.message, "error");
      dirty = false; draftRev = -1; again = false;
      syncDraft();
      renderAssemblyStage(true);
    } finally {
      saving = false;
      if (again) { again = false; save(); }
    }
  }

  /** Placements affichés : tout l'assemblage, ou seulement ceux d'une pièce (à l'origine si elle n'est pas placée). */
  const shownPlacements = () => {
    if (!scope) return draft?.placements ?? [];
    const own = (draft?.placements ?? []).filter((p) => p.piece === scope);
    return own.length ? own : [{ id: `${scope}-1`, piece: scope, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] }];
  };
  /** Planche des vues de référence (matériaux « projection ») et boîte de l'assemblage, pour la visionneuse. */
  const projectionOf = () => (a.projection ? { texture: a.projection.texture, vues: a.projection.vues, colonnes: a.projection.colonnes ?? null, modele: a.assemblage?.colonnes ?? null, box: a.assemblage?.boite ?? null } : null);
  const parts = () => shownPlacements().flatMap((p) => {
    const v = usedVersion(p.piece);
    return v && extOf(v.fichier) === ".glb" ? [{ ...p, url: fileUrl(v.fichier) }] : [];
  });

  function renderAssemblyStage(force = false) {
    if (view !== "assemblage" || !draft) return;
    const s = JSON.stringify([a.statut, draft, a.versions.length, scope, a.projection?.texture, a.assemblage?.boite]);
    if (s === stageSig && !force) return;
    stageSig = s;
    viewer?.destroy(); viewer = null; viewerExt = null; cmpView?.destroy(); cmpView = null;
    if (!asmViewer) {
      asmViewer = viewer3d({
        label: "assemblage",
        onPick: (hit, mod) => {
          if (shapeDraft || markerTarget || animPlaying) return;
          if (!hit) {
            selPls = [];
            pieceSel = scope || null;
          } else if (mod?.shift || mod?.ctrl) {
            if (selPls.includes(hit.placement)) selPls = selPls.filter((x) => x !== hit.placement);
            else selPls = [...selPls, hit.placement];
            pieceSel = hit.piece;
          } else {
            selPls = [hit.placement];
            pieceSel = hit.piece;
          }
          if (hit?.materiau) {
            const c = asmViewer.allMaterials().find((m) => m.key === `${hit.piece}/${hit.materiau}`)?.zone;
            if (c && c !== zoneSel) { zoneSel = c; if (texTarget?.kind === "zone") texTarget = null; }
            if (inspTab === "textures") texMode = "piece";
          }
          asmViewer.select(selPls, gizmoMode);
          inspSig = "";
          renderInspector(hit?.materiau);
          renderVersions();
        },
        onTransform: open() ? (pid, t) => {
          if (animPlaying) stopAnim(true);
          const p = draft.placements.find((x) => x.id === pid);
          if (!p) return;
          Object.assign(p, t);
          writeTransformInputs(p);
          dirty = true;
          draftEpoch++;
          clearTimeout(saveTimer);
          saveTimer = setTimeout(save, 600);
        } : null,
        onTransformMany: open() ? (updates) => {
          if (animPlaying) stopAnim(true);
          let touched = false;
          for (const [pid, t] of Object.entries(updates)) {
            const p = draft.placements.find((x) => x.id === pid);
            if (!p) continue;
            Object.assign(p, t);
            touched = true;
          }
          if (!touched) return;
          dirty = true;
          draftEpoch++;
          clearTimeout(saveTimer);
          saveTimer = setTimeout(save, 600);
        } : null,
        onTransformEnd: open() ? () => recordHistory() : null,
      });
    }
    if (!stage.contains(asmViewer.el) || !stage.contains(insp)) {
      const v = h("div.at-asm-view", {
        ondragover: (e) => {
          const t = e.dataTransfer?.types ?? [];
          if (open() && (t.includes("Files") || t.includes("text/x-usine-texture") || t.includes("text/x-usine-texture-part"))) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; v.classList.add("drop"); }
        },
        ondragleave: () => v.classList.remove("drop"),
        ondrop: (e) => { v.classList.remove("drop"); dropTexture(e); },
      }, asmViewer.el, h("div.at-drop-hint", "Dépose la texture sur un élément (ou Maj + déposer sur une sous-partie seule)"));
      fill(stage, h("div.at-asm", v, insp));
    }
    const list = parts();
    if (!list.length) {
      renderInspector();
      return;
    }
    asmViewer.loadAssembly(list, draft.materiaux, fileUrl, projectionOf()).then(() => {
      if (dead) return;
      if (shapeDraft) asmViewer.setShapeGhost(shapeDraft, shapeDraft.gizmo, onGhostTransform);
      else if (markerTarget) syncMarkerGizmo();
      else if (selPls.length) asmViewer.select(selPls, gizmoMode);
      syncAnimVisuals();
      renderInspector();
    });
    renderInspector();
  }

  /* ---------- Formes simples (ghost 3D + ajout/soustraction CSG) ---------- */

  function clearShape() {
    if (!shapeDraft) return;
    shapeDraft = null;
    ghostInputs = null;
    asmViewer?.clearShapeGhost();
  }

  function clearMarker() {
    if (!markerTarget) return;
    markerTarget = null;
    markerInputs = null;
    asmViewer?.setMarkerGizmo(null);
  }

  function stopAnim(clearPose = true) {
    if (animRaf) { cancelAnimationFrame(animRaf); animRaf = 0; }
    animPlaying = false;
    animLastTs = 0;
    if (clearPose && draft) {
      animTime = 0;
      asmViewer?.clearAnimationPose(draft.placements);
    }
    if (animPlayBtn) animPlayBtn.textContent = "▶ Jouer";
    if (animScrubber && clearPose) animScrubber.value = "0";
    if (animTimeEl && clearPose) animTimeEl.textContent = "0.00 s";
  }

  function activeClip() {
    const list = draft?.animations ?? [];
    if (!list.length) { selAnimId = null; return null; }
    const hit = list.find((c) => c.id === selAnimId) ?? list[0];
    selAnimId = hit.id;
    return hit;
  }

  function clipTotalDur(clip) {
    const d = Math.max(0.05, Number(clip?.duree) || 1);
    return clip?.mode === "ping_pong" ? d * 2 : d;
  }

  function syncAnimVisuals() {
    if (!asmViewer || !draft) return;
    if (inspTab === "animations" && !scope) {
      asmViewer.setAttachmentMarkers(draft.points ?? [], selPtId);
      const c = activeClip();
      if (c && (animPlaying || animTime > 0)) asmViewer.setAnimationPose(c, animTime, draft.placements);
    } else {
      asmViewer.setAttachmentMarkers([], null);
    }
  }

  function syncMarkerGizmo() {
    if (!markerTarget || !asmViewer || !draft) { asmViewer?.setMarkerGizmo(null); return; }
    if (markerTarget.kind === "pivot") {
      const clip = (draft.animations ?? []).find((c) => c.id === markerTarget.animId);
      const tr = clip?.pistes?.[markerTarget.trackIdx];
      if (!tr) { clearMarker(); return; }
      const pos = tr.pivot ?? asmViewer.placementBounds(tr.cible)?.center ?? [0, 0, 0];
      tr.pivot = [...pos];
      asmViewer.setMarkerGizmo({ position: pos, color: 0xffd166 }, (np) => {
        tr.pivot = np;
        markerInputs?.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = String(np[i]); });
        dirty = true; draftEpoch++; clearTimeout(saveTimer); saveTimer = setTimeout(save, 600);
      });
    } else if (markerTarget.kind === "point") {
      const pt = (draft.points ?? []).find((x) => x.id === markerTarget.ptId);
      if (!pt) { clearMarker(); return; }
      asmViewer.setMarkerGizmo({ position: pt.position, color: 0xff8997 }, (np) => {
        pt.position = np;
        markerInputs?.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = String(np[i]); });
        asmViewer.setAttachmentMarkers(draft.points ?? [], selPtId);
        dirty = true; draftEpoch++; clearTimeout(saveTimer); saveTimer = setTimeout(save, 600);
      });
    }
  }

  function togglePlayAnim() {
    const clip = activeClip();
    if (!clip) return;
    if (animPlaying) { stopAnim(false); return; }
    clearMarker(); clearShape();
    animPlaying = true;
    if (animPlayBtn) animPlayBtn.textContent = "⏸ Pause";
    const total = clipTotalDur(clip);
    if (animTime >= total) animTime = 0;
    animLastTs = performance.now();
    const tick = (now) => {
      if (!animPlaying || dead) return;
      const dt = Math.min(0.1, (now - animLastTs) / 1000);
      animLastTs = now;
      animTime += dt;
      if (clip.mode === "boucle" || clip.mode === "ping_pong") {
        animTime = animTime % total;
      } else if (animTime >= total) {
        animTime = total;
        asmViewer?.setAnimationPose(clip, animTime, draft.placements);
        if (animScrubber) animScrubber.value = String(animTime);
        if (animTimeEl) animTimeEl.textContent = `${animTime.toFixed(2)} s`;
        stopAnim(false);
        return;
      }
      asmViewer?.setAnimationPose(clip, animTime, draft.placements);
      if (animScrubber) animScrubber.value = String(animTime);
      if (animTimeEl) animTimeEl.textContent = `${animTime.toFixed(2)} s`;
      animRaf = requestAnimationFrame(tick);
    };
    animRaf = requestAnimationFrame(tick);
  }

  function onGhostTransform(tf) {
    if (!shapeDraft) return;
    Object.assign(shapeDraft, tf);
    if (ghostInputs) {
      for (const k of ["position", "rotation", "echelle"]) {
        ghostInputs[k]?.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = String(shapeDraft[k][i]); });
      }
    }
  }

  function openShapeCreator(defaultMode) {
    if (!open()) return;
    stopAnim(true);
    clearMarker();
    const center = asmViewer?.selectionCenter(scope ? [shownPlacements()[0]?.id].filter(Boolean) : selPls) ?? [0, 0, 0];
    const mode = defaultMode ?? (scope || selPls.length ? "ajouter" : "nouvelle");
    shapeDraft = {
      mode,
      forme: "box",
      nom: "",
      materiau: "",
      couleur: "#9ea7b4",
      params: { lx: 0.8, ly: 0.8, lz: 0.8, r: 0.5, h: 1, r0: 0.6, r1: 0.1, R: 0.8, ro: 0.6, ri: 0.35, segs: 24 },
      position: center,
      rotation: [0, 0, 0],
      echelle: [1, 1, 1],
      gizmo: "translate",
    };
    asmViewer?.setShapeGhost(shapeDraft, shapeDraft.gizmo, onGhostTransform);
    inspSig = "";
    renderInspector();
  }

  function shapeEditor(edit) {
    if (!shapeDraft) return null;
    const def = SHAPE_DEFS.find((d) => d[0] === shapeDraft.forme) ?? SHAPE_DEFS[0];
    const targetNames = scope ? [scope] : selPls;
    const canCsg = !!(scope || selPls.length);
    ghostInputs = { position: [], rotation: [], echelle: [] };

    const vecRow = (k, label, step) => {
      const inputs = [0, 1, 2].map((i) => h("input", {
        type: "number", step: String(step), value: String(shapeDraft[k][i]), disabled: !edit,
        onchange: (e) => {
          const v = Number(e.target.value);
          if (!Number.isFinite(v) || (k === "echelle" && Math.abs(v) < 1e-4)) { e.target.value = String(shapeDraft[k][i]); return; }
          shapeDraft[k][i] = v;
          asmViewer?.updateShapeGhost(shapeDraft, shapeDraft.gizmo);
        },
      }));
      ghostInputs[k] = inputs;
      return h("div.at-vec", h("span.field-label", label), inputs);
    };

    const modes = (scope ? [["ajouter", "Ajouter (+)"], ["supprimer", "Couper (−)"]] : [["nouvelle", "Nouvelle pièce"], ["ajouter", "Ajouter (+)"], ["supprimer", "Couper (−)"]]);
    const syncGhost = () => asmViewer?.updateShapeGhost(shapeDraft, shapeDraft.gizmo);

    return h("section.at-insp-sec.at-shape-box",
      h("div.at-insp-title", h("strong", "Forme simple"), h("span.spacer"),
        h("button.icon-btn", { type: "button", title: "Fermer", onclick: () => { clearShape(); inspSig = ""; renderInspector(); } }, icon("x", 14))),
      h("div.seg.at-shape-modes", modes.map(([m, l]) => h("button" + (shapeDraft.mode === m ? ".on" : ""), {
        type: "button",
        disabled: (m !== "nouvelle" && !canCsg),
        title: m !== "nouvelle" && !canCsg ? "Sélectionne d'abord une ou plusieurs sous-parties" : "",
        onclick: () => { shapeDraft.mode = m; syncGhost(); inspSig = ""; renderInspector(); },
      }, l))),
      shapeDraft.mode !== "nouvelle"
        ? h("div.muted.small", `Cible : ${targetNames.join(", ")}`)
        : h("label.at-mat-row", h("span.field-label", "Nom"),
            h("input", { type: "text", value: shapeDraft.nom, placeholder: def[0], oninput: (e) => { shapeDraft.nom = e.target.value; } })),
      h("label.at-mat-row", h("span.field-label", "Forme"),
        h("select", { value: shapeDraft.forme, onchange: (e) => { shapeDraft.forme = e.target.value; syncGhost(); inspSig = ""; renderInspector(); } },
          SHAPE_DEFS.map(([k, l]) => h("option", { value: k }, l)))),
      h("div.at-shape-grid", def[2].map(([pk, plabel, pdef]) => h("label.at-mat-row",
        h("span.field-label", plabel),
        h("input", {
          type: "number", min: pk === "segs" ? "6" : pk.startsWith("r") && def[0] === "cone" ? "0" : "0.02",
          max: pk === "segs" ? "96" : "1000", step: pk === "segs" ? "2" : "0.05",
          value: String(shapeDraft.params[pk] ?? pdef),
          oninput: (e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && (v > 0 || (pk.startsWith("r") && def[0] === "cone" && v >= 0))) {
              shapeDraft.params[pk] = v;
              syncGhost();
            }
          },
        })))),
      shapeDraft.mode !== "supprimer" ? h("div.at-mat-row", h("span.field-label", "Couleur"),
        h("input.at-swatch", { type: "color", value: shapeDraft.couleur, onchange: (e) => { shapeDraft.couleur = e.target.value; syncGhost(); } }),
        h("input", { type: "text", value: shapeDraft.materiau, placeholder: "matériau (optionnel)", oninput: (e) => { shapeDraft.materiau = e.target.value; } })) : null,
      h("div.seg", [["translate", "Déplacer"], ["rotate", "Tourner"], ["scale", "Échelle"]].map(([m, l]) =>
        h("button" + (shapeDraft.gizmo === m ? ".on" : ""), {
          type: "button",
          onclick: () => { shapeDraft.gizmo = m; syncGhost(); inspSig = ""; renderInspector(); },
        }, l))),
      vecRow("position", "Position (m)", 0.05),
      vecRow("rotation", "Rotation (°)", 5),
      vecRow("echelle", "Échelle", 0.05),
      h("div.at-group-actions",
        h("button.btn.small.ghost", { type: "button", onclick: () => { clearShape(); inspSig = ""; renderInspector(); } }, "Annuler"),
        h("button.btn.small.primary", {
          type: "button",
          onclick: async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            const old = btn.textContent;
            btn.textContent = "Application…";
            try {
              if (dirty || saving) { clearTimeout(saveTimer); await save(); }
              const before = pinVersions(snapDraft());
              const res = await api.atelierForme(id, {
                mode: shapeDraft.mode,
                nom: shapeDraft.nom.trim() || undefined,
                forme: shapeDraft.forme,
                params: shapeDraft.params,
                position: shapeDraft.position,
                rotation: shapeDraft.rotation,
                echelle: shapeDraft.echelle,
                couleur: shapeDraft.couleur,
                materiau: shapeDraft.materiau.trim() || undefined,
                cibles: !scope && shapeDraft.mode !== "nouvelle" ? selPls : undefined,
                piece: scope || undefined,
              });
              a = res;
              clearShape();
              dirty = false; draftRev = -1;
              syncDraft();
              recordHistory(before);
              toast("Forme appliquée", "ok");
              render();
            } catch (err) {
              toast(isMissingRoute(err) ? `Formes simples ${RESTART_HINT}.` : err.message, "error");
              btn.disabled = false;
              btn.textContent = old;
            }
          },
        }, icon("check", 13), shapeDraft.mode === "nouvelle" ? "Créer la pièce" : shapeDraft.mode === "ajouter" ? "Ajouter la matière" : "Soustraire")));
  }

  /* ---------- Inspecteur : placements, multi-sélection, transformation, matières ---------- */

  let tfInputs = null; // { position: [inputs], rotation, echelle } du placement sélectionné
  function writeTransformInputs(p) {
    if (!tfInputs || selPls.length !== 1 || selPls[0] !== p.id) return;
    for (const k of ["position", "rotation", "echelle"]) tfInputs[k].forEach((inp, i) => { if (document.activeElement !== inp) inp.value = String(p[k][i]); });
  }

  function renderInspector(focusMat) {
    if (!draft) return;
    const edit = open();
    selPls = selPls.filter((pid) => draft.placements.some((p) => p.id === pid));
    const sels = selPls.map((pid) => draft.placements.find((p) => p.id === pid)).filter(Boolean);
    const sel = sels.length === 1 ? sels[0] : null;
    if (scope && inspTab === "animations") inspTab = "pieces";
    const s = JSON.stringify([selPls, draft.placements.map((p) => p.id), draft.versions, a.statut, a.assemblage?.apercu, saving || dirty,
      asmViewer ? asmViewer.allMaterials().length : 0, draft.materiaux, zoneSel, texLib?.length ?? -1, scope, a.projection?.texture,
      !!shapeDraft, shapeDraft?.mode, shapeDraft?.forme, shapeDraft?.gizmo, texTarget, boolRemoveTool, inspTab, texMode,
      selAnimId, selPtId, animPlaying, animPresetOpen, markerTarget, draft.animations, draft.points]);
    if (s === inspSig && !focusMat) return;
    inspSig = s;
    const ps = pieces();
    const pick = (pid, e) => {
      if (e?.shiftKey || e?.ctrlKey || e?.metaKey) {
        if (selPls.includes(pid)) selPls = selPls.filter((x) => x !== pid);
        else selPls = [...selPls, pid];
      } else {
        selPls = [pid];
      }
      pieceSel = draft.placements.find((p) => p.id === pid)?.piece ?? null;
      if (inspTab === "textures") texMode = "piece";
      asmViewer?.select(selPls, gizmoMode);
      inspSig = "";
      renderInspector();
      renderVersions();
    };
    const toggleSel = (pid) => {
      if (selPls.includes(pid)) selPls = selPls.filter((x) => x !== pid);
      else selPls = [...selPls, pid];
      pieceSel = selPls.length ? draft.placements.find((p) => p.id === selPls[0])?.piece ?? null : null;
      asmViewer?.select(selPls, gizmoMode);
      inspSig = "";
      renderInspector();
      renderVersions();
    };

    const add = h("select", ps.map((p) => h("option", { value: p }, p)));
    const listEl = h("div.at-pl-list",
      draft.placements.length ? draft.placements.map((p) => {
        const idx = selPls.indexOf(p.id);
        const on = idx >= 0;
        const badge = sels.length === 2 && on ? h("span.at-ab-badge." + (idx === 0 ? "a" : "b"), idx === 0 ? "A" : "B")
          : sels.length > 2 && on ? h("span.at-ab-badge", String(idx + 1)) : null;
        return h("div.at-pl" + (on ? ".on" : ""), { onclick: (e) => pick(p.id, e) },
          h("input.at-pl-chk", { type: "checkbox", checked: on, title: "Multi-sélectionner (Maj/Ctrl+clic)", onclick: (e) => { e.stopPropagation(); toggleSel(p.id); } }),
          badge,
          h("span.at-pl-name", p.id),
          p.echelle[0] < 0 ? h("span.badge", { title: "symétrique (échelle x négative)" }, "miroir") : null,
          h("span.spacer"),
          open() ? h("button.icon-btn", { type: "button", title: `Parler de la pièce « ${p.piece} » à l'agent`, onclick: (e) => {
            e.stopPropagation();
            chatScope = { cible: "piece", piece: p.piece };
            updateChatScopeBar();
            chatTextarea?.focus();
          } }, icon("chat", 13)) : null,
          edit ? h("button.icon-btn", { type: "button", title: "Dupliquer en miroir gauche/droite", onclick: (e) => {
            e.stopPropagation();
            draft.placements.push({ ...clone(p), id: `${p.piece}-tmp${Date.now()}`, position: [-p.position[0], p.position[1], p.position[2]], rotation: [p.rotation[0], -p.rotation[1], -p.rotation[2]], echelle: [-p.echelle[0], p.echelle[1], p.echelle[2]] });
            changed(true);
          } }, icon("compare", 14)) : null,
          edit ? h("button.icon-btn", { type: "button", title: "Retirer de l'assemblage", onclick: (e) => {
            e.stopPropagation();
            draft.placements = draft.placements.filter((x) => x !== p);
            selPls = selPls.filter((x) => x !== p.id);
            asmViewer?.select(selPls);
            changed(true);
          } }, icon("x", 14)) : null);
      })
        : h("div.muted.small", "Aucune pièce placée."),
      edit ? h("div.at-pl-add", add, h("button.btn.small", { type: "button", onclick: () => {
        draft.placements.push({ id: `${add.value}-tmp${Date.now()}`, piece: add.value, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] });
        changed(true);
      } }, icon("plus", 13), "Placer")) : null);

    let tf = null;
    tfInputs = null;
    if (sel) {
      const vecRow = (k, label, step) => {
        const inputs = [0, 1, 2].map((i) => h("input", {
          type: "number", step: String(step), value: String(sel[k][i]), disabled: !edit, title: `${label} ${"xyz"[i]}`,
          onchange: (e) => {
            const v = Number(e.target.value);
            if (!Number.isFinite(v) || (k === "echelle" && Math.abs(v) < 1e-4)) { e.target.value = String(sel[k][i]); return; }
            if (k === "rotation" || k === "echelle") {
              const next = [...sel[k]];
              next[i] = v;
              const tfOut = asmViewer?.setPlacementInPlace(sel.id, { [k]: next });
              if (tfOut) { Object.assign(sel, tfOut); writeTransformInputs(sel); }
              else sel[k][i] = v;
            } else {
              sel[k][i] = v;
            }
            changed();
          },
        }));
        tfInputs ??= {};
        tfInputs[k] = inputs;
        return h("div.at-vec", h("span.field-label", label), inputs);
      };
      const gz = h("div.seg", [["translate", "Déplacer"], ["rotate", "Tourner"], ["scale", "Échelle"]].map(([m, l]) =>
        h("button" + (gizmoMode === m ? ".on" : ""), { type: "button", disabled: !edit, onclick: () => { gizmoMode = m; asmViewer?.setGizmoMode(m); inspSig = ""; renderInspector(); } }, l)));
      const vs = a.versions.filter((v) => pieceOfV(v) === sel.piece);
      const used = usedVersion(sel.piece);
      tf = h("section.at-insp-sec",
        h("div.at-insp-title", h("strong", sel.id), h("span.muted.small", `pièce ${sel.piece}`)),
        edit ? gz : null,
        vecRow("position", "Position (m)", 0.05), vecRow("rotation", "Rotation (°)", 5), vecRow("echelle", "Échelle", 0.05),
        vs.length > 1 ? h("label.at-vec", h("span.field-label", "Version"),
          h("select", { disabled: !edit, value: String(used?.n ?? ""), onchange: (e) => {
            const n = Number(e.target.value);
            if (n === vs.at(-1).n) delete draft.versions[sel.piece]; else draft.versions[sel.piece] = n;
            changed(true);
          } }, [...vs].reverse().map((v) => h("option", { value: String(v.n) }, `v${v.n}${v === vs.at(-1) ? " (dernière)" : ""}`)))) : null);
    }

    const shapeBtn = edit ? h("button.btn.small" + (shapeDraft ? ".primary" : ".ghost"), {
      type: "button", title: "Créer une forme simple (nouvelle sous-partie, ajout ou soustraction de matière)",
      onclick: () => (shapeDraft ? (clearShape(), inspSig = "", renderInspector()) : openShapeCreator()),
    }, icon("plus", 13), "Forme") : null;

    const animCount = (draft.animations ?? []).length;
    const inspTabs = h("div.seg.at-insp-tabs",
      [
        ["pieces", scope ? "Formes" : "Pièces", icon("box", 12)],
        ["textures", "Textures", icon("palette", 12)],
        ...(!scope ? [["animations", animCount ? `Animations (${animCount})` : "Animations", icon("film", 12)]] : []),
      ].map(([tabKey, label, ico]) => h("button" + (inspTab === tabKey ? ".on" : ""), {
        type: "button",
        onclick: () => {
          if (inspTab === tabKey) return;
          if (inspTab === "animations") stopAnim(true);
          clearMarker(); clearShape();
          if (tabKey !== "textures") { texTarget = null; }
          inspTab = tabKey;
          inspSig = "";
          syncAnimVisuals();
          renderInspector(focusMat);
        },
      }, ico, " ", label)));

    if (scope) {
      fill(insp,
        h("section.at-insp-sec", h("div.at-insp-title", h("strong", `Pièce « ${scope} »`), h("span.spacer"),
          saving || dirty ? h("span.muted.small", "enregistrement…") : null,
          h("button.btn.ghost.small", { type: "button", title: "Revenir à l'assemblage complet", onclick: () => {
            scope = null; selPls = []; clearShape(); clearMarker(); inspSig = "";
            chatScope = { cible: "assemblage", piece: scope }; render();
          } }, icon("layers", 12), "Assemblage")),
          h("div.muted.small", draft.placements.some((p) => p.piece === scope)
            ? "Réglages communs à tous ses placements dans l'assemblage."
            : "Pas encore placée dans l'assemblage : montrée à l'origine.")),
        inspTabs,
        inspTab === "textures"
          ? [zonesSection(edit), materialEditors(scope, edit, focusMat)]
          : [
              h("section.at-insp-sec",
                h("div.at-insp-title", h("strong", "Sculpture & formes"), h("span.spacer"), shapeBtn),
                !shapeDraft ? h("div.muted.small", "Ajoute ou soustrais une forme simple sur cette pièce, ou demande des retouches à l'agent ci-contre.") : null),
              shapeEditor(edit),
            ]);
      syncTexDrag();
      return;
    }

    const render = a.assemblage?.apercu;
    let tabBody = null;
    if (inspTab === "pieces") {
      const multi = sels.length >= 2 ? multiSelectionInspector(sels, edit) : null;
      tabBody = [
        h("section.at-insp-sec",
          h("div.at-insp-title", h("strong", "Pièces placées"), h("span.spacer"),
            saving || dirty ? h("span.muted.small", "enregistrement…") : null,
            sels.length >= 2 ? h("button.btn.small.ghost", { type: "button", onclick: () => { selPls = []; asmViewer?.select([]); inspSig = ""; renderInspector(); } }, "Tout désélectionner") : null,
            shapeBtn),
          listEl,
          h("div.muted.small", "Clique pour sélectionner (Maj+clic : plusieurs). Tourner pivote la pièce sur place.")),
        shapeEditor(edit),
        multi,
        tf,
        h("details.at-fold",
          h("summary", icon("camera", 13), " Rendu Godot ", render ? h("span.badge", a.assemblage.apercuRev === a.assemblage.rev ? "à jour" : "précédent") : null),
          h("div.at-fold-body",
            h("button.btn.small.ghost", { type: "button", title: "Rendre l'assemblage dans Godot (~15 s)", onclick: (e) => godotRender(e.currentTarget) }, icon("camera", 13), "Rendre dans Godot"),
            render ? h("img.at-render", { src: fileUrl(render), alt: "Rendu Godot de l'assemblage", onclick: () => lightbox(fileUrl(render)) })
              : h("div.muted.small", "Pas encore de rendu : clique « Rendre dans Godot » ou demande à l'agent."))),
      ];
    } else if (inspTab === "textures") {
      const canPieceTex = !!(sel || sels.length);
      const texSwitch = h("div.seg",
        h("button" + (texMode === "zones" || !canPieceTex ? ".on" : ""), { type: "button", onclick: () => { texMode = "zones"; inspSig = ""; renderInspector(); } }, "Zones de couleur"),
        h("button" + (texMode === "piece" && canPieceTex ? ".on" : ""), {
          type: "button", disabled: !canPieceTex,
          title: canPieceTex ? "Régler la pièce sélectionnée seule" : "Clique une pièce dans la vue 3D d'abord",
          onclick: () => { texMode = "piece"; inspSig = ""; renderInspector(); },
        }, sel ? `Pièce : ${sel.piece}` : sels.length ? `${sels.length} pièces` : "Pièce seule"));
      tabBody = [
        h("section.at-insp-sec",
          h("div.at-insp-title", h("strong", "Mode de texturage"), h("span.spacer"), saving || dirty ? h("span.muted.small", "enregistrement…") : null),
          texSwitch),
        texMode === "piece" && canPieceTex
          ? (sel ? materialEditors(sel.piece, edit, focusMat) : multiMaterialsInspector(sels, edit))
          : zonesSection(edit),
      ];
    } else {
      tabBody = animationsInspector(edit);
    }

    fill(insp, inspTabs, tabBody);
    syncTexDrag();
    syncAnimVisuals();
  }

  /** Panneau de modification groupée + booléens A±B pour 2+ sous-parties sélectionnées. */
  function multiSelectionInspector(sels, edit) {
    const gz = h("div.seg", [["translate", "Déplacer"], ["rotate", "Tourner"], ["scale", "Échelle"]].map(([m, l]) =>
      h("button" + (gizmoMode === m ? ".on" : ""), { type: "button", disabled: !edit, onclick: () => { gizmoMode = m; asmViewer?.setGizmoMode(m); inspSig = ""; renderInspector(); } }, l)));

    const deltaRow = (label, step, defVal, applyFn) => {
      const inputs = [0, 1, 2].map(() => h("input", { type: "number", step: String(step), value: String(defVal), disabled: !edit }));
      const btn = h("button.btn.small.ghost", {
        type: "button", disabled: !edit, title: `Appliquer ${label} aux ${sels.length} sous-parties`,
        onclick: () => {
          const vals = inputs.map((inp) => Number(inp.value));
          if (vals.some((v) => !Number.isFinite(v))) return;
          applyFn(vals);
          inputs.forEach((inp) => { inp.value = String(defVal); });
          changed();
        },
      }, "OK");
      return h("div.at-vec.at-vec-go", h("span.field-label", label), ...inputs, btn);
    };

    const alignAxis = (axis) => {
      const avg = Math.round((sels.reduce((s, p) => s + p.position[axis], 0) / sels.length) * 1000) / 1000;
      for (const p of sels) p.position[axis] = avg;
      changed();
    };

    const boolSection = sels.length === 2 ? (() => {
      const [pA, pB] = sels;
      const runBool = async (op) => {
        try {
          if (dirty || saving) { clearTimeout(saveTimer); await save(); }
          const before = pinVersions(snapDraft());
          a = await api.atelierBooleen(id, { op, cibleId: pA.id, outilId: pB.id, retirerOutil: boolRemoveTool });
          selPls = [pA.id];
          dirty = false; draftRev = -1;
          syncDraft();
          recordHistory(before);
          toast(op === "add" ? `Fusionné : ${pA.id} + ${pB.id}` : `Découpé : ${pA.id} − ${pB.id}`, "ok");
          render();
        } catch (err) {
          toast(isMissingRoute(err) ? `Opérations booléennes ${RESTART_HINT}.` : err.message, "error");
        }
      };
      return h("div.at-bool-box",
        h("div.at-insp-title", h("strong", "Opération booléenne"), h("span.muted.small", `${pA.id} (A) & ${pB.id} (B)`)),
        h("div.at-group-actions",
          h("button.btn.small", { type: "button", disabled: !edit, onclick: () => runBool("add") }, icon("plus", 13), "Fusionner (A + B)"),
          h("button.btn.small.warn", { type: "button", disabled: !edit, onclick: () => runBool("cut") }, icon("x", 13), "Découper (A − B)"),
          h("button.btn.small.ghost", { type: "button", disabled: !edit, title: "Échanger cible A et outil B", onclick: () => { selPls = [pB.id, pA.id]; asmViewer?.select(selPls, gizmoMode); inspSig = ""; renderInspector(); } }, "Inverser A ↔ B")),
        h("label.small.simp-check", h("input", { type: "checkbox", checked: boolRemoveTool, disabled: !edit, onchange: (e) => { boolRemoveTool = e.target.checked; } }), " Retirer B de l'assemblage après l'opération"));
    })() : null;

    return h("section.at-insp-sec",
      h("div.at-insp-title", h("strong", `Sélection (${sels.length} sous-parties)`), h("span.muted.small", sels.map((p) => p.id).join(" · "))),
      edit ? gz : null,
      deltaRow("Δ Pos. (m)", 0.05, 0, ([dx, dy, dz]) => { for (const p of sels) { p.position[0] += dx; p.position[1] += dy; p.position[2] += dz; } }),
      deltaRow("Δ Rot. (°)", 5, 0, ([rx, ry, rz]) => {
        for (const p of sels) {
          const next = [p.rotation[0] + rx, p.rotation[1] + ry, p.rotation[2] + rz];
          const tfOut = asmViewer?.setPlacementInPlace(p.id, { rotation: next });
          if (tfOut) Object.assign(p, tfOut);
          else p.rotation = next;
        }
      }),
      deltaRow("× Échelle", 0.05, 1, ([sx, sy, sz]) => {
        if (Math.abs(sx) < 1e-4 || Math.abs(sy) < 1e-4 || Math.abs(sz) < 1e-4) return;
        for (const p of sels) {
          const next = [p.echelle[0] * sx, p.echelle[1] * sy, p.echelle[2] * sz];
          const tfOut = asmViewer?.setPlacementInPlace(p.id, { echelle: next });
          if (tfOut) Object.assign(p, tfOut);
          else p.echelle = next;
        }
      }),
      h("div.at-group-actions",
        edit ? h("button.btn.small.ghost", { type: "button", onclick: () => {
          for (const p of sels) draft.placements.push({ ...clone(p), id: `${p.piece}-tmp${Date.now()}-${Math.random()}` });
          changed(true);
        } }, icon("plus", 12), "Dupliquer") : null,
        edit ? h("button.btn.small.ghost", { type: "button", title: "Dupliquer en miroir X", onclick: () => {
          for (const p of sels) draft.placements.push({ ...clone(p), id: `${p.piece}-tmp${Date.now()}-${Math.random()}`, position: [-p.position[0], p.position[1], p.position[2]], rotation: [p.rotation[0], -p.rotation[1], -p.rotation[2]], echelle: [-p.echelle[0], p.echelle[1], p.echelle[2]] });
          changed(true);
        } }, icon("compare", 12), "Miroir X") : null,
        edit ? h("button.btn.small.ghost", { type: "button", onclick: () => alignAxis(0) }, "Aligner X") : null,
        edit ? h("button.btn.small.ghost", { type: "button", onclick: () => alignAxis(1) }, "Aligner Y") : null,
        edit ? h("button.btn.small.ghost", { type: "button", onclick: () => alignAxis(2) }, "Aligner Z") : null,
        edit ? h("button.btn.small.danger.ghost", { type: "button", onclick: () => {
          const drop = new Set(selPls);
          draft.placements = draft.placements.filter((x) => !drop.has(x.id));
          selPls = [];
          asmViewer?.select([]);
          changed(true);
        } }, icon("trash", 12), "Retirer") : null),
      boolSection);
  }

  function multiMaterialsInspector(sels, edit) {
    const uniquePieces = [...new Set(sels.map((p) => p.piece))];
    const groupMats = uniquePieces.flatMap((piece) => (asmViewer?.materialsOf(piece) ?? []).map((m) => ({ piece, name: m.name, key: `${piece}/${m.name}` })));
    const groupPseudoZone = { key: `sel:${uniquePieces.join(",")}`, nom: `${uniquePieces.length} pièces`, couleur: "#ffffff", membres: groupMats };
    const groupTexLib = groupMats.length ? textureLibBlock(
      common(groupPseudoZone, "texture"),
      (path) => { setZone(groupPseudoZone, { texture: path, projection: null }); changed(); },
      "text/x-usine-texture-part",
      edit,
      `Appliquer sur les ${sels.length} sous-parties sélectionnées`,
    ) : null;
    const groupMatBlock = groupMats.length ? h("section.at-insp-sec",
      h("div.at-insp-title", h("strong", `Matières des ${sels.length} sous-parties`), h("span.muted.small", uniquePieces.join(", "))),
      h("div.at-mat-row", h("span.field-label", "Couleur"),
        h("input.at-swatch", { type: "color", value: common(groupPseudoZone, "couleur") ?? "#cccccc", disabled: !edit, onchange: (e) => { setZone(groupPseudoZone, { couleur: e.target.value }); changed(); } }),
        edit && groupMats.some((m) => draft.materiaux[m.key]?.texture) ? h("button.btn.ghost.small", { type: "button", onclick: () => { setZone(groupPseudoZone, { texture: null }); changed(); } }, "Retirer textures") : null),
      groupTexLib) : null;
    return [groupMatBlock, ...uniquePieces.map((piece) => materialEditors(piece, edit, null))];
  }

  function animationsInspector(edit) {
    draft.animations ??= [];
    draft.points ??= [];
    const list = draft.animations;
    const clip = activeClip();
    const total = clip ? clipTotalDur(clip) : 1;

    const addClipPreset = (presetKey) => {
      const def = ANIM_PRESETS.find((x) => x[0] === presetKey) ?? ANIM_PRESETS[0];
      const baseId = def[0] === "libre" ? "animation" : def[0];
      const used = new Set(list.map((c) => c.id));
      let cid = baseId;
      for (let i = 2; used.has(cid); i++) cid = `${baseId}_${i}`;
      const targetId = primaryPl() ?? draft.placements[0]?.id;
      if (!targetId) { toast("Place d'abord une pièce dans l'assemblage.", "error"); return; }
      const b = asmViewer?.placementBounds(targetId);
      const endPose = clone(def[5]);
      const newClip = {
        id: cid,
        nom: cid,
        mode: def[2],
        duree: def[3],
        lissage: def[4],
        description: "",
        pistes: [{
          cible: targetId,
          ...(b ? { pivot: b.center } : {}),
          cles: [{ t: 0, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] }, { t: 1, ...endPose }],
        }],
      };
      list.push(newClip);
      selAnimId = cid;
      animPresetOpen = false;
      stopAnim(true);
      changed();
    };

    const headerSec = h("section.at-insp-sec",
      h("div.at-insp-title", h("strong", "Animations"), h("span.spacer"),
        saving || dirty ? h("span.muted.small", "enregistrement…") : null,
        edit ? h("button.btn.small" + (animPresetOpen ? ".primary" : ""), { type: "button", onclick: () => { animPresetOpen = !animPresetOpen; inspSig = ""; renderInspector(); } }, icon("plus", 13), "Nouvelle") : null),
      animPresetOpen || !list.length ? h("div.at-anim-presets",
        h("div.muted.small", "Choisis un comportement générique (modifiable ensuite) :"),
        h("div.at-group-actions", ANIM_PRESETS.map(([k, lbl, , , , , hint]) =>
          h("button.btn.small.ghost", { type: "button", disabled: !edit || !draft.placements.length, title: hint, onclick: () => addClipPreset(k) }, lbl)))) : null,
      list.length ? [
        h("div.at-anim-clips", list.map((c) => h("button.btn.small" + (c.id === clip?.id ? ".on" : ".ghost"), {
          type: "button",
          onclick: () => { stopAnim(true); clearMarker(); selAnimId = c.id; inspSig = ""; renderInspector(); },
        }, c.nom))),
        clip ? (() => {
          animTime = Math.min(animTime, total);
          animPlayBtn = h("button.btn.small.primary", { type: "button", onclick: togglePlayAnim }, animPlaying ? "⏸ Pause" : "▶ Jouer");
          animScrubber = h("input", {
            type: "range", min: "0", max: String(total), step: "0.01", value: String(animTime),
            oninput: (e) => {
              if (animPlaying) stopAnim(false);
              animTime = Number(e.target.value);
              if (animTimeEl) animTimeEl.textContent = `${animTime.toFixed(2)} s`;
              asmViewer?.setAnimationPose(clip, animTime, draft.placements);
            },
          });
          animTimeEl = h("span.at-val", `${animTime.toFixed(2)} s`);
          return h("div.at-anim-player",
            animPlayBtn,
            h("button.btn.small.ghost", { type: "button", title: "Revenir au repos", onclick: () => stopAnim(true) }, "⏹"),
            animScrubber,
            animTimeEl,
            h("span.muted.small", `/ ${total.toFixed(2)} s`));
        })() : null,
      ] : h("div.muted.small", "Aucune animation : clique un modèle ci-dessus pour animer une pièce sur place ou le long d'un axe."));

    let clipSec = null;
    if (clip) {
      const addTargetSel = h("select", draft.placements.map((p) => h("option", { value: p.id, selected: p.id === primaryPl() }, p.id)));
      const pivotBounds = (pid, side) => {
        const b = asmViewer?.placementBounds(pid);
        if (!b) return [0, 0, 0];
        const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, c = b.center;
        if (side === "haut") return [c[0], y1, c[2]];
        if (side === "bas") return [c[0], y0, c[2]];
        if (side === "avant") return [c[0], c[1], z0];
        if (side === "arriere") return [c[0], c[1], z1];
        if (side === "gauche") return [x0, c[1], c[2]];
        if (side === "droite") return [x1, c[1], c[2]];
        return c;
      };
      const ensureTwoKeys = (tr) => {
        if (!tr.cles.length) tr.cles.push({ t: 0, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] });
        if (tr.cles.length === 1) tr.cles.push({ t: 1, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] });
        tr.cles.sort((a, b) => a.t - b.t);
        tr.cles[0].t = 0;
        tr.cles[tr.cles.length - 1].t = 1;
      };
      clipSec = h("section.at-insp-sec",
        h("div.at-insp-title", h("strong", clip.nom), h("span.muted.small", `${clip.mode} · ${clip.duree} s`), h("span.spacer"),
          edit ? h("button.icon-btn", { type: "button", title: "Supprimer cette animation", onclick: () => {
            stopAnim(true); clearMarker();
            draft.animations = list.filter((x) => x !== clip);
            selAnimId = draft.animations[0]?.id ?? null;
            changed();
          } }, icon("trash", 13)) : null),
        h("label.at-mat-row", h("span.field-label", "Nom"),
          h("input", { type: "text", value: clip.nom, disabled: !edit, onchange: (e) => { const v = e.target.value.trim(); if (v) { clip.nom = v; changed(); } } })),
        h("div.at-anim-meta",
          h("label.at-mat-row", h("span.field-label", "Mode"),
            h("select", { disabled: !edit, value: clip.mode, onchange: (e) => { stopAnim(true); clip.mode = e.target.value; changed(); } },
              [["bascule", "Bascule (aller / retour)"], ["boucle", "Boucle continue"], ["ping_pong", "Ping-pong"], ["une_fois", "Une fois"], ["parametre", "Pilotée par le jeu (0..1)"]].map(([k, l]) => h("option", { value: k }, l)))),
          h("label.at-mat-row", h("span.field-label", "Durée (s)"),
            h("input", { type: "number", min: "0.05", max: "120", step: "0.1", value: String(clip.duree), disabled: !edit, onchange: (e) => { const v = Number(e.target.value); if (v >= 0.05 && v <= 120) { stopAnim(true); clip.duree = v; changed(); } } })),
          h("label.at-mat-row", h("span.field-label", "Lissage"),
            h("select", { disabled: !edit, value: clip.lissage, onchange: (e) => { clip.lissage = e.target.value; changed(); } },
              [["smooth", "Doux (départ & arrivée)"], ["linear", "Linéaire (constant)"], ["ease_in", "Accéléré"], ["ease_out", "Décéléré"]].map(([k, l]) => h("option", { value: k }, l)))),
          h("label.at-mat-row", h("span.field-label", "Déclencheur"),
            h("input", { type: "text", value: clip.description ?? "", placeholder: "ex. touche G, en vol, en approche…", disabled: !edit, onchange: (e) => { clip.description = e.target.value.trim() || undefined; changed(); } }))),
        h("div.at-insp-title", h("strong.small", "Pistes (pièces animées)"), h("span.spacer"),
          edit && draft.placements.length ? [addTargetSel, h("button.btn.small.ghost", { type: "button", onclick: () => {
            const cId = addTargetSel.value;
            const b = asmViewer?.placementBounds(cId);
            clip.pistes.push({ cible: cId, ...(b ? { pivot: b.center } : {}), cles: [{ t: 0, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] }, { t: 1, position: [0, 0, 0], rotation: [90, 0, 0], echelle: [1, 1, 1] }] });
            changed();
          } }, icon("plus", 12), "Piste")] : null),
        clip.pistes.map((tr, ti) => {
          ensureTwoKeys(tr);
          const k0 = tr.cles[0], k1 = tr.cles[tr.cles.length - 1];
          const isPivotPick = markerTarget?.kind === "pivot" && markerTarget.animId === clip.id && markerTarget.trackIdx === ti;
          const pv = tr.pivot ?? asmViewer?.placementBounds(tr.cible)?.center ?? [0, 0, 0];
          const pvInputs = [0, 1, 2].map((i) => h("input", {
            type: "number", step: "0.05", value: String(pv[i] ?? 0), disabled: !edit,
            onchange: (e) => {
              const v = Number(e.target.value);
              if (!Number.isFinite(v)) return;
              tr.pivot = [...pv]; tr.pivot[i] = v;
              if (isPivotPick) syncMarkerGizmo();
              changed();
            },
          }));
          if (isPivotPick) markerInputs = pvInputs;
          const keyVec = (keyObj, prop, label, step, def) => {
            const cur = keyObj[prop] ?? [...def];
            return h("div.at-vec", h("span.field-label", label), [0, 1, 2].map((i) => h("input", {
              type: "number", step: String(step), value: String(cur[i]), disabled: !edit,
              onchange: (e) => {
                const v = Number(e.target.value);
                if (!Number.isFinite(v) || (prop === "echelle" && Math.abs(v) < 1e-4)) { e.target.value = String(cur[i]); return; }
                const arr = [...(keyObj[prop] ?? def)];
                arr[i] = v;
                keyObj[prop] = arr;
                if (animTime > 0) asmViewer?.setAnimationPose(clip, animTime, draft.placements);
                changed();
              },
            })));
          };
          return h("div.at-anim-track",
            h("div.at-mat-head", h("strong.mono.small", tr.cible), h("span.spacer"),
              edit && clip.pistes.length > 1 ? h("button.icon-btn", { type: "button", title: "Retirer cette piste", onclick: () => { clearMarker(); clip.pistes.splice(ti, 1); changed(); } }, icon("x", 13)) : null),
            h("div.at-pivot-row",
              h("span.field-label", "Pivot"),
              h("div.at-pivot-presets", [["centre", "Centre"], ["haut", "Haut"], ["bas", "Bas"], ["avant", "Avant"], ["arriere", "Arrière"], ["gauche", "G"], ["droite", "D"]].map(([side, lbl]) =>
                h("button.btn.ghost.small", { type: "button", disabled: !edit, onclick: () => {
                  tr.pivot = pivotBounds(tr.cible, side);
                  if (isPivotPick) syncMarkerGizmo();
                  changed();
                } }, lbl)),
              edit ? h("button.btn.small" + (isPivotPick ? ".primary" : ".ghost"), { type: "button", title: "Placer le pivot au gizmo dans la vue 3D", onclick: () => {
                if (isPivotPick) clearMarker();
                else { stopAnim(true); clearShape(); markerTarget = { kind: "pivot", animId: clip.id, trackIdx: ti }; syncMarkerGizmo(); }
                inspSig = ""; renderInspector();
              } }, icon("crosshair", 12), isPivotPick ? "OK" : "Gizmo") : null)),
            h("details.at-fold",
              h("summary", `Pivot exact (${pv.map((n) => Number(n).toFixed(2)).join(", ")})`),
              h("div.at-fold-body", h("div.at-vec", h("span.field-label", "XYZ (m)"), pvInputs))),
            keyVec(k1, "position", "Pos. fin (m)", 0.05, [0, 0, 0]),
            keyVec(k1, "rotation", "Rot. fin (°)", 5, [0, 0, 0]),
            keyVec(k1, "echelle", "Échelle fin", 0.05, [1, 1, 1]),
            h("div.at-group-actions",
              h("label.small.simp-check", h("input", { type: "checkbox", checked: k0.visible === false, disabled: !edit, onchange: (e) => { if (e.target.checked) k0.visible = false; else delete k0.visible; changed(); } }), " Cacher au début (t=0)"),
              h("label.small.simp-check", h("input", { type: "checkbox", checked: k1.visible === false, disabled: !edit, onchange: (e) => { if (e.target.checked) k1.visible = false; else delete k1.visible; changed(); } }), " Cacher à la fin (t=1)")),
            h("details.at-fold",
              h("summary", `Pose de départ (t=0) & clés (${tr.cles.length})`),
              h("div.at-fold-body",
                keyVec(k0, "position", "Pos. début", 0.05, [0, 0, 0]),
                keyVec(k0, "rotation", "Rot. début", 5, [0, 0, 0]),
                keyVec(k0, "echelle", "Échelle déb.", 0.05, [1, 1, 1]),
                edit ? h("button.btn.small.ghost", { type: "button", onclick: () => { tr.cles.splice(tr.cles.length - 1, 0, { t: 0.5, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] }); changed(); } }, icon("plus", 12), "Ajouter une clé à t=0.5") : null,
                tr.cles.slice(1, -1).map((km, mi) => h("div.at-key-mid",
                  h("div.at-mat-row", h("span.field-label", "Instant (0..1)"),
                    h("input", { type: "number", min: "0.01", max: "0.99", step: "0.05", value: String(km.t), disabled: !edit, onchange: (e) => { const v = Number(e.target.value); if (v > 0 && v < 1) { km.t = v; tr.cles.sort((a, b) => a.t - b.t); changed(); } } }),
                    edit ? h("button.icon-btn", { type: "button", onclick: () => { tr.cles.splice(mi + 1, 1); changed(); } }, icon("x", 12)) : null),
                  keyVec(km, "position", "Position", 0.05, [0, 0, 0]),
                  keyVec(km, "rotation", "Rotation (°)", 5, [0, 0, 0]))))));
        }));
    }

    const pts = draft.points;
    const ptsSec = h("details.at-fold", { open: pts.length > 0 || markerTarget?.kind === "point" },
      h("summary", icon("crosshair", 13), ` Points d'attache / Sockets (${pts.length})`),
      h("div.at-fold-body",
        h("div.at-group-actions",
          h("span.muted.small", "Points nommés exportés dans le .glb (effets, lumières, projectiles, caméra…)."),
          h("span.spacer"),
          edit ? h("button.btn.small.ghost", { type: "button", onclick: () => {
            const used = new Set(pts.map((p) => p.id));
            let pid = "point_1";
            for (let i = 2; used.has(pid); i++) pid = `point_${i}`;
            const center = asmViewer?.selectionCenter(selPls) ?? [0, 0, 0];
            pts.push({ id: pid, ...(primaryPl() ? { parent: primaryPl() } : {}), position: center, rotation: [0, 0, 0], role: "" });
            selPtId = pid;
            changed();
          } }, icon("plus", 12), "Ajouter") : null),
        pts.map((pt, pi) => {
          const isPick = markerTarget?.kind === "point" && markerTarget.ptId === pt.id;
          const pInputs = [0, 1, 2].map((i) => h("input", {
            type: "number", step: "0.05", value: String(pt.position[i]), disabled: !edit,
            onchange: (e) => { const v = Number(e.target.value); if (Number.isFinite(v)) { pt.position[i] = v; if (isPick) syncMarkerGizmo(); changed(); } },
          }));
          if (isPick) markerInputs = pInputs;
          return h("div.at-anim-track" + (pt.id === selPtId ? ".on" : ""), { onclick: () => { if (selPtId !== pt.id) { selPtId = pt.id; syncAnimVisuals(); } } },
            h("div.at-mat-head",
              h("input", { type: "text", value: pt.id, disabled: !edit, style: { width: "130px" }, onchange: (e) => { const v = e.target.value.trim(); if (v) { pt.id = v; selPtId = v; changed(); } } }),
              edit ? h("button.btn.small" + (isPick ? ".primary" : ".ghost"), { type: "button", title: "Déplacer ce point au gizmo 3D", onclick: (e) => {
                e.stopPropagation();
                if (isPick) clearMarker();
                else { stopAnim(true); clearShape(); selPtId = pt.id; markerTarget = { kind: "point", ptId: pt.id }; syncMarkerGizmo(); }
                inspSig = ""; renderInspector();
              } }, icon("crosshair", 12), isPick ? "OK" : "Gizmo") : null,
              h("span.spacer"),
              edit ? h("button.icon-btn", { type: "button", onclick: (e) => { e.stopPropagation(); if (isPick) clearMarker(); pts.splice(pi, 1); changed(); } }, icon("trash", 12)) : null),
            h("label.at-mat-row", h("span.field-label", "Parent"),
              h("select", { disabled: !edit, value: pt.parent ?? "", onchange: (e) => { pt.parent = e.target.value || undefined; changed(); } },
                h("option", { value: "" }, "(racine de l'asset)"),
                draft.placements.map((p) => h("option", { value: p.id }, p.id)))),
            h("label.at-mat-row", h("span.field-label", "Rôle"),
              h("input", { type: "text", value: pt.role ?? "", placeholder: "effet, lumière, caméra, contact…", disabled: !edit, onchange: (e) => { pt.role = e.target.value.trim() || undefined; changed(); } })),
            h("div.at-vec", h("span.field-label", "Position (m)"), pInputs));
        })));

    return [headerSec, clipSec, ptsSec];
  }

  /** Bibliothèque partagée de textures cliquables et glissables. */
  function textureLibBlock(curTex, onPick, dragMime, edit, titleHint) {
    loadTexLib();
    if (!edit) return null;
    const nameOf = (p) => p.split("/").pop().replace(/^[0-9a-f]{8}-/, "");
    const gameNames = new Set((texLib ?? []).map(nameOf));
    const seen = new Set();
    const uniq = (p) => { const k = nameOf(p); if (seen.has(k)) return false; seen.add(k); return true; };
    const mine = [
      ...(a.bibliotheque ?? []).filter((x) => x.source === "discussion" || !gameNames.has(nameOf(x.chemin))).map((x) => x.chemin),
      ...Object.values(draft.materiaux).map((r) => r.texture).filter((t) => t && !gameNames.has(nameOf(t))),
      ...sent,
    ].filter(uniq);
    const others = (texLib ?? []).filter(uniq);
    if (!mine.length && !others.length) return null;
    return [mine, others].map((group, gi) => group.length ? [
      h("div.at-texlib-head.small.muted", gi === 0 ? `Cet asset / discussion (${group.length})` : `Autres assets du jeu (${group.length})`),
      h("div.at-texlib", { title: titleHint },
        group.map((p) => h("button.at-texlib-it" + (curTex && nameOf(p) === nameOf(curTex) ? ".on" : ""), {
          type: "button", title: `${p}\n${titleHint}`, draggable: "true", onclick: () => onPick(p),
          ondragstart: (e) => { e.dataTransfer.setData(dragMime, p); e.dataTransfer.effectAllowed = "copy"; },
        }, h("img", { src: fileUrl(p), alt: p.split("/").pop(), loading: "lazy" }))))] : null);
  }

  /** Contrôles UV (taille m, décalage, angle, glisser dans la vue, recentrer) partagés entre zones et sous-parties. */
  function uvPlacementControls(getReg, patchReg, targetSpec, edit) {
    const toPos = (t) => Math.round((Math.log(t / 0.05) / Math.log(400)) * 1000);
    const toT = (p) => Math.round(0.05 * Math.pow(400, p / 1000) * 1000) / 1000;
    const mk = (min, max, step, onIn) => h("input", { type: "range", min: String(min), max: String(max), step: String(step), disabled: !edit,
      oninput: (e) => onIn(Number(e.target.value)), onchange: () => changed() });
    const sT = mk(0, 1000, 1, (v) => { patchReg({ taille: toT(v) }); live(); });
    const nT = h("input", { type: "number", min: "0.02", step: "0.05", disabled: !edit, onchange: (e) => { const v = Number(e.target.value); if (v > 0) { patchReg({ taille: v }); changed(); } } });
    const sX = mk(0, 1, 0.005, (v) => { patchReg({ decalage: [v, getReg().decalage?.[1] ?? 0] }); live(); });
    const sY = mk(0, 1, 0.005, (v) => { patchReg({ decalage: [getReg().decalage?.[0] ?? 0, v] }); live(); });
    const sA = mk(-180, 180, 1, (v) => { patchReg({ angle: v }); live(); });
    const oX = h("span.at-val"), oY = h("span.at-val"), oA = h("span.at-val");
    const refresh = () => {
      const r = getReg(), t = r.taille ?? 1;
      if (document.activeElement !== sT) sT.value = String(toPos(t));
      if (document.activeElement !== nT) nT.value = String(t);
      sX.value = String(r.decalage?.[0] ?? 0); oX.textContent = (r.decalage?.[0] ?? 0).toFixed(2);
      sY.value = String(r.decalage?.[1] ?? 0); oY.textContent = (r.decalage?.[1] ?? 0).toFixed(2);
      sA.value = String(r.angle ?? 0); oA.textContent = `${Math.round(r.angle ?? 0)}°`;
    };
    refresh();
    const isActive = texTarget && JSON.stringify(texTarget) === JSON.stringify(targetSpec);
    if (isActive || !activeUvRefresh) activeUvRefresh = refresh;
    const drag = h("button.btn.small" + (isActive ? ".primary" : ".ghost"), {
      type: "button", disabled: !edit,
      title: "Dans la vue : glisser déplace la texture, molette change sa taille, Maj + molette la tourne",
      onclick: () => { texTarget = isActive ? null : targetSpec; inspSig = ""; renderInspector(); },
    }, icon("palette", 13), isActive ? "Glisser : actif (clic pour finir)" : "Glisser la texture dans la vue");
    const r0 = getReg();
    return h("div.at-texplace",
      h("div.at-texplace-head", drag, isActive ? h("span.muted.small", "glisser : déplacer · molette : taille · Maj + molette : tourner") : null),
      h("details.at-fold",
        h("summary", `Placement UV (${(r0.taille ?? 1).toFixed(2)} m · ${Math.round(r0.angle ?? 0)}°)`),
        h("div.at-fold-body",
          h("label.at-mat-row", h("span.field-label", "Taille"), sT, nT, h("span.muted.small", "m")),
          h("label.at-mat-row", h("span.field-label", "Glisser ↔"), sX, oX),
          h("label.at-mat-row", h("span.field-label", "Glisser ↕"), sY, oY),
          h("label.at-mat-row", h("span.field-label", "Angle"), sA, oA),
          edit && (r0.decalage || r0.angle || (r0.taille ?? 1) !== 1) ? h("button.btn.ghost.small", { type: "button", onclick: () => { patchReg({ decalage: null, angle: null, taille: null }); changed(); } }, icon("refresh", 12), "Recentrer") : null)));
  }

  /** Une carte par matériau de la pièce : couleur, métal, rugosité, émission, texture + bibliothèque et placement UV. */
  function materialEditors(piece, edit, focusMat) {
    const ms = asmViewer?.materialsOf(piece) ?? [];
    if (!ms.length) return h("section.at-insp-sec", h("div.at-insp-title", h("strong", `Matières de « ${piece} »`)), h("div.muted.small", "Chargement…"));
    const cards = ms.map((m) => {
      const key = `${piece}/${m.name}`;
      const r = draft.materiaux[key] ?? {};
      const patch = (partial) => {
        const cur = { ...(draft.materiaux[key] ?? {}) };
        for (const [k, v] of Object.entries(partial)) {
          if (v === undefined || v === null || v === "") delete cur[k]; else cur[k] = v;
        }
        if (Object.keys(cur).length) draft.materiaux[key] = cur; else delete draft.materiaux[key];
      };
      const set = (k, v) => { patch({ [k]: v }); changed(); };
      const slider = (k, label, orig) => {
        const out = h("span.at-val", (r[k] ?? orig).toFixed(2));
        return h("label.at-mat-row", h("span.field-label", label),
          h("input", { type: "range", min: "0", max: "1", step: "0.01", value: String(r[k] ?? orig), disabled: !edit,
            oninput: (e) => { out.textContent = Number(e.target.value).toFixed(2); }, onchange: (e) => set(k, Number(e.target.value)) }), out);
      };
      const fileIn = h("input", { type: "file", accept: "image/png,image/jpeg", hidden: true, onchange: async (e) => {
        const f = e.target.files[0];
        e.target.value = "";
        if (!f) return;
        try {
          const ext = /\.jpe?g$/i.test(f.name) || f.type === "image/jpeg" ? "jpg" : "png";
          const { path } = await api.upload(new File([f], `texture-${piece}-${m.name}-${Date.now().toString(36)}.${ext}`, { type: f.type }), "piece");
          sent.add(path);
          patch({ texture: path, projection: null });
          changed();
        } catch (err) { toast(`Texture non envoyée : ${err.message}`, "error"); }
      } });
      const custom = Object.keys(r).length > 0;
      const lib = textureLibBlock(
        r.texture,
        (path) => { patch({ texture: path, projection: null }); changed(); },
        "text/x-usine-texture-part",
        edit,
        `Clic : poser sur « ${piece}/${m.name} » · Glisser : poser sur une sous-partie précise`,
      );
      return h("div.at-mat" + (focusMat === m.name ? ".focus" : "") + (custom ? ".custom" : ""), { dataset: { mat: m.name } },
        h("div.at-mat-head",
          h("input.at-swatch", { type: "color", value: r.couleur ?? m.couleur, disabled: !edit, title: "Couleur (multipliée par la texture)", onchange: (e) => set("couleur", e.target.value) }),
          h("strong", m.name), custom ? h("span.badge.accent", "modifié") : null, h("span.spacer"),
          edit && custom ? h("button.icon-btn", { type: "button", title: "Revenir au matériau d'origine", onclick: () => { delete draft.materiaux[key]; if (texTarget?.kind === "mat" && texTarget.key === key) texTarget = null; changed(); inspSig = ""; renderInspector(m.name); } }, icon("refresh", 13)) : null),
        slider("metal", "Métal", m.metal),
        slider("rugosite", "Rugosité", m.rugosite),
        h("label.at-mat-row", h("span.field-label", "Émission"),
          h("input.at-swatch", { type: "color", value: r.emission ?? m.emission, disabled: !edit, onchange: (e) => set("emission", e.target.value) }),
          r.emission && edit ? h("button.btn.ghost.small", { type: "button", onclick: () => set("emission", "#000000") }, "Éteindre") : null),
        a.projection ? h("label.at-mat-row", h("span.field-label", "Images"),
          h("span.small", h("input", { type: "checkbox", checked: !!r.projection, disabled: !edit, onchange: (e) => {
            if (e.target.checked) { patch({ projection: true, texture: null }); changed(); } else set("projection", null);
          } }), " peindre avec les images de référence")) : null,
        h("div.at-mat-row", h("span.field-label", "Texture"),
          r.texture ? h("img.at-tex", { src: fileUrl(r.texture), alt: "texture", title: r.texture, onclick: () => lightbox(fileUrl(r.texture)) }) : h("span.muted.small", m.texture ? "celle du modèle" : "aucune"),
          edit ? [fileIn, h("button.btn.ghost.small", { type: "button", onclick: () => fileIn.click() }, icon("image", 13), r.texture ? "Changer" : "Choisir…")] : null,
          edit && r.texture ? h("button.btn.ghost.small", { type: "button", onclick: () => { if (texTarget?.kind === "mat" && texTarget.key === key) texTarget = null; set("texture", null); } }, "Retirer") : null),
        lib,
        r.texture ? uvPlacementControls(() => draft.materiaux[key] ?? {}, (p) => patch(p), { kind: "mat", key }, edit) : null);
    });
    if (focusMat) setTimeout(() => insp.querySelector(`.at-mat[data-mat="${CSS.escape(focusMat)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
    return h("section.at-insp-sec",
      h("div.at-insp-title", h("strong", `Matières de « ${piece} »`), h("span.muted.small", "sous-partie seule")),
      edit ? h("div.muted.small", "Clique un élément dans la vue pour aller à sa matière, ou applique une texture ici sans toucher aux autres pièces.") : null,
      cards);
  }

  async function godotRender(btn) {
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = "Rendu…";
    try {
      if (dirty || saving) { clearTimeout(saveTimer); await save(); }
      a = await api.atelierApercu(id);
      inspSig = "";
      renderInspector();
      if (a.assemblage?.apercu) lightbox(fileUrl(a.assemblage.apercu));
    } catch (e) {
      toast(isMissingRoute(e) ? `Le rendu Godot sera ${RESTART_HINT}.` : e.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  }

  /* ---------- Zones de couleur : une texture posée d'un coup sur tous les éléments d'une même couleur ---------- */

  /** Zones : matériaux de toutes les pièces regroupés par couleur d'origine (stable quand on les modifie). */
  function zones() {
    const by = new Map();
    for (const m of asmViewer?.allMaterials() ?? []) {
      if (!by.has(m.zone)) by.set(m.zone, []);
      by.get(m.zone).push(m);
    }
    // Zone peinte par une texture du modèle : nommée par son matériau, montrée par sa texture.
    return [...by].map(([key, membres]) => ({ key, couleur: membres[0].couleur, nom: key.startsWith("texture:") ? key.slice(8) : null, apercu: membres[0].apercu, membres }))
      .sort((x, y) => y.membres.length - x.membres.length);
  }

  function loadTexLib() {
    if (texLib || texLibLoading) return;
    texLibLoading = true;
    api.assets().then((r) => {
      texLib = (r.assets ?? []).filter((x) => /\.(png|jpe?g)$/i.test(x.path) && x.kind === "texture").map((x) => x.path);
    }).catch(() => { texLib = []; }).finally(() => { texLibLoading = false; if (!dead) { inspSig = ""; renderInspector(); } });
  }

  function zonesSection(edit) {
    activeUvRefresh = null;
    const zs = zones();
    if (!zs.length) return h("section.at-insp-sec", h("div.at-insp-title", h("strong", "Zones de couleur")), h("div.muted.small", "Chargement du modèle…"));
    if (!zs.some((z) => z.key === zoneSel)) zoneSel = null;
    loadTexLib();
    const chips = h("div.at-zones", zs.map((z) => {
      const tex = common(z, "texture");
      return h("button.at-zone" + (z.key === zoneSel ? ".on" : ""), {
        type: "button", title: `${z.nom ? `${z.nom} (texture du modèle)` : z.couleur} — ${z.membres.map((m) => m.key).join(", ")}`,
        onmouseenter: () => asmViewer?.highlight(z.membres.map((m) => m.key)),
        onmouseleave: () => asmViewer?.highlight(null),
        onclick: () => {
          zoneSel = z.key === zoneSel ? null : z.key;
          if (texTarget?.kind === "zone") texTarget = null;
          inspSig = "";
          renderInspector();
          if (zoneSel) { asmViewer?.highlight(z.membres.map((m) => m.key)); setTimeout(() => asmViewer?.highlight(null), 900); }
        },
      }, h("span.at-zone-sw", { style: { background: z.couleur, ...(tex || z.apercu ? { backgroundImage: `url("${tex ? fileUrl(tex) : z.apercu}")`, backgroundSize: "cover" } : {}) } }),
        z.nom ? h("span.at-zone-name", z.nom) : null,
        h("span.at-zone-n", String(z.membres.length)));
    }));
    const z = zs.find((x) => x.key === zoneSel);
    return h("section.at-insp-sec",
      h("div.at-insp-title", h("strong", "Zones de couleur"), h("span.muted.small", `${zs.length} zone${zs.length > 1 ? "s" : ""} du modèle`)),
      chips,
      z ? zoneEditor(z, edit) : h("div.muted.small", "Choisis une couleur pour texturer toute la zone, ou clique une sous-partie pour la texturer seule."));
  }

  /** Valeur commune d'un réglage à tous les membres d'une zone (undefined si absente ou différente). */
  function common(z, k) {
    const vals = z.membres.map((m) => draft.materiaux[m.key]?.[k]);
    return vals.every((v) => v === vals[0]) ? vals[0] : undefined;
  }

  /** Change des réglages sur tous les éléments d'une zone (null : retire le réglage). */
  function setZone(z, partial) {
    for (const m of z.membres) {
      const cur = { ...(draft.materiaux[m.key] ?? {}) };
      for (const [k, v] of Object.entries(partial)) { if (v === undefined || v === null || v === "") delete cur[k]; else cur[k] = v; }
      if (Object.keys(cur).length) draft.materiaux[m.key] = cur; else delete draft.materiaux[m.key];
    }
  }
  /** Pose une texture sur toute la zone (teinte gardée si la zone était teintée). */
  function applyTexture(z, path) {
    const tinted = !z.nom && common(z, "couleur") === z.couleur;
    setZone(z, { texture: path, couleur: tinted ? z.couleur : null, projection: null });
    changed();
  }
  /** Changement continu (glisser, curseur) : vue et enregistrement, sans reconstruire l'inspecteur. */
  function live() {
    dirty = true;
    draftEpoch++;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 600);
    asmViewer?.loadAssembly(parts(), draft.materiaux, fileUrl, projectionOf());
    activeUvRefresh?.();
  }
  /** Mode « glisser la texture » de la vue, branché sur la zone choisie OU sur le matériau d'une sous-partie. */
  function syncTexDrag() {
    if (view !== "assemblage" || !texTarget || !open() || shapeDraft || markerTarget || inspTab !== "textures") {
      asmViewer?.setTextureDrag(null);
      return;
    }
    if (texTarget.kind === "mat") {
      const key = texTarget.key;
      if (!draft.materiaux[key]?.texture) { texTarget = null; asmViewer?.setTextureDrag(null); return; }
      asmViewer?.setTextureDrag({
        keys: new Set([key]),
        get: () => draft.materiaux[key] ?? {},
        onEdit: (partial, done) => {
          if (Object.keys(partial).length) {
            const cur = { ...(draft.materiaux[key] ?? {}) };
            for (const [k, v] of Object.entries(partial)) { if (v === undefined || v === null || v === "") delete cur[k]; else cur[k] = v; }
            draft.materiaux[key] = cur;
            live();
          }
          if (done) changed();
        },
      });
      return;
    }
    const z = zones().find((x) => x.key === texTarget.key);
    const textured = z ? z.membres.filter((m) => draft.materiaux[m.key]?.texture) : [];
    if (!textured.length) { texTarget = null; asmViewer?.setTextureDrag(null); return; }
    const tz = { ...z, membres: textured };
    asmViewer?.setTextureDrag({
      keys: new Set(textured.map((m) => m.key)),
      get: () => draft.materiaux[textured[0].key] ?? {},
      onEdit: (partial, done) => {
        if (Object.keys(partial).length) { setZone(tz, partial); live(); }
        if (done) changed();
      },
    });
  }

  /** Zone sous un point de la vue (dépôt d'une texture). */
  function zoneAt(x, y) {
    const p = asmViewer?.pick(x, y);
    return p ? zones().find((z) => z.membres.some((m) => m.key === p.key)) ?? null : null;
  }
  async function dropTexture(e) {
    const dt = e.dataTransfer;
    const partLib = dt.getData("text/x-usine-texture-part");
    const zoneLib = dt.getData("text/x-usine-texture");
    const lib = partLib || zoneLib;
    const file = [...(dt.files ?? [])].find((f) => /^image\/(png|jpeg)$/.test(f.type));
    if (!lib && !file) return;
    e.preventDefault();
    if (!open()) return;
    const p = asmViewer?.pick(e.clientX, e.clientY);
    if (!p) { toast("Dépose la texture sur un élément du modèle.", "error"); return; }
    const singlePart = !!partLib || !!scope || e.shiftKey;
    let path = lib;
    try {
      if (!path) {
        const ext = file.type === "image/jpeg" ? "jpg" : "png";
        const base = file.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_").slice(0, 30) || "texture";
        path = (await api.upload(new File([file], `${base}-${Date.now().toString(36)}.${ext}`, { type: file.type }), "piece")).path;
        sent.add(path);
      }
      if (singlePart && p.key) {
        const cur = { ...(draft.materiaux[p.key] ?? {}) };
        cur.texture = path;
        delete cur.projection;
        draft.materiaux[p.key] = cur;
        selPls = [p.placement];
        pieceSel = p.piece;
        changed();
        asmViewer?.highlight([p.key]);
        setTimeout(() => asmViewer?.highlight(null), 700);
        toast(`Texture posée sur « ${p.key} »`, "ok");
        return;
      }
      const z = zones().find((zz) => zz.membres.some((m) => m.key === p.key));
      if (!z) return;
      zoneSel = z.key;
      applyTexture(z, path);
      asmViewer?.highlight(z.membres.map((m) => m.key));
      setTimeout(() => asmViewer?.highlight(null), 700);
      toast(`Texture posée sur la zone ${z.nom ?? z.couleur} (${z.membres.length} élément${z.membres.length > 1 ? "s" : ""})`, "ok");
    } catch (err) { toast(`Texture non envoyée : ${err.message}`, "error"); }
  }

  function zoneEditor(z, edit) {
    const setAll = (k, v) => { setZone(z, { [k]: v }); changed(); };
    const tex = common(z, "texture");
    const mixed = !tex && z.membres.some((m) => draft.materiaux[m.key]?.texture);
    const tinted = common(z, "couleur") === z.couleur;
    const proj = common(z, "projection") === true;
    const mixedProj = !proj && z.membres.some((m) => draft.materiaux[m.key]?.projection);
    const apply = (path) => applyTexture(z, path);
    const fileIn = h("input", { type: "file", accept: "image/png,image/jpeg", hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      try {
        const ext = /\.jpe?g$/i.test(f.name) || f.type === "image/jpeg" ? "jpg" : "png";
        const base = f.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_").slice(0, 30) || "texture";
        const { path } = await api.upload(new File([f], `${base}-${Date.now().toString(36)}.${ext}`, { type: f.type }), "piece");
        sent.add(path);
        apply(path);
      } catch (err) { toast(`Texture non envoyée : ${err.message}`, "error"); }
    } });
    const lib = textureLibBlock(
      tex,
      apply,
      "text/x-usine-texture",
      edit,
      "Clic : sur toute cette zone · Glisser : sur la zone (Maj+glisser : sur une sous-partie seule)",
    );
    const slider = (k, label) => {
      const v = common(z, k);
      const out = h("span.at-val", v === undefined ? "—" : v.toFixed(2));
      return h("label.at-mat-row", h("span.field-label", label),
        h("input", { type: "range", min: "0", max: "1", step: "0.01", value: String(v ?? z.membres[0][k === "metal" ? "metal" : "rugosite"]), disabled: !edit,
          oninput: (e) => { out.textContent = Number(e.target.value).toFixed(2); }, onchange: (e) => setAll(k, Number(e.target.value)) }), out);
    };
    const r0 = () => draft.materiaux[(z.membres.find((m) => draft.materiaux[m.key]?.texture) ?? z.membres[0]).key] ?? {};
    return h("div.at-zone-ed",
      h("div.at-mat-head", h("span.at-zone-sw.big", { style: { background: z.couleur, ...(z.apercu ? { backgroundImage: `url("${z.apercu}")`, backgroundSize: "cover" } : {}) } }),
        z.nom ? h("strong", z.nom) : h("strong.mono", z.couleur), h("span.muted.small", `${z.nom ? "texture du modèle · " : ""}${z.membres.length} élément${z.membres.length > 1 ? "s" : ""}`),
        h("span.spacer"),
        edit && z.membres.some((m) => draft.materiaux[m.key]) ? h("button.btn.ghost.small", { type: "button", title: "Rendre à tous les éléments de la zone leur matériau d'origine", onclick: () => { for (const m of z.membres) delete draft.materiaux[m.key]; if (texTarget?.kind === "zone" && texTarget.key === z.key) texTarget = null; changed(); } }, icon("refresh", 12), "Origine") : null),
      h("div.at-zone-members.small.muted", z.membres.map((m) => m.key).join(" · ")),
      a.projection ? h("div.at-zone-tex", h("span.field-label", "Images"),
        proj ? h("span.small", icon("image", 12), " peinte avec les images de référence") : h("span.muted.small", mixedProj ? "en partie peinte avec les images" : "les vues de référence projetées"),
        h("span.spacer"),
        edit ? (proj
          ? h("button.btn.ghost.small", { type: "button", onclick: () => setAll("projection", null) }, "Retirer")
          : h("button.btn.small", { type: "button", title: "Chaque face prend la couleur de la vue de référence vers laquelle elle est tournée (face, côté, dessus)", onclick: () => { setZone(z, { projection: true, texture: null, couleur: null }); changed(); } }, icon("image", 13), "Peindre avec les images")) : null) : null,
      h("div.at-zone-tex", h("span.field-label", "Texture"),
        tex ? h("img.at-tex", { src: fileUrl(tex), alt: "texture", title: tex, onclick: () => lightbox(fileUrl(tex)) }) : h("span.muted.small", mixed ? "différentes selon l'élément" : z.nom ? "celle du modèle" : "aucune"),
        h("span.spacer"),
        edit ? [fileIn, h("button.btn.small", { type: "button", onclick: () => fileIn.click() }, icon("image", 13), "Envoyer un PNG")] : null,
        edit && (tex || mixed) ? h("button.btn.ghost.small", { type: "button", onclick: () => { if (texTarget?.kind === "zone" && texTarget.key === z.key) texTarget = null; setAll("texture", null); } }, "Retirer") : null),
      lib,
      tex || mixed ? [
        uvPlacementControls(r0, (partial) => setZone(z, partial), { kind: "zone", key: z.key }, edit),
        z.nom ? null : h("label.at-mat-row", h("span.field-label", "Teinte"),
          h("span.small", h("input", { type: "checkbox", checked: tinted, disabled: !edit, onchange: (e) => setAll("couleur", e.target.checked ? z.couleur : null) }), " teinter la texture avec la couleur de la zone")),
      ] : null,
      slider("metal", "Métal"),
      slider("rugosite", "Rugosité"));
  }

  /* ---------- Composeur : texte, images (référence ou capture), capture annotée de la visionneuse ---------- */

  function updateChatScopeBar() {
    if (!chatScopeBar || !a) return;
    const ps = pieces();
    if (!ps.length) { chatScope = { cible: "assemblage", piece: null }; clear(chatScopeBar); chatScopeBar.hidden = true; return; }
    chatScopeBar.hidden = false;
    if (chatScope.cible === "piece" && (!chatScope.piece || !ps.includes(chatScope.piece))) {
      chatScope.piece = pieceSel && ps.includes(pieceSel) ? pieceSel : ps[0];
    }
    const curPiece = chatScope.piece && ps.includes(chatScope.piece) ? chatScope.piece : ps[0];
    const selEl = h("select", {
      disabled: !open(),
      value: curPiece,
      onchange: (e) => { chatScope = { cible: "piece", piece: e.target.value }; updateChatScopeBar(); },
    }, ps.map((p) => h("option", { value: p }, p)));
    fill(chatScopeBar,
      h("span.muted.small", "Parler de :"),
      h("button.btn.small" + (chatScope.cible === "assemblage" ? ".on" : ".ghost"), {
        type: "button",
        onclick: () => { chatScope = { cible: "assemblage", piece: curPiece }; updateChatScopeBar(); chatTextarea?.focus(); },
      }, icon("layers", 12), "Assemblage"),
      h("button.btn.small" + (chatScope.cible === "piece" ? ".on" : ".ghost"), {
        type: "button",
        onclick: () => { chatScope = { cible: "piece", piece: curPiece }; updateChatScopeBar(); chatTextarea?.focus(); },
      }, icon("box", 12), "Pièce"),
      chatScope.cible === "piece" ? selEl : null);
    if (chatTextarea) {
      chatTextarea.placeholder = chatScope.cible === "piece"
        ? `Retouche sur « ${curPiece} » seule… (Colle une image avec Ctrl+V ou joins une capture)`
        : "Demande sur l'assemblage complet (placements, textures, animations, nouvelle pièce)…";
    }
  }

  function renderComposer() {
    if (!open()) {
      chatScopeBar = null; chatTextarea = null;
      fill(composerBox, h("div.note.small", a.statut === "preparation"
        ? "L'agent démarre : tu pourras lui écrire dans un instant."
        : a.statut === "valide" ? "Atelier validé : la discussion est close." : "Atelier abandonné : la discussion est close."));
      return;
    }
    const att = imageAttacher("atelier");
    chatScopeBar = h("div.at-chat-scope");
    const ta = h("textarea", { rows: "3", placeholder: "Ce qui va, ce qui ne va pas, ce que tu veux à la place… Colle une image (Ctrl+V) ou joins une capture de la vue." });
    chatTextarea = ta;
    const send = h("button.btn.primary", { type: "button", onclick: () => submit() }, icon("send", 14), "Envoyer");
    const cap = h("button.btn.ghost.small", {
      type: "button", title: "Capturer la vue 3D, l'annoter au feutre et la joindre",
      onclick: async () => {
        const vw = view === "assemblage" ? asmViewer : viewer;
        if (!vw?.capture || cmp) { toast(cmp ? "Quitte la comparaison pour capturer une version." : "Capture possible sur un modèle 3D seulement.", "error"); return; }
        try {
          const file = await annotateCapture(await vw.capture(), { title: view === "assemblage" ? "Capture de l'assemblage" : `Capture de la version ${selV}` });
          if (file) { await att.add([file]); ta.focus(); }
        } catch (e) { toast(e.message, "error"); }
      },
    }, icon("camera", 13), "Capture de la vue");
    const box = h("div.composer.at-compose", att.button, ta, send);
    att.bind(box);
    async function submit() {
      const text = ta.value.trim();
      if (!text && !att.paths().length) { ta.focus(); return; }
      send.disabled = true;
      try {
        const hasMultiple = pieces().length > 1 || !!a.assemblage;
        const sendScope = hasMultiple ? chatScope : null;
        a = await api.atelierMessage(id, text, att.paths(), sendScope);
        ta.value = "";
        att.clear();
        followLast = true;
        toast("Message envoyé à l'agent", "ok");
        soon();
      } catch (e) {
        toast(isMissingRoute(e) ? `L'atelier sera ${RESTART_HINT}.` : e.message, "error");
      } finally {
        send.disabled = false;
      }
    }
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit(); });
    const newPiece = h("button.btn.ghost.small", { type: "button", title: "Demander à l'agent une pièce de plus à placer dans l'assemblage", onclick: askPiece }, icon("plus", 13), "Nouvelle pièce");
    fill(composerBox, chatScopeBar, att.thumbs, box,
      h("div.composer-foot", cap, newPiece, h("span.spacer"), h("span", "Ctrl+Entrée : envoyer")));
    updateChatScopeBar();
  }

  function askPiece() {
    const nom = h("input", { type: "text", placeholder: "ex. train_avant, propulseur, canon" });
    const desc = h("textarea", { rows: "4", placeholder: "Ce que doit être la pièce et où elle va : « propulseur cylindrique au milieu de chaque aile, tuyère bleue vers l'arrière »…" });
    modal({
      title: "Nouvelle pièce",
      body: h("div.ticket-form",
        h("p.muted.small", "L'agent modèle la pièce à part (ses propres versions), puis la place dans l'assemblage. Tu pourras la déplacer et changer ses matières ici."),
        h("label.field", h("span.field-label", "Nom de la pièce"), nom),
        h("label.field", h("span.field-label", "Description et emplacement"), desc)),
      actions: [
        { label: "Annuler", onClick: (c) => c() },
        { label: "Demander à l'agent", kind: "primary", onClick: async (c) => {
          const n = nom.value.trim(), d = desc.value.trim();
          if (!n || !d) { (n ? desc : nom).focus(); return; }
          try {
            a = await api.atelierMessage(id, `Nouvelle pièce « ${n} » : ${d}\nModèle-la à part (proposer_version avec piece="${n}"), puis place-la dans l'assemblage avec assembler et regarde le rendu.`);
            c();
            toast(`Pièce « ${n} » demandée à l'agent`, "ok");
            soon();
          } catch (e) { toast(e.message, "error"); }
        } },
      ],
    });
  }

  /* ---------- Valider, abandonner ---------- */

  function validate() {
    const asm = a.assemblage?.placements.length;
    const animN = (draft?.animations ?? a.assemblage?.animations ?? []).length;
    const ptN = (draft?.points ?? a.assemblage?.points ?? []).length;
    const sel = h("select", { value: asm && view === "assemblage" ? "asm" : String(selV) },
      asm ? h("option", { value: "asm" }, `Assemblage complet — ${a.assemblage.placements.length} placements, ${new Set(a.assemblage.placements.map((p) => p.piece)).size} pièces${animN ? `, ${animN} anim.` : ""}${ptN ? `, ${ptN} pts` : ""}`) : null,
      [...a.versions].reverse().map((v) => h("option", { value: String(v.n) }, `${hasPieces() ? `${pieceOfV(v)} · ` : ""}Version ${v.n} — ${v.note.slice(0, 70)}${v.note.length > 70 ? "…" : ""}`)));
    const note = h("textarea", { rows: "3", placeholder: "Note pour le ticket d'intégration (facultative) : échelle, placement, ce qu'il reste à ajuster…" });
    const simpWidget = a.versions.some((v) => extOf(v.fichier) === ".glb")
      ? createSimplifyWidget({
          optional: true,
          defaultEnabled: false,
          initialRatio: 0.5,
          info: asm ? asmViewer?.info : viewer?.info,
          previewFn: async (ratio, agressif) => {
            if (dirty || saving) { clearTimeout(saveTimer); await save(); }
            const isAsm = sel.value === "asm";
            return api.atelierSimplifier(id, { version: isAsm ? null : Number(sel.value), ratio, agressif });
          },
          sourceUrlFn: (res) => fileUrl(res.source),
        })
      : null;
    modal({
      title: `Valider · ${a.id} ${a.titre}`,
      wide: !!simpWidget,
      onClose: () => simpWidget?.destroy(),
      body: h("div.ticket-form",
        h("p.muted.small", "La version choisie est commitée dans assets_utilisateur/atelier/, puis un ticket « asset » part au pilote pour l'intégrer au jeu. L'atelier se ferme."),
        asm ? h("p.muted.small", `Assemblage : un seul .glb avec toutes les pièces placées, leurs matières et textures${animN || ptN ? `, ${animN} animation(s) glTF et ${ptN} point(s) d'attache` : ""}, plus les pièces séparées et assemblage.json.`) : null,
        h("label.field", h("span.field-label", "Version"), sel),
        simpWidget?.el || null,
        h("label.field", h("span.field-label", "Note"), note)),
      actions: [
        { label: "Annuler", onClick: (c) => c() },
        { label: "Valider et créer le ticket", kind: "primary", onClick: async (c) => {
          try {
            if (dirty || saving) { clearTimeout(saveTimer); await save(); }
            const isAsm = sel.value === "asm";
            const simplifier = simpWidget?.value() || null;
            a = await api.validerAtelier(id, isAsm ? null : Number(sel.value), note.value.trim(), simplifier);
            c();
            toast(`${isAsm ? "Assemblage" : `Version ${sel.value}`} validé${a.ticketId ? ` : ticket ${a.ticketId} créé` : ""}`, "ok");
            sig = "";
            render();
          } catch (e) {
            toast(isMissingRoute(e) ? `L'atelier sera ${RESTART_HINT}.` : e.message, "error");
          }
        } },
      ],
    });
  }

  async function abandon() {
    if (!(await confirmBox(`Abandonner ${a.id}`, "L'agent s'arrête et aucune version n'est gardée dans le jeu. Les versions restent consultables ici.", "Abandonner"))) return;
    try {
      a = await api.abandonnerAtelier(id);
      toast(`Atelier ${id} abandonné`, "ok");
      sig = "";
      render();
    } catch (e) {
      toast(e.message, "error");
    }
  }

  function onKey(e) {
    if (dead || !open() || view !== "assemblage" || !draft || document.querySelector(".overlay")) return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const el = document.activeElement;
    if (el) {
      const tag = el.tagName;
      if (tag === "TEXTAREA" || el.isContentEditable) return;
      if (tag === "INPUT" && ["text", "number", "search", "email", "url", "password", ""].includes((el.type || "").toLowerCase())) return;
    }
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
  }
  document.addEventListener("keydown", onKey);

  fill(stage, h("div.at-wait", h("div.spinner"), h("span.muted", "Chargement de l'atelier…")));
  load();
  return {
    update() {},
    unmount() {
      document.removeEventListener("keydown", onKey);
      stopAnim(false);
      if (dirty && draft && !saving) api.atelierAssemblage(id, draft).catch(() => {});
      dead = true; clearTimeout(timer); clearTimeout(refetch); clearTimeout(saveTimer);
      clearShape(); clearMarker();
      conv?.destroy(); viewer?.destroy(); asmViewer?.destroy(); cmpView?.destroy(); clear(stage);
    },
  };
}
