// Pièces jointes images : bouton 📎, glisser-déposer, Ctrl+V. Par défaut une image est une pièce jointe de retour
// (capture, photo : rangée hors git, oubliée après 30 jours). Le bouton 📦 d'une vignette en fait un asset du jeu
// (assets_utilisateur/, commité) : à utiliser pour une texture, une référence de style, un modèle…
import { api, fileUrl } from "./api.js";
import { h, fill, toast, lightbox } from "./ui.js";

/** `kind` : forme donnée à une image ajoutée (« piece » : pièce jointe, « asset » : fichier du jeu, ex. référence d'atelier). */
export function imageAttacher(prefix, { kind: defaultKind = "piece" } = {}) {
  const items = []; // { path, file, kind }
  const input = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true,
    onchange: (e) => { add([...e.target.files]); e.target.value = ""; } });
  const thumbs = h("div.ts-shots");
  const button = h("button.btn.ghost", { type: "button", title: "Joindre une image (ou glisser-déposer, ou Ctrl+V)", onclick: () => input.click() }, "📎");

  function render() {
    fill(thumbs, items.map((it, i) => h("span.ts-shot" + (it.kind === "asset" ? ".asset" : ""),
      h("img", { src: fileUrl(it.path), alt: it.path.split("/").pop(), title: it.path, onclick: () => lightbox(fileUrl(it.path)) }),
      h("button.ts-kind", {
        type: "button",
        title: it.kind === "asset" ? "Asset du jeu (gardé dans le dépôt). Cliquer : simple pièce jointe" : "Pièce jointe (hors dépôt). Cliquer : c'est un asset du jeu à garder",
        onclick: () => toggle(i),
      }, it.kind === "asset" ? "📦 asset" : "📎"),
      h("button.chip-x", { type: "button", title: "Retirer", onclick: () => { items.splice(i, 1); render(); } }, "×"))));
    thumbs.hidden = !items.length;
  }

  async function add(files) {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) { if (files.length) toast("Seules les images sont acceptées", "error"); return; }
    for (const f of imgs) {
      try {
        const ext = (f.name.match(/\.(\w+)$/)?.[1] || f.type.split("/")[1] || "png").toLowerCase().replace("jpeg", "jpg");
        const file = new File([f], `${prefix}-${Date.now().toString(36)}.${ext}`, { type: f.type });
        const { path } = await api.upload(file, defaultKind);
        items.push({ path, file, kind: defaultKind });
      } catch (err) {
        toast(`Image non envoyée : ${err.message}`, "error");
      }
    }
    render();
  }

  /** Pièce jointe ⇄ asset du jeu : renvoie le fichier sous l'autre forme (l'ancienne copie de pièce jointe expire seule). */
  async function toggle(i) {
    const it = items[i];
    const kind = it.kind === "asset" ? "piece" : "asset";
    try {
      const { path } = await api.upload(it.file, kind);
      items[i] = { ...it, path, kind };
      if (kind === "asset") toast(`Gardé comme asset du jeu : ${path}`, "ok");
    } catch (err) {
      toast(err.message, "error");
    }
    render();
  }

  /** Branche le collage et le glisser-déposer sur une zone (le champ de texte, le compositeur…). */
  function bind(zone) {
    zone.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.some((f) => f.type.startsWith("image/"))) { e.preventDefault(); add(files); }
    });
    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", (e) => { e.preventDefault(); zone.classList.remove("over"); add([...e.dataTransfer.files]); });
  }

  render();
  return {
    button: h("span", input, button), thumbs, bind,
    /** Ajoute des fichiers (ex. capture de la visionneuse) comme s'ils étaient collés. */
    add: (files) => add(files),
    paths: () => items.map((x) => x.path),
    assets: () => items.filter((x) => x.kind === "asset").map((x) => x.path),
    clear: () => { items.length = 0; render(); },
  };
}
