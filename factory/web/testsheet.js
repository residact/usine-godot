// Feuille de test humain : chaque point à essayer reçoit un verdict (OK / défaut / pas testé), on peut ajouter
// des défauts ou des demandes, puis valider ou refuser. Le brouillon survit au rechargement (localStorage), pour
// pouvoir la remplir en jouant.
import { api, store, fileUrl } from "./api.js";
import { sheetState } from "./jalon.js";
import { h, fill, toast, confirmBox, lightbox } from "./ui.js";

const SECTIONS = /tester|essayer|comportement|crit[eè]res|sortie|v[ée]rifi|sc[ée]nario/i;
const ITEM = /^\s*(?:\d+[.)]|[-*+])\s+(?:\[[ xX]\]\s+)?(.+?)\s*$/;
const VERDICTS = [["ok", "✓ OK"], ["ko", "✗ Défaut"], ["nt", "Pas testé"]];
const KINDS = [["defaut", "Défaut"], ["ajout", "Demande d'ajout"], ["idee", "Idée (pour plus tard)"]];

/** Points à tester, lus dans le corps du ticket. Une ligne finissant par « : » est une consigne, pas un point. */
export function extractPoints(body) {
  const points = [], hints = [];
  let section = null;
  for (const line of body.split("\n")) {
    const head = /^#{2,3}\s+(.+)/.exec(line);
    if (head) { section = SECTIONS.test(head[1]) && !/journal/i.test(head[1]) ? head[1].trim() : null; continue; }
    if (!section) continue;
    const m = ITEM.exec(line);
    if (!m) continue;
    const text = m[1].replace(/\*\*/g, "");
    if (/journal/i.test(text)) continue; // consigne au pilote, pas un point à essayer
    if (text.endsWith(":") || text.endsWith(" :")) hints.push(text);
    else points.push({ key: `${section}|${text.slice(0, 80)}`, section, text });
  }
  return { points, hints };
}

const short = (s, n = 160) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Le jalon dont ce ticket est le test (sa validation passe par la fiche complète et le bouton du jalon). */
function gateOf(t) {
  return (store.state?.milestones || []).find((m) => m.validation?.ticketId === t.id) || null;
}

/** Points groupés par section, dans l'ordre du ticket. */
function groups(points) {
  const out = [];
  for (const [i, p] of points.entries()) {
    if (!out.length || out[out.length - 1].section !== p.section) out.push({ section: p.section, items: [] });
    out[out.length - 1].items.push([p, i]);
  }
  return out;
}

