// Visionneuse d'assets : modèles 3D (.glb, three.js copié en local dans vendor/three), images (zoom, damier), sons,
// fichiers texte (shaders, matériaux, sources). Chaque visionneuse se libère proprement (destroy) au démontage.
import { h, fill, clear, modal, toast } from "./ui.js";
import { icon } from "./icons.js";

let threeP = null;
/** three.js et ses modules d'exemples, chargés à la première visionneuse 3D seulement. */
function loadThree() {
  threeP ??= Promise.all([
    import("three"),
    import("three/addons/loaders/GLTFLoader.js"),
    import("three/addons/controls/OrbitControls.js"),
    import("three/addons/environments/RoomEnvironment.js"),
  ]).then(([THREE, g, o, r]) => ({ THREE, GLTFLoader: g.GLTFLoader, OrbitControls: o.OrbitControls, RoomEnvironment: r.RoomEnvironment }))
    .catch((e) => { threeP = null; throw e; });
  return threeP;
}

const BG = 0x1a1314;
const BGS = [BG, 0x55504f, 0xdcd6d3];
export const KIND_OF_EXT = {
  ".glb": "modele", ".gltf": "modele", ".png": "texture", ".jpg": "texture", ".jpeg": "texture", ".webp": "texture",
  ".tres": "materiau", ".material": "materiau", ".ptex": "materiau", ".gdshader": "shader", ".efkefc": "effet", ".efkproj": "effet",
  ".ogg": "son", ".wav": "son", ".mp3": "son", ".sculta": "source", ".blend": "source", ".fbx": "source", ".obj": "source",
};
export const extOf = (p) => (String(p).match(/\.[^./?]+$/)?.[0] ?? "").toLowerCase();
export const TEXT_EXT = new Set([".tres", ".material", ".gdshader", ".sculta", ".gltf", ".efkproj", ".obj"]);
export const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]);
export const SOUND_EXT = new Set([".ogg", ".wav", ".mp3"]);

const nf = (n, d = 0) => n.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
/** Dimension en mètres, lisible (0,42 m · 12,3 m · 4,0 cm). */
export const fmtMeters = (m) => (m < 0.1 ? `${nf(m * 100, 1)} cm` : m < 10 ? `${nf(m, 2)} m` : `${nf(m, 1)} m`);
export const fmtBytes = (n) => (n < 1024 ? `${n} o` : n < 1024 * 1024 ? `${nf(n / 1024, 0)} ko` : `${nf(n / 1024 / 1024, 1)} Mo`);

/** Pas de grille « rond » (0,1 · 0,25 · 0,5 · 1 · 2 · 5 · 10 m…) pour environ 8 cases sur la plus grande dimension. */
function niceStep(extent) {
  const raw = Math.max(extent, 0.01) / 8;
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * p) return m * p;
  return 10 * p;
}

function disposeObject(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose?.();
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
      for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
      m.dispose?.();
    }
  });
}

/** Éclairage commun : environnement « pièce » (reflets doux), une lumière principale chaude, un ciel léger. */
function light(lib, scene, env) {
  const { THREE } = lib;
  scene.background = new THREE.Color(BG);
  scene.environment = env;
  const key = new THREE.DirectionalLight(0xfff1e6, 1.6);
  key.position.set(3, 5, 4);
  scene.add(key, new THREE.HemisphereLight(0xe8ecff, 0x2a1d1e, 0.5));
}

/** Caméra à 3/4 au-dessus, à une distance qui fait tenir la sphère englobante. */
function frame(lib, camera, object, margin = 1.08) {
  const { THREE } = lib;
  const sphere = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere());
  const r = Math.max(sphere.radius, 0.01);
  const dist = (r / Math.sin((camera.fov * Math.PI) / 360)) * margin;
  camera.position.copy(sphere.center).addScaledVector(new THREE.Vector3(1, 0.62, 1.15).normalize(), dist);
  camera.near = dist / 200;
  camera.far = dist * 50;
  camera.updateProjectionMatrix();
  return { center: sphere.center, r, dist };
}

