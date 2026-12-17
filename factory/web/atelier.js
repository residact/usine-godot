// Vue Atelier (#/atelier/A-n) : un agent « asset » propose des versions, l'humain les regarde en 3D, commente
// (texte, images, capture annotée de la visionneuse) et valide celle qui lui plaît : elle est commitée et un ticket
// l'intègre au jeu. Statut validé ou abandonné : lecture seule.
import { api, fileUrl, isMissingRoute, RESTART_HINT } from "./api.js";
import { h, fill, clear, toast, modal, confirmBox, fmtDateTime, fmtAgo } from "./ui.js";
import { icon } from "./icons.js";
import { imageAttacher } from "./images.js";
import { conversationComponent } from "./conversation.js";
import { assetViewer, annotateCapture, extOf } from "./viewer3d.js";
import { atelierPill, compareView, sliderCompare, assetThumb, KIND_LABEL, KIND_ICON, baseName } from "./assets.js";

export function mountAtelier(root, id) {
  let a = null, dead = false, timer = 0, selV = null, followLast = true;
  let cmp = null;            // { a, b } numéros de versions comparées (0 = l'asset d'origine), ou null
  let cmpStyle = "curseur";  // « curseur » (superposées) ou « cote » (côte à côte)
  let viewer = null, viewerExt = null, cmpView = null;
  let conv = null, convId = null, sig = "", headSig = "", stageSig = "", versSig = "";

  const head = h("div.view-head.at-head");
  const stage = h("div.at-stage");
  const versions = h("div.at-versions");
  const about = h("div.at-about");
  const chatBox = h("div.at-chat-conv");
  const composerBox = h("div.at-composer");
  const body = h("div.at-body",
    h("div.at-left", stage, versions),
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
    const last = a.versions.at(-1);
    if (followLast || !a.versions.some((v) => v.n === selV)) selV = last?.n ?? null;
    const s = JSON.stringify([a.statut, a.titre, a.ticketId, a.versions.length, a.cible]);
    if (s !== sig) { sig = s; renderAbout(); renderComposer(); }
    const hs = s + selV;
    if (hs !== headSig) { headSig = hs; renderHead(); }
    renderStage();
    renderVersions();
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
          icon("check", 14), cur ? `Valider la version ${cur.n}` : "Valider cette version"),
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
    const s = JSON.stringify([a.statut, selV, cmp, a.versions.map((v) => v.fichier)]);
    if (s === stageSig) return;
    stageSig = s;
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
    vw.setLabel?.(`version ${v.n}${v.n === a.versions.at(-1).n ? " · la plus récente" : ""}`);
    vw.load(fileUrl(v.fichier));
  }

  function renderVersions() {
    const s = JSON.stringify([selV, cmp, cmpStyle, a.statut, a.versions, a.cible]);
    if (s === versSig) return;
    versSig = s;
    const n = a.versions.length;
    // Avec un asset d'origine, on peut comparer n'importe quelle version à lui (« original », n = 0).
    const canCmp = n >= 2 || (n >= 1 && a.cible);
    const cmpToggle = canCmp ? h("button.btn.small" + (cmp ? ".on" : ".ghost"), {
      type: "button", title: a.cible ? "Comparer une version à l'original ou à une autre version" : "Comparer deux versions",
      onclick: () => { cmp = cmp ? null : { a: a.cible ? 0 : a.versions.at(-2).n, b: a.versions.at(-1).n }; render(); },
    }, icon("compare", 13), cmp ? "Fin de la comparaison" : a.cible ? "Comparer à l'original" : "Comparer A/B") : null;
    const styleSeg = cmp ? h("div.seg", [["curseur", "Curseur"], ["cote", "Côte à côte"]].map(([k, l]) =>
      h("button" + (cmpStyle === k ? ".on" : ""), { type: "button", onclick: () => { cmpStyle = k; stageSig = ""; render(); } }, l))) : null;
    const ab = (k) => cmp ? h("span.ab",
      h("button" + (cmp.a === k ? ".on" : ""), { type: "button", title: "Mettre en A", onclick: (e) => { e.stopPropagation(); if (k !== cmp.b) { cmp.a = k; render(); } } }, "A"),
      h("button" + (cmp.b === k ? ".on" : ""), { type: "button", title: "Mettre en B", onclick: (e) => { e.stopPropagation(); if (k !== cmp.a) { cmp.b = k; render(); } } }, "B")) : null;
    const original = a.cible ? h("div.at-ver.orig" + (cmp && (cmp.a === 0 || cmp.b === 0) ? ".picked" : ""), {
      title: `Asset d'origine : ${a.cible}`,
      onclick: () => { if (!cmp) { cmp = { a: 0, b: selV ?? a.versions.at(-1)?.n }; if (cmp.b == null) cmp = null; render(); } },
    },
      assetThumb(fileUrl(a.cible), extOf(a.cible), a.kind),
      h("div.at-ver-head", h("span.at-ver-n", "Original"), ab(0))) : null;
    fill(versions,
      h("div.section-head", h("h3", "Versions ", h("span.muted", String(n))), h("span.spacer"),
        cmp ? h("span.muted.small", "Choisis A et B") : n ? h("span.muted.small", "Clique une version pour l'afficher") : null, styleSeg, cmpToggle),
      h("div.at-frise", original, a.cible ? h("span.at-arrow", icon("chevron", 16)) : null,
        n ? a.versions.map((v) => {
          const on = !cmp && v.n === selV;
          return h("div.at-ver" + (on ? ".on" : "") + (cmp && (cmp.a === v.n || cmp.b === v.n) ? ".picked" : ""), {
            role: "button", tabindex: "0", title: v.note,
            onclick: () => { if (cmp) return; selV = v.n; followLast = v.n === a.versions.at(-1).n; render(); },
            onkeydown: (e) => { if (e.key === "Enter" && !cmp) { selV = v.n; followLast = v.n === a.versions.at(-1).n; render(); } },
          },
            assetThumb(fileUrl(v.fichier), extOf(v.fichier), a.kind, `${a.id}:${v.fichier}`),
            h("div.at-ver-head", h("span.at-ver-n", `v${v.n}`), v.n === a.versions.at(-1).n ? h("span.badge.accent", "dernière") : null,
              h("span.spacer"), ab(v.n) || h("span.muted.small", fmtAgo(v.at))),
            h("div.at-ver-note", v.note));
        }) : h("div.at-ver.pending", h("div.athumb", h("span.spinner")), h("div.at-ver-note.muted", a.statut === "preparation" || a.statut === "en_cours" ? "Première version en préparation…" : "Aucune version."))));
  }

  /* ---------- Composeur : texte, images (référence ou capture), capture annotée de la visionneuse ---------- */

  function renderComposer() {
    if (!open()) {
      fill(composerBox, h("div.note.small", a.statut === "preparation"
        ? "L'agent démarre : tu pourras lui écrire dans un instant."
        : a.statut === "valide" ? "Atelier validé : la discussion est close." : "Atelier abandonné : la discussion est close."));
      return;
    }
    const att = imageAttacher("atelier");
    const ta = h("textarea", { rows: "3", placeholder: "Ce qui va, ce qui ne va pas, ce que tu veux à la place… Colle une image (Ctrl+V) ou joins une capture de la vue." });
    const send = h("button.btn.primary", { type: "button", onclick: () => submit() }, icon("send", 14), "Envoyer");
    const cap = h("button.btn.ghost.small", {
      type: "button", title: "Capturer la vue 3D, l'annoter au feutre et la joindre",
      onclick: async () => {
        const vw = viewer;
        if (!vw?.capture || cmp) { toast(cmp ? "Quitte la comparaison pour capturer une version." : "Capture possible sur un modèle 3D seulement.", "error"); return; }
        try {
          const file = await annotateCapture(await vw.capture(), { title: `Capture de la version ${selV}` });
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
        a = await api.atelierMessage(id, text, att.paths());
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
    fill(composerBox, att.thumbs, box,
      h("div.composer-foot", cap, h("span.spacer"), h("span", "Ctrl+Entrée : envoyer")));
  }

  /* ---------- Valider, abandonner ---------- */

  function validate() {
    const sel = h("select", { value: String(selV) }, [...a.versions].reverse().map((v) => h("option", { value: String(v.n) }, `Version ${v.n} — ${v.note.slice(0, 70)}${v.note.length > 70 ? "…" : ""}`)));
    const note = h("textarea", { rows: "3", placeholder: "Note pour le ticket d'intégration (facultative) : échelle, placement, ce qu'il reste à ajuster…" });
    modal({
      title: `Valider · ${a.id} ${a.titre}`,
      body: h("div.ticket-form",
        h("p.muted.small", "La version choisie est commitée dans assets_utilisateur/atelier/, puis un ticket « asset » part au pilote pour l'intégrer au jeu. L'atelier se ferme."),
        h("label.field", h("span.field-label", "Version"), sel),
        h("label.field", h("span.field-label", "Note"), note)),
      actions: [
        { label: "Annuler", onClick: (c) => c() },
        { label: "Valider et créer le ticket", kind: "primary", onClick: async (c) => {
          try {
            a = await api.validerAtelier(id, Number(sel.value), note.value.trim());
            c();
            toast(`Version ${sel.value} validée${a.ticketId ? ` : ticket ${a.ticketId} créé` : ""}`, "ok");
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

  fill(stage, h("div.at-wait", h("div.spinner"), h("span.muted", "Chargement de l'atelier…")));
  load();
  return {
    update() {},
    unmount() { dead = true; clearTimeout(timer); clearTimeout(refetch); conv?.destroy(); viewer?.destroy(); cmpView?.destroy(); clear(stage); },
  };
}
