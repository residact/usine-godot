// Pièces jointes images : bouton 📎, glisser-déposer, Ctrl+V. Chaque image est envoyée dans assets_utilisateur/
// du jeu ; on garde ses chemins (relatifs au dépôt) pour les joindre à un message.
import { api, fileUrl } from "./api.js";
import { h, fill, toast, lightbox } from "./ui.js";

export function imageAttacher(prefix) {
  const paths = [];
  const input = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true,
    onchange: (e) => { add([...e.target.files]); e.target.value = ""; } });
  const thumbs = h("div.ts-shots");
  const button = h("button.btn.ghost", { type: "button", title: "Joindre une image (ou glisser-déposer, ou Ctrl+V)", onclick: () => input.click() }, "📎");

  function render() {
    fill(thumbs, paths.map((p, i) => h("span.ts-shot",
      h("img", { src: fileUrl(p), alt: p.split("/").pop(), title: p, onclick: () => lightbox(fileUrl(p)) }),
      h("button.chip-x", { type: "button", title: "Retirer", onclick: () => { paths.splice(i, 1); render(); } }, "×"))));
    thumbs.hidden = !paths.length;
  }

  async function add(files) {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) { if (files.length) toast("Seules les images sont acceptées", "error"); return; }
    for (const f of imgs) {
      try {
        const ext = (f.name.match(/\.(\w+)$/)?.[1] || f.type.split("/")[1] || "png").toLowerCase().replace("jpeg", "jpg");
        const { path } = await api.upload(new File([f], `${prefix}-${Date.now().toString(36)}.${ext}`, { type: f.type }));
        paths.push(path);
      } catch (err) {
        toast(`Image non envoyée : ${err.message}`, "error");
      }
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
  return { button: h("span", input, button), thumbs, bind, paths: () => [...paths], clear: () => { paths.length = 0; render(); } };
}