/* ------------------------------------------------------------------ 3D */

/**
 * Visionneuse 3D d'un .glb : cadrage automatique, orbite/zoom/déplacement, grille au sol graduée en mètres,
 * fil de fer, informations (triangles, sommets, matériaux, dimensions), capture PNG.
 * `onInfo(info)` est appelé après chaque chargement ; `label` s'affiche en haut à gauche (ex. « A · v2 »).
 */
export function viewer3d({ label = "", onInfo } = {}) {
  const host = h("div.v3d-canvas");
  const status = h("div.v3d-status", "Chargement de la visionneuse…");
  const infoBox = h("div.v3d-info");
  const scaleBox = h("div.v3d-scale", { hidden: true });
  const labelEl = h("div.v3d-label", { hidden: !label }, label);
  const wireBtn = h("button.v3d-btn", { type: "button", title: "Fil de fer", onclick: () => setWire(!wire) }, icon("wire", 15));
  const gridBtn = h("button.v3d-btn.on", { type: "button", title: "Grille au sol (graduée en mètres)", onclick: () => setGrid(!gridOn) }, icon("grid", 15));
  const texBtn = h("button.v3d-btn.on", { type: "button", title: "Textures (désactiver pour juger la forme seule)", onclick: () => setTextures(!texOn) }, icon("image", 15));
  const bgBtn = h("button.v3d-btn", { type: "button", title: "Fond : sombre → gris → clair", onclick: () => setBg((bgIdx + 1) % BGS.length) }, icon("palette", 15));
  const tools = h("div.v3d-tools",
    h("button.v3d-btn", { type: "button", title: "Recadrer", onclick: () => fit() }, icon("frame", 15)),
    wireBtn, texBtn, gridBtn, bgBtn,
    h("span.v3d-btn.help", { title: "Glisser : tourner · Molette : zoom · Clic droit ou Maj+glisser : déplacer" }, "?"));
  const el = h("div.v3d", host, labelEl, tools, infoBox, scaleBox, status);

  let L = null, renderer = null, scene = null, camera = null, controls = null, env = null, pmrem = null, grid = null;
  let model = null, wire = false, gridOn = true, texOn = true, bgIdx = 0, dead = false, raf = 0, ro = null, info = null, ready = null, syncing = false;
  const savedMaps = new Map(); // matériau → ses textures d'origine (bascule « textures »)
  const linked = new Set();

  function init() {
    ready ??= loadThree().then((lib) => {
      if (dead) return;
      L = lib;
      const { THREE } = L;
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      host.append(renderer.domElement);
      scene = new THREE.Scene();
      pmrem = new THREE.PMREMGenerator(renderer);
      env = pmrem.fromScene(new L.RoomEnvironment(), 0.04).texture;
      light(L, scene, env);
      if (bgIdx) scene.background = new THREE.Color(BGS[bgIdx]);
      camera = new THREE.PerspectiveCamera(38, 1, 0.01, 1000);
      camera.position.set(3, 2, 3);
      controls = new L.OrbitControls(camera, renderer.domElement);
      controls.screenSpacePanning = true;
      controls.addEventListener("change", () => {
        requestRender();
        if (!syncing) for (const o of linked) o._follow(camera, controls.target);
      });
      ro = new ResizeObserver(() => resize());
      ro.observe(host);
      resize();
    });
    return ready;
  }

  function resize() {
    if (!renderer) return;
    const w = host.clientWidth || 300, hh = host.clientHeight || 200;
    renderer.setSize(w, hh, false);
    camera.aspect = w / hh;
    camera.updateProjectionMatrix();
    requestRender();
  }
  function requestRender() {
    if (raf || dead) return;
    raf = requestAnimationFrame(() => { raf = 0; if (!dead && renderer) renderer.render(scene, camera); });
  }

  function computeInfo(root) {
    const { THREE } = L;
    let tris = 0, verts = 0;
    const mats = new Set();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position;
      if (!pos) return;
      verts += pos.count;
      tris += (o.geometry.index ? o.geometry.index.count : pos.count) / 3;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) mats.add(m.uuid);
    });
    const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    return { triangles: Math.round(tris), vertices: verts, materials: mats.size, size: { x: size.x, y: size.y, z: size.z } };
  }

  function placeGrid() {
    const { THREE } = L;
    if (grid) { scene.remove(grid); grid.geometry.dispose(); grid.material.dispose(); grid = null; }
    if (!model) return;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const extent = Math.max(size.x, size.z, size.y * 0.6);
    const step = niceStep(extent);
    const cells = Math.max(10, Math.ceil((extent * 2.4) / step / 2) * 2);
    grid = new THREE.GridHelper(cells * step, cells, 0x8a5c61, 0x3d2f31);
    const c = box.getCenter(new THREE.Vector3());
    grid.position.set(c.x, box.min.y - extent * 0.002, c.z);
    grid.visible = gridOn;
    scene.add(grid);
    scaleBox.textContent = `1 case = ${fmtMeters(step)}`;
    scaleBox.hidden = !gridOn;
  }

  function fit() {
    if (!model || !L) return;
    const { center, r, dist } = frame(L, camera, model);
    controls.target.copy(center);
    controls.minDistance = r * 0.05;
    controls.maxDistance = dist * 8;
    controls.update();
    requestRender();
  }

  function setWire(on) {
    wire = on;
    wireBtn.classList.toggle("on", on);
    model?.traverse((o) => {
      if (o.isMesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) m.wireframe = on;
    });
    requestRender();
  }
  function setTextures(on) {
    texOn = on;
    texBtn.classList.toggle("on", on);
    model?.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m) continue;
        if (!savedMaps.has(m)) savedMaps.set(m, { map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap, aoMap: m.aoMap, emissiveMap: m.emissiveMap, color: m.color?.clone() });
        const k = savedMaps.get(m);
        for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap"]) m[key] = on ? k[key] : null;
        if (m.color && k.color) { if (on) m.color.copy(k.color); else m.color.set(0xbdb6b4); }
        m.needsUpdate = true;
      }
    });
    requestRender();
  }
  function setBg(i) {
    bgIdx = i;
    if (scene && L) scene.background = new L.THREE.Color(BGS[i]);
    bgBtn.classList.toggle("on", i > 0);
    el.dataset.bg = String(i);
    requestRender();
  }
  function setGrid(on) {
    gridOn = on;
    gridBtn.classList.toggle("on", on);
    if (grid) grid.visible = on;
    scaleBox.hidden = !on || !grid;
    requestRender();
  }

  function renderInfo(i) {
    fill(infoBox,
      h("span", h("b", nf(i.triangles)), " triangles"),
      h("span", h("b", nf(i.vertices)), " sommets"),
      h("span", h("b", String(i.materials)), i.materials > 1 ? " matériaux" : " matériau"),
      h("span", { title: "Largeur × hauteur × profondeur" }, h("b", `${fmtMeters(i.size.x)} × ${fmtMeters(i.size.y)} × ${fmtMeters(i.size.z)}`)));
  }

  let loadSeq = 0;
  /** Charge un .glb (URL) à la place du modèle courant ; renvoie ses informations (ou null). */
  async function load(url) {
    const seq = ++loadSeq;
    status.hidden = false;
    status.className = "v3d-status";
    status.textContent = "Chargement du modèle…";
    try {
      await init();
      if (dead) return null;
      const gltf = await new Promise((res, rej) => new L.GLTFLoader().load(url, res, undefined, rej));
      if (dead || seq !== loadSeq) { disposeObject(gltf.scene); return null; }
      if (model) { scene.remove(model); disposeObject(model); }
      savedMaps.clear();
      model = gltf.scene;
      scene.add(model);
      if (wire) setWire(true);
      if (!texOn) setTextures(false);
      info = computeInfo(model);
      renderInfo(info);
      placeGrid();
      fit();
      status.hidden = true;
      onInfo?.(info);
      return info;
    } catch (e) {
      if (dead || seq !== loadSeq) return null;
      status.className = "v3d-status err";
      const m = String(e?.message || e);
      status.textContent = /WebGL/i.test(m) ? "WebGL indisponible dans ce navigateur : pas d'aperçu 3D." : `Modèle illisible : ${m}`;
      return null;
    }
  }

  /**
   * Aperçu d'une texture posée sur une forme : « plan » (3 × 3 répétitions, pour juger le raccord) ou « sphere ».
   */
  async function loadTexture(url, shape = "plan") {
    const seq = ++loadSeq;
    status.hidden = false;
    status.className = "v3d-status";
    status.textContent = "Chargement de la texture…";
    try {
      await init();
      if (dead) return null;
      const { THREE } = L;
      const tex = await new THREE.TextureLoader().loadAsync(url);
      if (dead || seq !== loadSeq) { tex.dispose(); return null; }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      const sphere = shape === "sphere";
      tex.repeat.set(sphere ? 2 : 3, sphere ? 1 : 3);
      const mesh = new THREE.Mesh(sphere ? new THREE.SphereGeometry(1, 96, 64) : new THREE.PlaneGeometry(3, 3),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0 }));
      if (!sphere) mesh.rotation.x = -Math.PI / 2;
      if (model) { scene.remove(model); disposeObject(model); }
      savedMaps.clear();
      model = new THREE.Group();
      model.add(mesh);
      scene.add(model);
      info = null;
      fill(infoBox, h("span", sphere ? "Sphère de 2 m · texture répétée 2 × 1" : "Plan de 3 m · texture répétée 3 × 3"));
      placeGrid();
      fit();
      status.hidden = true;
      return null;
    } catch (e) {
      if (dead || seq !== loadSeq) return null;
      status.className = "v3d-status err";
      status.textContent = `Texture illisible : ${e?.message || e}`;
      return null;
    }
  }

  /** Image PNG de la vue courante (Blob). */
  function capture() {
    if (!renderer || !model) return Promise.reject(new Error("Aucun modèle affiché"));
    renderer.render(scene, camera);
    return new Promise((res, rej) => renderer.domElement.toBlob((b) => (b ? res(b) : rej(new Error("Capture impossible"))), "image/png"));
  }

  function destroy() {
    dead = true;
    cancelAnimationFrame(raf);
    ro?.disconnect();
    for (const o of linked) o._unlink(api);
    linked.clear();
    controls?.dispose();
    if (model) disposeObject(model);
    if (grid) { grid.geometry.dispose(); grid.material.dispose(); }
    env?.dispose();
    pmrem?.dispose();
    if (renderer) { renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); }
    renderer = scene = camera = controls = model = null;
  }

  const api = {
    el, load, loadTexture, capture, destroy, fit, mode: "3d",
    get info() { return info; },
    setLabel(t) { labelEl.textContent = t; labelEl.hidden = !t; },
    /** Lie deux visionneuses : tourner l'une tourne l'autre (comparaison A/B). */
    link(other) { linked.add(other); other._linkBack(api); },
    _linkBack(o) { linked.add(o); },
    _unlink(o) { linked.delete(o); },
    _follow(cam, target) {
      if (!camera || !controls) return;
      syncing = true;
      camera.position.copy(cam.position);
      controls.target.copy(target);
      controls.update();
      syncing = false;
    },
  };
  return api;
}