export function mountTestSheet(root, getTicket, onDone) {
  const t0 = getTicket();
  const key = `usine-test:${store.state?.project?.slug ?? "?"}:${t0.id}`;
  let draft = load();
  let sig = "";
  let current = [];
  const foot = h("div.ts-foot");
  const progress = h("div.ts-progress");
  let gate = null;

  function load() {
    try { return JSON.parse(localStorage.getItem(key)) ?? null; } catch { return null; }
  }
  function save() { localStorage.setItem(key, JSON.stringify(draft)); }
  function blank() { return { verdicts: {}, notes: {}, shots: {}, extras: [], general: "" }; }
  if (!draft) draft = blank();

  function render() {
    const t = getTicket();
    const { points, hints } = extractPoints(t.body);
    sig = t.body + JSON.stringify(gateOf(t)?.validation ?? null);
    current = points;
    gate = gateOf(t);

    const pointRow = (p, i) => {
      const v = draft.verdicts[p.key] ?? null;
      return h("div.ts-point" + (v ? "." + v : ""),
        h("div.ts-point-head",
          h("span.ts-num", String(i + 1)),
          h("div.ts-text", h("div", p.text)),
          h("div.seg-group", VERDICTS.map(([id, label]) => h("button.seg-btn" + (v === id ? ".active." + id : ""), {
            type: "button", onclick: () => { draft.verdicts[p.key] = v === id ? undefined : id; save(); render(); focusNote(p.key, id); },
          }, label)))),
        v === "ko" || v === "nt" || draft.notes[p.key] || draft.shots[p.key]?.length ? h("div.ts-detail",
          h("textarea", {
            rows: "2", "data-note": p.key, value: draft.notes[p.key] ?? "",
            placeholder: v === "ko" ? "Ce que tu as vu, et ce que tu attendais (images : bouton 📎, glisser-déposer ou Ctrl+V)" : "Pourquoi (facultatif)",
            oninput: (e) => { draft.notes[p.key] = e.target.value; save(); updateFoot(); },
            onpaste: (e) => pasteShot(e, p.key),
          }),
          shotList(p.key)) : null);
    };

    const extraRow = (e, i) => h("div.ts-extra",
      h("select", { value: e.kind, onchange: (ev) => { e.kind = ev.target.value; save(); render(); } }, KINDS.map(([id, l]) => h("option", { value: id }, l))),
      h("textarea", {
        rows: "2", value: e.text, "data-extra": String(i),
        placeholder: e.kind === "defaut" ? "Défaut hors liste : ce qui se passe, où, comment le reproduire" : "Ce que tu veux en plus, le plus précisément possible",
        oninput: (ev) => { e.text = ev.target.value; save(); updateFoot(); },
        onpaste: (ev) => pasteShot(ev, `extra:${e.id}`),
      }),
      shotList(`extra:${e.id}`),
      h("button.btn.ghost.small", { type: "button", title: "Retirer", onclick: () => { draft.extras.splice(i, 1); save(); render(); } }, "×"));

    fill(root,
      h("div.section-head", h("h3", "Feuille de test"), h("span.spacer"),
        h("button.btn.small", { type: "button", onclick: play }, "▶ Jouer"),
        h("button.btn.small.ghost", { type: "button", title: "Effacer le brouillon", onclick: reset }, "Effacer")),
      gate ? sheetState(gate.validation) : null,
      hints.length ? h("div.ts-hints", hints.map((x) => h("div", x))) : null,
      progress,
      points.length
        ? h("div.ts-points", groups(points).map((g) => [
          h("div.ts-group", g.section.replace(/\s*\(.*\)\s*$/, ""), h("span.muted", `${g.items.filter(([p]) => draft.verdicts[p.key]).length}/${g.items.length}`)),
          g.items.map(([p, i]) => pointRow(p, i))]))
        : h("div.empty", "Aucun point à cocher trouvé dans la description : décris tes retours ci-dessous."),
      h("div.ts-extras",
        h("div.field-label", "Ajouts : défauts hors liste, demandes, idées"),
        draft.extras.map(extraRow),
        h("div.ts-add",
          h("button.btn.small", { type: "button", onclick: () => addExtra("defaut") }, "+ Défaut"),
          h("button.btn.small", { type: "button", onclick: () => addExtra("ajout") }, "+ Demande d'ajout"),
          h("button.btn.small", { type: "button", onclick: () => addExtra("idee") }, "+ Idée"))),
      h("label.field", h("span.field-label", "Remarque générale (facultatif)"),
        h("textarea", { rows: "2", value: draft.general, oninput: (e) => { draft.general = e.target.value; save(); }, onpaste: (e) => pasteShot(e, "general") }),
        shotList("general")),
      foot);
    updateFoot();
  }

  /** Compteurs et boutons, recalculés à chaque frappe (sans toucher aux champs en cours d'écriture). */
  function updateFoot() {
    const points = current;
    const count = { ok: 0, ko: 0, nt: 0, none: 0 };
    for (const p of points) count[draft.verdicts[p.key] ?? "none"]++;
    const extraKo = draft.extras.filter((e) => e.kind === "defaut" && e.text.trim()).length;
    const extraAdd = draft.extras.filter((e) => e.kind !== "defaut" && e.text.trim()).length;
    const defects = count.ko + extraKo;
    const untested = count.nt + count.none;
    const missing = points.filter((p) => draft.verdicts[p.key] === "ko" && !(draft.notes[p.key] ?? "").trim() && !draft.shots[p.key]?.length).length;
    const pl = (n, w) => `${n} ${w}${n > 1 ? "s" : ""}`;
    const done = points.length - count.none;
    fill(progress, h("span", `${done}/${points.length} points jugés`),
      h("span.bar", ["ok", "ko", "nt"].map((k) => h("i", { style: { width: `${points.length ? (100 * count[k]) / points.length : 0}%`, background: { ok: "var(--ok)", ko: "var(--err)", nt: "var(--muted)" }[k] } }))));
    // Jalon : on ne valide qu'avec chaque point jugé OK, et une fiche que l'usine accepte.
    const v = gate?.validation;
    const gateBlock = v && (!v.canValidate ? v.blocker : count.ok < points.length ? `${pl(points.length - count.ok, "point")} pas encore jugé${points.length - count.ok > 1 ? "s" : ""} OK` : null);
    fill(foot,
      h("div.ts-count",
        h("span.ok", `${count.ok} OK`), h("span.ko", pl(defects, "défaut")), h("span", pl(extraAdd, "demande")),
        untested ? h("span.muted", pl(untested, "non testé")) : null),
      h("span.spacer"),
      missing ? h("span.ts-warn.small", `${pl(missing, "défaut")} sans description`) : null,
      h("button.btn.danger", { type: "button", disabled: !defects, onclick: () => send("refuser", points) },
        defects ? `Refuser : ${pl(defects, "défaut")}${extraAdd ? ` + ${pl(extraAdd, "demande")}` : ""}` : "Refuser"),
      gateBlock && !defects ? h("span.ts-warn.small", gateBlock) : null,
      h("button.btn.primary", { type: "button", disabled: !!defects || !!gateBlock, title: gateBlock || "", onclick: () => send("valider", points) },
        gate ? `Valider le jalon ${gate.id}` : extraAdd ? `Valider + envoyer ${pl(extraAdd, "demande")}` : "Valider"));
  }

  function focusNote(k, v) {
    if (v !== "ko") return;
    root.querySelector(`textarea[data-note="${CSS.escape(k)}"]`)?.focus();
  }

  function addExtra(kind) {
    draft.extras.push({ id: Date.now().toString(36), kind, text: "" });
    save(); render();
    root.querySelector(`textarea[data-extra="${draft.extras.length - 1}"]`)?.focus();
  }

  /** Images jointes à une entrée : bouton, glisser-déposer, Ctrl+V dans le texte ; vignettes cliquables. */
  function shotList(k) {
    const list = draft.shots[k] ?? [];
    const input = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true,
      onchange: (e) => { uploadFiles([...e.target.files], k); e.target.value = ""; } });
    return h("div.ts-shots", {
      ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add("over"); },
      ondragleave: (e) => e.currentTarget.classList.remove("over"),
      ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove("over"); uploadFiles([...e.dataTransfer.files], k); },
    },
      list.map((p, i) => h("span.ts-shot",
        h("img", { src: fileUrl(p), alt: p.split("/").pop(), title: p, loading: "lazy", onclick: () => lightbox(fileUrl(p)) }),
        h("button.chip-x", { type: "button", title: "Retirer", onclick: () => { list.splice(i, 1); save(); render(); } }, "×"))),
      input,
      h("button.btn.small.ghost.ts-attach", { type: "button", onclick: () => input.click() }, "📎 Joindre une image"),
      h("span.muted.small", list.length ? "" : "ou glisse-la ici, ou Ctrl+V dans le texte"));
  }

  function pasteShot(e, k) {
    const files = [...(e.clipboardData?.files ?? [])];
    if (!files.some((f) => f.type.startsWith("image/"))) return;
    e.preventDefault();
    uploadFiles(files, k);
  }

  async function uploadFiles(files, k) {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) { if (files.length) toast("Seules les images sont acceptées ici", "error"); return; }
    for (const f of imgs) {
      try {
        const ext = (f.name.match(/\.(\w+)$/)?.[1] || f.type.split("/")[1] || "png").toLowerCase().replace("jpeg", "jpg");
        const named = new File([f], `test-${getTicket().id}-${Date.now().toString(36)}.${ext}`, { type: f.type });
        const { path } = await api.upload(named, "piece");
        (draft.shots[k] ??= []).push(path);
        save();
      } catch (err) {
        toast(`Image non envoyée : ${err.message}`, "error");
      }
    }
    toast(`${imgs.length} image${imgs.length > 1 ? "s" : ""} jointe${imgs.length > 1 ? "s" : ""}`, "ok");
    render();
  }

  async function play() {
    try {
      const r = await api.playGame();
      toast(`Jeu lancé (pid ${r.pid})`, "ok");
    } catch (e) {
      toast(`Lancement impossible : ${e.message}`, "error");
    }
  }

  async function reset() {
    if (!(await confirmBox("Effacer la feuille de test ?", "Les verdicts et notes de ce brouillon seront perdus.", "Effacer"))) return;
    draft = blank(); save(); render();
  }

  /** Message structuré pour le pilote : un défaut = un correctif, les points OK à ne pas toucher. */
  function compose(points) {
    const shots = (k) => (draft.shots[k]?.length ? ` [captures : ${draft.shots[k].join(", ")}]` : "");
    const out = [];
    const ko = [], ok = [], nt = [];
    points.forEach((p, i) => {
      const v = draft.verdicts[p.key];
      const n = (draft.notes[p.key] ?? "").trim();
      if (v === "ko") ko.push(`D${ko.length + 1}. (point ${i + 1}) ${short(p.text)}\n    Constaté : ${n || (draft.shots[p.key]?.length ? "(voir images)" : "(pas de description)")}${shots(p.key)}`);
      else if (v === "ok") ok.push(String(i + 1));
      else nt.push(`${i + 1}${n ? ` (${short(n, 80)})` : ""}`);
    });
    for (const e of draft.extras.filter((x) => x.kind === "defaut" && x.text.trim()))
      ko.push(`D${ko.length + 1}. (hors liste) ${e.text.trim()}${shots(`extra:${e.id}`)}`);
    const adds = draft.extras.filter((x) => x.kind === "ajout" && x.text.trim()).map((e, i) => `A${i + 1}. ${e.text.trim()}${shots(`extra:${e.id}`)}`);
    const ideas = draft.extras.filter((x) => x.kind === "idee" && x.text.trim()).map((e, i) => `I${i + 1}. ${e.text.trim()}${shots(`extra:${e.id}`)}`);
    if (ko.length) out.push(`DÉFAUTS (un ticket correctif par défaut, avec un test de régression) :\n${ko.join("\n")}`);
    if (adds.length) out.push(`DEMANDES D'AJOUT (à transformer en tickets, jalon courant) :\n${adds.join("\n")}`);
    if (ideas.length) out.push(`IDÉES (pour plus tard : ticket brouillon, pas de travail tout de suite) :\n${ideas.join("\n")}`);
    if (ok.length) out.push(`OK, ne pas toucher : points ${ok.join(", ")}`);
    if (nt.length) out.push(`Non testés : points ${nt.join(", ")}`);
    if (draft.general.trim() || draft.shots.general?.length) out.push(`Remarque générale : ${draft.general.trim() || "(voir images)"}${shots("general")}`);
    return { text: `Retour de la feuille de test (point par point) :\n\n${out.join("\n\n")}`, adds: adds.length + ideas.length };
  }

  async function send(action, points) {
    const untested = points.filter((p) => !["ok", "ko"].includes(draft.verdicts[p.key])).length;
    const missing = Object.entries(draft.verdicts).filter(([k, v]) => v === "ko" && !(draft.notes[k] ?? "").trim() && !draft.shots[k]?.length).length;
    if (action === "refuser" && missing && !(await confirmBox("Défauts sans description", `${missing} défaut(s) n'ont pas de description : le pilote devra deviner. Envoyer quand même ?`, "Envoyer", "warn"))) return;
    if (action === "valider" && untested && !gate && !(await confirmBox("Points non testés", `${untested} point(s) ne sont pas marqués OK. Valider le jalon quand même ?`, "Valider", "primary"))) return;
    const { text, adds } = compose(points);
    const t = getTicket();
    try {
      if (action === "refuser") {
        await api.action(t.id, "refuser", text);
      } else {
        if (gate) await api.validerJalon(gate.id, `validé (feuille de test : ${points.length} points OK)`);
        else await api.action(t.id, "valider", "validé (feuille de test)");
        if (adds) await api.comment(t.id, text);
      }
      toast(action === "refuser" ? "Retours envoyés au pilote" : "Validé", "ok");
      // Après un refus on garde les verdicts (le prochain test repartira de là), sans les défauts déjà envoyés.
      if (action === "refuser") {
        for (const [k, v] of Object.entries(draft.verdicts)) if (v === "ko") { delete draft.verdicts[k]; delete draft.notes[k]; delete draft.shots[k]; }
        draft.extras = [];
        draft.general = "";
        delete draft.shots.general;
        for (const k of Object.keys(draft.shots)) if (k.startsWith("extra:")) delete draft.shots[k];
        save();
      } else {
        localStorage.removeItem(key);
      }
      onDone();
    } catch (e) {
      toast(e.message, "error");
    }
  }

  render();
  return {
    /** Re-rendu seulement si la description a changé et que l'humain n'est pas en train d'écrire. */
    update() {
      const t = getTicket();
      if (t.body + JSON.stringify(gateOf(t)?.validation ?? null) === sig) return;
      if (root.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      render();
    },
  };
}