/* -------------------------------------------------- vignettes 3D (un seul contexte WebGL partagé) */

const thumbCache = new Map();
let thumbChain = Promise.resolve();
let thumbKit = null;
let thumbIdle = 0;

/* Cache durable des vignettes (IndexedDB, clé chemin@commit) : pas de rendu 3D à chaque visite. */
let dbP = null;
function thumbDb() {
  dbP ??= new Promise((res) => {
    try {
      const rq = indexedDB.open("usine-vignettes", 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore("v");
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
  return dbP;
}
async function idbGet(key) {
  const db = await thumbDb();
  if (!db) return null;
  return new Promise((res) => {
    try {
      const rq = db.transaction("v").objectStore("v").get(key);
      rq.onsuccess = () => res(rq.result ?? null);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
}
async function idbPut(key, val) {
  const db = await thumbDb();
  try { db?.transaction("v", "readwrite").objectStore("v").put(val, key); } catch { /* quota : tant pis */ }
}

/**
 * Vignette PNG (data URL) d'un .glb, rendue hors écran à tour de rôle (un seul contexte WebGL) ; null si impossible.
 * `key` (ex. « chemin@commit ») : gardée dans IndexedDB tant que le fichier ne change pas.
 */
export function thumbnail3d(url, { key = null, w = 360, hh = 240 } = {}) {
  const k = `${key || url}|${w}x${hh}`;
  if (thumbCache.has(k)) return thumbCache.get(k);
  const p = (async () => {
    const hit = key ? await idbGet(k) : null;
    if (hit) return hit;
    const data = await (thumbChain = thumbChain.then(() => renderThumb(url, w, hh)).catch(() => null));
    if (data && key) idbPut(k, data);
    return data;
  })();
  thumbCache.set(k, p);
  p.then((v) => { if (!v) thumbCache.delete(k); });
  return p;
}
async function renderThumb(url, w, hh) {
  const lib = await loadThree();
  const { THREE } = lib;
  clearTimeout(thumbIdle);
  if (!thumbKit) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    thumbKit = { renderer, pmrem, env: pmrem.fromScene(new lib.RoomEnvironment(), 0.04).texture };
  }
  const { renderer, env } = thumbKit;
  try {
    renderer.setSize(w, hh, false);
    const scene = new THREE.Scene();
    light(lib, scene, env);
    const gltf = await new Promise((res, rej) => new lib.GLTFLoader().load(url, res, undefined, rej));
    scene.add(gltf.scene);
    const camera = new THREE.PerspectiveCamera(36, w / hh, 0.01, 1000);
    const { center } = frame(lib, camera, gltf.scene, 1.0);
    camera.lookAt(center);
    renderer.render(scene, camera);
    const data = renderer.domElement.toDataURL("image/png");
    disposeObject(gltf.scene);
    return data;
  } finally {
    // Contexte libéré après 20 s sans demande (le navigateur limite le nombre de contextes WebGL).
    thumbIdle = setTimeout(() => {
      if (!thumbKit) return;
      thumbKit.env.dispose(); thumbKit.pmrem.dispose(); thumbKit.renderer.dispose(); thumbKit.renderer.forceContextLoss();
      thumbKit = null;
    }, 20_000);
  }
}

/* ------------------------------------------------------------------ images */

/** Aperçu d'image : fond damier, zoom (molette, boutons), déplacement à la souris, taille réelle. */
export function imageViewer({ label = "" } = {}) {
  const img = h("img", { alt: "", draggable: false });
  const stage = h("div.imgv-stage", img);
  const zoomTxt = h("span.mono", "100 %");
  const dims = h("span.mono");
  const status = h("div.v3d-status", "Chargement…");
  const labelEl = h("div.v3d-label", { hidden: !label }, label);
  let scale = 1, x = 0, y = 0, drag = null;
  const el = h("div.imgv", stage, labelEl,
    h("div.v3d-tools",
      h("button.v3d-btn", { type: "button", title: "Ajuster à la fenêtre", onclick: () => doFit() }, icon("frame", 15)),
      h("button.v3d-btn", { type: "button", title: "Zoom avant", onclick: () => zoomBy(1.25) }, icon("zoomin", 15)),
      h("button.v3d-btn", { type: "button", title: "Zoom arrière", onclick: () => zoomBy(0.8) }, icon("zoomout", 15)),
      h("button.v3d-btn.txt", { type: "button", title: "Taille réelle (1 pixel de l'image = 1 pixel de l'écran)", onclick: () => { scale = 1; x = y = 0; apply(); } }, "1:1")),
    h("div.v3d-info", dims, zoomTxt), status);

  const apply = () => {
    img.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale})`;
    zoomTxt.textContent = `${Math.round(scale * 100)} %`;
  };
  function doFit() {
    if (!img.naturalWidth) return;
    const s = Math.min((stage.clientWidth - 24) / img.naturalWidth, (stage.clientHeight - 24) / img.naturalHeight, 8);
    scale = s > 0 ? s : 1;
    x = y = 0;
    apply();
  }
  const zoomBy = (f) => { scale = Math.min(32, Math.max(0.05, scale * f)); apply(); };
  stage.addEventListener("wheel", (e) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
  stage.addEventListener("pointerdown", (e) => { drag = { sx: e.clientX - x, sy: e.clientY - y }; stage.setPointerCapture(e.pointerId); stage.classList.add("grab"); });
  stage.addEventListener("pointermove", (e) => { if (drag) { x = e.clientX - drag.sx; y = e.clientY - drag.sy; apply(); } });
  stage.addEventListener("pointerup", () => { drag = null; stage.classList.remove("grab"); });
  img.addEventListener("load", () => {
    status.hidden = true;
    dims.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
    requestAnimationFrame(doFit);
  });
  img.addEventListener("error", () => { status.hidden = false; status.className = "v3d-status err"; status.textContent = "Image illisible."; });
  const ro = new ResizeObserver(() => doFit());
  ro.observe(stage);
  return {
    el, mode: "image",
    load(url) { status.hidden = false; status.className = "v3d-status"; status.textContent = "Chargement…"; img.src = url; return Promise.resolve(null); },
    setLabel(t) { labelEl.textContent = t; labelEl.hidden = !t; },
    destroy() { ro.disconnect(); img.removeAttribute("src"); },
  };
}

/* ------------------------------------------------------------------ sons, texte, rien */

function soundViewer({ label = "" } = {}) {
  const audio = h("audio", { controls: true, preload: "metadata" });
  const meta = h("div.muted.small", " ");
  const labelEl = h("div.v3d-label", { hidden: !label }, label);
  const el = h("div.sndv", labelEl, h("div.sndv-ico", icon("music", 40)), audio, meta);
  audio.addEventListener("loadedmetadata", () => { meta.textContent = `Durée : ${nf(audio.duration, 1)} s`; });
  audio.addEventListener("error", () => { meta.textContent = "Son illisible dans ce navigateur."; });
  return {
    el, mode: "son",
    load(url) { audio.src = url; return Promise.resolve(null); },
    setLabel(t) { labelEl.textContent = t; labelEl.hidden = !t; },
    destroy() { audio.pause(); audio.removeAttribute("src"); audio.load(); },
  };
}

function textViewer({ label = "" } = {}) {
  const pre = h("pre.txtv-code", "Chargement…");
  const labelEl = h("div.v3d-label", { hidden: !label }, label);
  const el = h("div.txtv", labelEl, pre);
  let ctrl = null;
  return {
    el, mode: "texte",
    async load(url) {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const r = await fetch(url, { signal: ctrl.signal });
        if (!r.ok) throw new Error(`Erreur ${r.status}`);
        const lines = (await r.text()).replace(/\n$/, "").split("\n");
        clear(pre);
        lines.forEach((l, i) => pre.append(h("span.ln", String(i + 1)), l + "\n"));
      } catch (e) {
        if (e.name !== "AbortError") pre.textContent = `Fichier illisible : ${e.message}`;
      }
      return null;
    },
    setLabel(t) { labelEl.textContent = t; labelEl.hidden = !t; },
    destroy() { ctrl?.abort(); },
  };
}

function noPreview(ext) {
  const el = h("div.nopv", icon("file", 34), h("div", `Pas d'aperçu pour les fichiers ${ext || "de ce type"}.`),
    h("div.muted.small", "Le fichier reste téléchargeable."));
  return { el, mode: "aucun", load: () => Promise.resolve(null), setLabel() {}, destroy() {} };
}

/** Visionneuse adaptée à l'extension : 3D, image, son, texte, ou « pas d'aperçu ». */
export function assetViewer(ext, opts = {}) {
  if (ext === ".glb") return viewer3d(opts);
  if (IMAGE_EXT.has(ext)) return imageViewer(opts);
  if (SOUND_EXT.has(ext)) return soundViewer(opts);
  if (TEXT_EXT.has(ext)) return textViewer(opts);
  return noPreview(ext);
}

/* ------------------------------------------------------------------ capture annotée */

/**
 * Ouvre une capture (Blob PNG) pour l'annoter au feutre avant de la joindre.
 * Résout avec un File PNG (annoté ou non), ou null si l'humain annule.
 */
export function annotateCapture(blob, { title = "Capture de la vue", action = "Joindre au message" } = {}) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const canvas = h("canvas.annot-canvas");
    const ctx = canvas.getContext("2d");
    const base = new Image();
    let strokes = [], cur = null, color = "#ff8997", settled = false;
    const redraw = () => {
      ctx.drawImage(base, 0, 0);
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(3, canvas.width / 240);
      for (const s of strokes) {
        ctx.strokeStyle = s.color;
        ctx.beginPath();
        s.pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.stroke();
      }
    };
    base.onload = () => { canvas.width = base.naturalWidth; canvas.height = base.naturalHeight; redraw(); };
    base.src = url;
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height];
    };
    canvas.addEventListener("pointerdown", (e) => { cur = { color, pts: [pos(e)] }; strokes.push(cur); canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", (e) => { if (cur) { cur.pts.push(pos(e)); redraw(); } });
    canvas.addEventListener("pointerup", () => { cur = null; });
    const swatches = h("div.swatches", ["#ff8997", "#ffd166", "#7fd4ff", "#ffffff"].map((c, i) => h("button.swatch" + (i ? "" : ".on"), {
      type: "button", title: "Couleur du feutre", style: { background: c },
      onclick: (e) => { color = c; for (const b of swatches.children) b.classList.toggle("on", b === e.currentTarget); },
    })));
    const settle = (file) => { if (settled) return; settled = true; URL.revokeObjectURL(url); resolve(file); };
    modal({
      title, wide: true,
      onClose: () => settle(null),
      body: h("div.annot",
        h("div.annot-tools", h("span.muted.small", "Dessine sur la capture pour montrer ce qui ne va pas (facultatif)."), h("span.spacer"), swatches,
          h("button.btn.small.ghost", { type: "button", onclick: () => { strokes.pop(); redraw(); } }, "Annuler le trait"),
          h("button.btn.small.ghost", { type: "button", onclick: () => { strokes = []; redraw(); } }, "Tout effacer")),
        h("div.annot-stage", canvas)),
      actions: [
        { label: "Annuler", onClick: (close) => close() },
        { label: action, kind: "primary", onClick: (close) => canvas.toBlob((b) => {
          settle(b ? new File([b], `vue-${Date.now().toString(36)}.png`, { type: "image/png" }) : null);
          close();
        }, "image/png") },
      ],
    });
  });
}

/** Télécharge un Blob (capture PNG). */
export function downloadBlob(blob, name) {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast(`Capture enregistrée : ${name}`, "ok");
}
