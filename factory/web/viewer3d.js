// Visionneuse d'assets : modèles 3D (.glb, three.js copié en local dans vendor/three), images (zoom, damier), sons,
// fichiers texte (shaders, matériaux, sources). Chaque visionneuse se libère proprement (destroy) au démontage.
import { depthMaps, projectVertices } from "./projection.js";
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
    import("three/addons/controls/TransformControls.js"),
  ]).then(([THREE, g, o, r, t]) => ({ THREE, GLTFLoader: g.GLTFLoader, OrbitControls: o.OrbitControls, RoomEnvironment: r.RoomEnvironment, TransformControls: t.TransformControls }))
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
export function viewer3d({ label = "", onInfo, onPick, onTransform, onTransformMany, onTransformEnd } = {}) {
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
      clearAssembly();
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
      clearAssembly();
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

  /* ---------- Assemblage : pièces placées, sélection, gizmo, matières en direct ---------- */

  const gltfCache = new Map();   // url → Promise<gltf>
  const texCache = new Map();    // url → Promise<Texture>
  let asm = null;                // { sig, wrappers: Map<id, Object3D>, mats: Map<piece, Map<nom, {mat, orig}>>, sel, box, gizmo }

  const loadGltf = (url) => {
    let p = gltfCache.get(url);
    if (!p) { p = new Promise((res, rej) => new L.GLTFLoader().load(url, res, undefined, rej)); gltfCache.set(url, p); p.catch(() => gltfCache.delete(url)); }
    return p;
  };
  const loadTex = (url) => {
    let p = texCache.get(url);
    if (!p) {
      p = new L.THREE.TextureLoader().loadAsync(url).then((t) => {
        t.colorSpace = L.THREE.SRGBColorSpace;
        t.flipY = false; // convention glTF, comme le .glb fusionné par l'usine
        t.wrapS = t.wrapT = L.THREE.RepeatWrapping;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return t;
      });
      texCache.set(url, p);
      p.catch(() => texCache.delete(url));
    }
    return p;
  };
  const hex = (c) => "#" + c.getHexString();

  /**
   * Affiche un assemblage : `parts` = [{ id, piece, url, position, rotation (degrés), echelle }], `materiaux` =
   * { "piece/materiau": réglages }, `texUrl(chemin)` → URL d'une texture. Ne recharge que si la liste des pièces change.
   */
  async function loadAssembly(parts, materiaux, texUrl, projection = null) {
    const sig = JSON.stringify(parts.map((p) => [p.id, p.url]));
    if (asm && asm.sig === sig && model) {
      for (const p of parts) {
        asm.restPoses.set(p.id, { position: [...p.position], rotation: [...p.rotation], echelle: [...p.echelle] });
        if (asm.animTime === null) placeWrapper(asm.wrappers.get(p.id), p);
      }
      await applyMaterials(materiaux, texUrl, projection);
      const valid = asm.sels.filter((id) => asm.wrappers.has(id));
      if (valid.length !== asm.sels.length) select(valid);
      else {
        for (const b of asm.boxes) b.update();
        if (asm.pivot && !asm.dragSnap) centerPivot();
      }
      requestRender();
      return info;
    }
    const seq = ++loadSeq;
    status.hidden = false;
    status.className = "v3d-status";
    status.textContent = "Chargement de l'assemblage…";
    try {
      await init();
      if (dead) return null;
      const gltfs = await Promise.all(parts.map((p) => loadGltf(p.url)));
      if (dead || seq !== loadSeq) return null;
      const { THREE } = L;
      const keepSels = asm?.sels?.length ? [...asm.sels] : [], refit = !asm;
      clearAssembly();
      if (model) { scene.remove(model); disposeObject(model); }
      savedMaps.clear();
      model = new THREE.Group();
      asm = {
        sig, wrappers: new Map(), mats: new Map(), restPoses: new Map(),
        sels: [], boxes: [], pivot: null, dragSnap: null, gizmo: null,
        ghost: null, onGhostChange: null, marker: null, onMarkerMove: null, ptMarkers: [], animTime: null,
      };
      parts.forEach((p, i) => {
        const w = new THREE.Group();
        w.name = p.id;
        w.userData.placement = p.id;
        w.userData.piece = p.piece;
        const inner = gltfs[i].scene.clone(true);
        // Un exemplaire de chaque matériau par pièce, partagé par tous ses placements (réglages communs).
        let mats = asm.mats.get(p.piece);
        if (!mats) asm.mats.set(p.piece, (mats = new Map()));
        inner.traverse((o) => {
          if (!o.isMesh) return;
          o.material = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
            const name = m.name || "materiau";
            if (!mats.has(name)) {
              const c = m.clone();
              mats.set(name, { mat: c, orig: { color: c.color.clone(), metalness: c.metalness, roughness: c.roughness, emissive: c.emissive.clone(), map: c.map } });
            }
            return mats.get(name).mat;
          });
          if (o.material.length === 1) o.material = o.material[0];
        });
        inner.updateMatrixWorld(true);
        const lb = new THREE.Box3().setFromObject(inner);
        w.userData.localCenter = lb.isEmpty() ? new THREE.Vector3() : lb.getCenter(new THREE.Vector3());
        w.add(inner);
        placeWrapper(w, p);
        asm.restPoses.set(p.id, { position: [...p.position], rotation: [...p.rotation], echelle: [...p.echelle] });
        asm.wrappers.set(p.id, w);
        model.add(w);
      });
      scene.add(model);
      await applyMaterials(materiaux, texUrl, projection);
      if (wire) setWire(true);
      info = computeInfo(model);
      renderInfo(info);
      placeGrid();
      if (refit) fit(); else requestRender();
      if (keepSels.length) {
        const aliveSels = keepSels.filter((id) => asm.wrappers.has(id));
        if (aliveSels.length) select(aliveSels);
      }
      status.hidden = true;
      onInfo?.(info);
      return info;
    } catch (e) {
      if (dead || seq !== loadSeq) return null;
      status.className = "v3d-status err";
      status.textContent = `Assemblage illisible : ${e?.message || e}`;
      return null;
    }
  }

  function placeWrapper(w, p) {
    if (!w) return;
    const d = Math.PI / 180;
    w.position.set(...p.position);
    w.rotation.set(p.rotation[0] * d, p.rotation[1] * d, p.rotation[2] * d, "XYZ");
    w.scale.set(...p.echelle);
  }

  async function applyMaterials(materiaux, texUrl, projection = asm?.last?.projection ?? null) {
    if (!asm) return;
    asm.last = { materiaux, texUrl, projection };
    const jobs = [];
    const projected = new Set();
    for (const [piece, mats] of asm.mats) for (const [name, { mat, orig }] of mats) {
      const r0 = materiaux?.[`${piece}/${name}`] ?? {};
      const r = r0.projection && !projection ? { ...r0, projection: false } : r0;
      mat.color.copy(orig.color);
      if (r.couleur) mat.color.set(r.couleur);
      else if (r.texture || r.projection) mat.color.set(0xffffff);
      mat.metalness = r.metal ?? orig.metalness;
      mat.roughness = r.rugosite ?? orig.roughness;
      mat.emissive.copy(orig.emissive);
      if (r.emission) mat.emissive.set(r.emission);
      if (r.projection) {
        // Vues de référence projetées : même calcul que l'usine (src/gltf.ts, projectUv), image non répétée.
        projected.add(mat);
        const url = texUrl(projection.texture);
        if (!(mat.userData.texUrl === url && mat.userData.projection && mat.map)) {
          jobs.push(loadTex(url).then((base) => {
            const t = base.clone();
            t.wrapS = t.wrapT = L.THREE.ClampToEdgeWrapping;
            t.repeat.set(1, 1); t.offset.set(0, 0); t.rotation = 0;
            t.needsUpdate = true;
            if (mat.map && mat.map !== orig.map) mat.map.dispose();
            mat.map = t;
            mat.userData.texUrl = url;
            mat.userData.projection = true;
            mat.needsUpdate = true;
            requestRender();
          }));
        }
      } else if (r.texture) {
        mat.userData.projection = false;
        const url = texUrl(r.texture);
        const place = (t) => {
          // Taille, angle et glissement : même formule que l'usine (src/gltf.ts, transformUv), centre 0.
          const k = 1 / (r.taille > 0 ? r.taille : 1);
          t.center.set(0, 0);
          t.repeat.set(k, k);
          t.rotation = ((r.angle ?? 0) * Math.PI) / 180;
          t.offset.set(r.decalage?.[0] ?? 0, r.decalage?.[1] ?? 0);
        };
        if (mat.userData.texUrl === url && mat.map) { place(mat.map); continue; }
        jobs.push(loadTex(url).then((base) => {
          // Un exemplaire par matériau (même image) : chacun garde son propre placement.
          if (mat.userData.texUrl === url && mat.map) { place(mat.map); return; }
          const t = base.clone();
          t.needsUpdate = true;
          place(t);
          if (mat.map && mat.map !== orig.map) mat.map.dispose();
          mat.map = t;
          mat.userData.texUrl = url;
          mat.needsUpdate = true;
          ensureUv(mat);
          requestRender();
        }));
      } else if (mat.map !== orig.map) { mat.map.dispose(); mat.map = orig.map; mat.userData.texUrl = null; mat.userData.projection = false; mat.needsUpdate = true; }
    }
    projectUvs(projected, projection);
    if (asm.glow) glow(asm.glow);
    savedMaps.clear();
    requestRender();
    await Promise.all(jobs).catch(() => {});
  }

  /**
   * UV de projection des vues de référence sur les maillages des matériaux `mats` (géométrie propre à chaque
   * placement : les UV dépendent de sa position) ; les autres maillages retrouvent leurs UV d'origine.
   */
  function projectUvs(mats, projection) {
    if (!model) return;
    const { THREE } = L;
    model.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    // Boîte de l'assemblage complet donnée par l'usine (vue d'une seule pièce : mêmes UV que dans l'ensemble).
    const box = new THREE.Box3();
    if (projection?.box) box.set(new THREE.Vector3(...projection.box.min), new THREE.Vector3(...projection.box.max));
    else model.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld))); } });
    const vues = projection?.vues ?? {};
    const bx = { min: box.min.toArray(), max: box.max.toArray() };
    // Occultants : tous les triangles du modèle, dans le repère de l'assemblage (même calcul que l'usine).
    const tris = [];
    const m = new THREE.Matrix4(), v = new THREE.Vector3();
    model.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.userData.projGeom ?? o.geometry, pos = g.attributes.position, idx = g.index;
      m.multiplyMatrices(inv, o.matrixWorld);
      const n = idx ? idx.count : pos.count;
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m); tris.push(v.x, v.y, v.z); }
    });
    const maps = mats.size ? depthMaps(tris, bx) : null;
    // Étendues du modèle assemblé calculées par l'usine : même calage que le .glb, même sur une pièce seule.
    if (maps && projection?.modele) for (const [vue, cols] of Object.entries(projection.modele)) if (maps[vue] && cols?.length === maps[vue].w * 2) maps[vue].cols = Float32Array.from(cols);
    const nm = new THREE.Matrix3(), n3 = new THREE.Vector3();
    model.traverse((o) => {
      if (!o.isMesh) return;
      const uses = (Array.isArray(o.material) ? o.material : [o.material]).some((mt) => mats.has(mt));
      if (!uses) {
        if (o.userData.projGeom) { o.geometry = o.userData.projGeom; o.userData.projGeom = null; }
        return;
      }
      if (!o.userData.projGeom) { o.userData.projGeom = o.geometry; o.geometry = o.geometry.clone(); }
      const geo = o.geometry, pos = geo.attributes.position, nrm = geo.attributes.normal;
      m.multiplyMatrices(inv, o.matrixWorld);
      nm.getNormalMatrix(m);
      const wp = new Float32Array(pos.count * 3), wn = nrm ? new Float32Array(pos.count * 3) : null;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        wp[i * 3] = v.x; wp[i * 3 + 1] = v.y; wp[i * 3 + 2] = v.z;
        if (wn) { n3.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize(); wn[i * 3] = n3.x; wn[i * 3 + 1] = n3.y; wn[i * 3 + 2] = n3.z; }
      }
      geo.setAttribute("uv", new THREE.BufferAttribute(projectVertices(wp, wn, bx, vues, maps, projection?.colonnes ?? null), 2));
    });
  }

  /** Surbrillance des matériaux « piece/nom » donnés (une zone de couleur) ; null : aucune. */
  function highlight(keys) {
    if (!asm) return;
    const had = asm.glow;
    asm.glow = keys?.length ? new Set(keys) : null;
    if (had && !asm.glow && asm.last) { applyMaterials(asm.last.materiaux, asm.last.texUrl, asm.last.projection); return; }
    if (asm.glow) {
      if (had && asm.last) for (const [piece, mats] of asm.mats) for (const [name, { mat, orig }] of mats) {
        if (had.has(`${piece}/${name}`) && !asm.glow.has(`${piece}/${name}`)) {
          const r = asm.last.materiaux?.[`${piece}/${name}`] ?? {};
          mat.emissive.copy(orig.emissive);
          if (r.emission) mat.emissive.set(r.emission);
        }
      }
      glow(asm.glow);
    }
    requestRender();
  }
  function glow(set) {
    for (const [piece, mats] of asm.mats) for (const [name, { mat }] of mats) if (set.has(`${piece}/${name}`)) mat.emissive.set(0x7a2836);
  }

  /** UV « boîte » en mètres sur les maillages qui n'en ont pas : même projection que l'usine (src/gltf.ts, boxUv). */
  function ensureUv(mat) {
    model?.traverse((o) => {
      if (!o.isMesh || (Array.isArray(o.material) ? !o.material.includes(mat) : o.material !== mat)) return;
      const g = o.geometry;
      if (g.attributes.uv) return; // UV d'origine ou déjà calculées
      const pos = g.attributes.position, nrm = g.attributes.normal;
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const ax = nrm ? Math.abs(nrm.getX(i)) : 0, ay = nrm ? Math.abs(nrm.getY(i)) : 1, az = nrm ? Math.abs(nrm.getZ(i)) : 0;
        let u, v;
        if (ax >= ay && ax >= az) { u = z; v = -y; } else if (ay >= az) { u = x; v = z; } else { u = x; v = -y; }
        uv[2 * i] = u; uv[2 * i + 1] = v;
      }
      g.setAttribute("uv", new L.THREE.BufferAttribute(uv, 2));
    });
  }

  /** Matériaux d'une pièce chargée : nom et valeurs d'origine (#rrggbb, 0..1). */
  function materialsOf(piece) {
    const mats = asm?.mats.get(piece);
    if (!mats) return [];
    return [...mats].map(([name, e]) => {
      const { orig } = e;
      // Zone : la couleur de base ; un matériau peint par sa propre texture forme sa zone (par son nom).
      if (orig.map && e.apercu === undefined) e.apercu = thumbOf(orig.map);
      return {
        name, couleur: e.apercu?.moyenne ?? hex(orig.color), metal: orig.metalness, rugosite: orig.roughness, emission: hex(orig.emissive),
        texture: !!orig.map, apercu: e.apercu?.url ?? null, zone: orig.map ? `texture:${name}` : hex(orig.color),
      };
    });
  }
  /** Vignette (data URL) et couleur moyenne d'une texture. */
  function thumbOf(tex) {
    try {
      const img = tex.image;
      if (!img?.width) return null;
      const c = document.createElement("canvas");
      c.width = c.height = 48;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0, 48, 48);
      const d = g.getImageData(0, 0, 48, 48).data;
      let r = 0, gg = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4, x = (v) => Math.round(v / n).toString(16).padStart(2, "0");
      return { url: c.toDataURL("image/png"), moyenne: `#${x(r)}${x(gg)}${x(b)}` };
    } catch { return null; }
  }

  /** Tous les matériaux de l'assemblage, avec leur pièce et leurs valeurs d'origine (zones de couleur). */
  function allMaterials() {
    return asm ? [...asm.mats.keys()].flatMap((piece) => materialsOf(piece).map((m) => ({ ...m, piece, key: `${piece}/${m.name}` }))) : [];
  }

  function centerPivot() {
    if (!asm?.pivot || !L) return;
    const { THREE } = L;
    const c = new THREE.Vector3();
    if (asm.sels.length === 1) {
      const w = asm.wrappers.get(asm.sels[0]);
      if (w) {
        w.updateMatrixWorld(true);
        c.copy(w.userData.localCenter || new THREE.Vector3()).applyMatrix4(w.matrixWorld);
      }
    } else if (asm.sels.length > 1) {
      const box = new THREE.Box3();
      for (const id of asm.sels) {
        const w = asm.wrappers.get(id);
        if (w) { w.updateMatrixWorld(true); box.expandByObject(w); }
      }
      if (!box.isEmpty()) box.getCenter(c);
    }
    asm.pivot.position.copy(c);
    asm.pivot.rotation.set(0, 0, 0, "XYZ");
    asm.pivot.scale.set(1, 1, 1);
    asm.pivot.updateMatrixWorld(true);
  }

  function ensureGizmo() {
    if (!asm || !L) return null;
    if (asm.gizmo) return asm.gizmo;
    const { THREE } = L;
    const g = new L.TransformControls(camera, renderer.domElement);
    g.setTranslationSnap(0.05);
    g.setRotationSnap(Math.PI / 24);
    g.setScaleSnap(0.05);
    g.setSize(0.8);
    g.addEventListener("dragging-changed", (e) => {
      controls.enabled = !e.value;
      if (e.value && asm?.pivot && g.object === asm.pivot && asm.sels.length >= 1) {
        asm.pivot.updateMatrixWorld(true);
        asm.dragSnap = {
          pivotInv: asm.pivot.matrixWorld.clone().invert(),
          items: asm.sels.map((id) => {
            const w = asm.wrappers.get(id);
            w.updateMatrixWorld(true);
            return { id, w, m0: w.matrixWorld.clone() };
          }),
        };
      } else if (!e.value && asm?.dragSnap) {
        asm.dragSnap = null;
        centerPivot();
      }
      if (!e.value && (!asm?.ghost || g.object !== asm.ghost) && (!asm?.marker || g.object !== asm.marker)) onTransformEnd?.();
    });
    g.addEventListener("change", () => requestRender());
    g.addEventListener("objectChange", () => {
      const o = g.object;
      if (!o || !asm) return;
      const d = 180 / Math.PI, r = (v) => Math.round(v * 1000) / 1000;
      const readTf = (obj) => ({
        position: obj.position.toArray().map(r),
        rotation: [obj.rotation.x * d, obj.rotation.y * d, obj.rotation.z * d].map((v) => Math.round(v * 10) / 10),
        echelle: obj.scale.toArray().map(r),
      });
      if (asm.marker && o === asm.marker) {
        asm.onMarkerMove?.(o.position.toArray().map(r));
        return;
      }
      if (asm.ghost && o === asm.ghost) {
        asm.onGhostChange?.(readTf(o));
        return;
      }
      if (asm.pivot && o === asm.pivot && asm.dragSnap) {
        asm.pivot.updateMatrixWorld(true);
        const delta = new THREE.Matrix4().multiplyMatrices(asm.pivot.matrixWorld, asm.dragSnap.pivotInv);
        const mNew = new THREE.Matrix4();
        const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3(), euler = new THREE.Euler(0, 0, 0, "XYZ");
        const updates = {};
        for (const it of asm.dragSnap.items) {
          mNew.multiplyMatrices(delta, it.m0);
          mNew.decompose(pos, quat, scl);
          euler.setFromQuaternion(quat, "XYZ");
          it.w.position.copy(pos);
          it.w.rotation.copy(euler);
          it.w.scale.copy(scl);
          updates[it.id] = readTf(it.w);
        }
        for (const b of asm.boxes) b.update();
        if (asm.dragSnap.items.length === 1) {
          const only = asm.dragSnap.items[0];
          onTransform?.(only.id, updates[only.id]);
        } else if (onTransformMany) {
          onTransformMany(updates);
        } else {
          for (const [pid, tf] of Object.entries(updates)) onTransform?.(pid, tf);
        }
        return;
      }
      for (const b of asm.boxes) b.update();
      if (o.userData.placement) onTransform?.(o.userData.placement, readTf(o));
    });
    scene.add(g.getHelper());
    asm.gizmo = g;
    return g;
  }

  /** Sélectionne un ou plusieurs placements (cadres + gizmo centré sur la pièce ou la sélection) ; null/[] : aucun. */
  function select(ids, mode = asm?.gizmo?.mode ?? "translate") {
    if (!asm || !L) return;
    const { THREE } = L;
    const list = (Array.isArray(ids) ? ids : ids ? [ids] : []).filter((id, i, arr) => id && arr.indexOf(id) === i && asm.wrappers.has(id));
    asm.sels = list;
    for (const b of asm.boxes) { scene.remove(b); b.geometry.dispose(); b.material.dispose(); }
    asm.boxes = [];
    if (asm.pivot) { scene.remove(asm.pivot); asm.pivot = null; }
    asm.dragSnap = null;
    list.forEach((id, i) => {
      const w = asm.wrappers.get(id);
      const b = new THREE.BoxHelper(w, i === 0 ? 0xff8997 : 0x7fd4ff);
      scene.add(b);
      asm.boxes.push(b);
    });
    if (list.length >= 1) {
      asm.pivot = new THREE.Group();
      scene.add(asm.pivot);
      centerPivot();
    }
    const g = (onTransform || onTransformMany || asm.gizmo) ? ensureGizmo() : null;
    if (g && !asm.ghost && !asm.marker) {
      if (list.length >= 1 && !texDrag) { g.attach(asm.pivot); g.setMode(mode); }
      else g.detach();
    }
    requestRender();
  }
  function setGizmoMode(mode) { asm?.gizmo?.setMode(mode); requestRender(); }

  /** Tourne ou redimensionne un placement sur place (son centre géométrique reste fixe dans l'espace). */
  function setPlacementInPlace(pid, patch) {
    if (!asm || !L) return null;
    const w = asm.wrappers.get(pid);
    if (!w) return null;
    const { THREE } = L;
    const d = Math.PI / 180, rad2deg = 180 / Math.PI, r = (v) => Math.round(v * 1000) / 1000;
    const lc = w.userData.localCenter || new THREE.Vector3();
    w.updateMatrixWorld(true);
    const cBefore = lc.clone().applyMatrix4(w.matrixWorld);
    if (patch.rotation) w.rotation.set(patch.rotation[0] * d, patch.rotation[1] * d, patch.rotation[2] * d, "XYZ");
    if (patch.echelle) w.scale.set(...patch.echelle);
    w.updateMatrixWorld(true);
    const cAfter = lc.clone().applyMatrix4(w.matrixWorld);
    w.position.add(cBefore.sub(cAfter));
    w.updateMatrixWorld(true);
    for (const b of asm.boxes) b.update();
    if (asm.pivot && !asm.dragSnap) centerPivot();
    requestRender();
    return {
      position: w.position.toArray().map(r),
      rotation: [w.rotation.x * rad2deg, w.rotation.y * rad2deg, w.rotation.z * rad2deg].map((v) => Math.round(v * 10) / 10),
      echelle: w.scale.toArray().map(r),
    };
  }

  function placementBounds(pid) {
    if (!asm || !L) return null;
    const w = asm.wrappers.get(pid);
    if (!w) return null;
    const { THREE } = L;
    w.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(w);
    if (box.isEmpty()) return null;
    const r = (v) => Math.round(v * 1000) / 1000;
    const c = box.getCenter(new THREE.Vector3());
    return { center: c.toArray().map(r), min: box.min.toArray().map(r), max: box.max.toArray().map(r) };
  }

  function buildGhostGeometry(spec) {
    const { THREE } = L;
    const p = spec.params || {};
    const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
    const nneg = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
    const segs = Math.max(6, Math.min(96, Math.round(Number(p.segs) || 24)));
    switch (spec.forme) {
      case "box": return new THREE.BoxGeometry(num(p.lx, 1), num(p.ly, 1), num(p.lz, 1));
      case "cyl": return new THREE.CylinderGeometry(num(p.r, 0.5), num(p.r, 0.5), num(p.h, 1), segs);
      case "sphere": return new THREE.SphereGeometry(num(p.r, 0.5), segs, Math.max(6, Math.round(segs / 2)));
      case "cone": return new THREE.CylinderGeometry(nneg(p.r1, 0.1), nneg(p.r0, 0.6), num(p.h, 1), segs);
      case "torus": {
        const R = num(p.R, 0.8), r = Math.min(R * 0.95, num(p.r, 0.25));
        const g = new THREE.TorusGeometry(R, r, Math.max(8, Math.round(segs * 0.67)), segs);
        g.rotateX(-Math.PI / 2);
        return g;
      }
      case "pipe": {
        const ro = num(p.ro, 0.6), ri = Math.min(ro * 0.95, num(p.ri, 0.35)), hh = num(p.h, 1) / 2;
        const pts = [new THREE.Vector2(ri, -hh), new THREE.Vector2(ro, -hh), new THREE.Vector2(ro, hh), new THREE.Vector2(ri, hh), new THREE.Vector2(ri, -hh)];
        return new THREE.LatheGeometry(pts, segs);
      }
      default: return new THREE.BoxGeometry(1, 1, 1);
    }
  }

  function applyGhostStyle(spec) {
    if (!asm?.ghost || !L) return;
    const { THREE } = L;
    const hexCol = spec.mode === "ajouter" ? 0x22c55e : spec.mode === "supprimer" ? 0xef4444 : new THREE.Color(spec.couleur || "#7fd4ff").getHex();
    const mesh = asm.ghost.userData.mesh;
    const edges = asm.ghost.userData.edges;
    mesh.material.color.setHex(hexCol);
    edges.material.color.setHex(hexCol);
    const sig = JSON.stringify([spec.forme, spec.params]);
    if (asm.ghost.userData.geomSig !== sig) {
      const geo = buildGhostGeometry(spec);
      mesh.geometry.dispose();
      mesh.geometry = geo;
      edges.geometry.dispose();
      edges.geometry = new THREE.EdgesGeometry(geo, 22);
      asm.ghost.userData.geomSig = sig;
    }
  }

  /** Affiche une forme simple translucide manipulable au gizmo (ajout, soustraction ou nouvelle pièce). */
  function setShapeGhost(spec, mode = "translate", onChange = null) {
    if (!asm || !L) return;
    const { THREE } = L;
    if (!asm.ghost) {
      const geo = buildGhostGeometry(spec);
      const mat = new THREE.MeshStandardMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.42, roughness: 0.45, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 22), new THREE.LineBasicMaterial({ color: 0x7fd4ff }));
      const group = new THREE.Group();
      group.add(mesh, edges);
      group.userData = { mesh, edges, geomSig: JSON.stringify([spec.forme, spec.params]) };
      scene.add(group);
      asm.ghost = group;
    }
    asm.onGhostChange = onChange;
    applyGhostStyle(spec);
    placeWrapper(asm.ghost, { position: spec.position || [0, 0, 0], rotation: spec.rotation || [0, 0, 0], echelle: spec.echelle || [1, 1, 1] });
    const g = ensureGizmo();
    if (g && !texDrag) { g.attach(asm.ghost); g.setMode(mode); }
    requestRender();
  }

  function updateShapeGhost(spec, mode) {
    if (!asm?.ghost || !L) return;
    applyGhostStyle(spec);
    if (!asm.gizmo?.dragging) placeWrapper(asm.ghost, { position: spec.position || [0, 0, 0], rotation: spec.rotation || [0, 0, 0], echelle: spec.echelle || [1, 1, 1] });
    if (mode && asm.gizmo) asm.gizmo.setMode(mode);
    requestRender();
  }

  function clearShapeGhost() {
    if (!asm?.ghost) return;
    if (asm.gizmo && asm.gizmo.object === asm.ghost) asm.gizmo.detach();
    scene.remove(asm.ghost);
    disposeObject(asm.ghost);
    asm.ghost = null;
    asm.onGhostChange = null;
    if (asm.sels.length) select(asm.sels, asm.gizmo?.mode ?? "translate");
    requestRender();
  }

  function selectionCenter(ids) {
    if (!asm || !L) return [0, 0, 0];
    const { THREE } = L;
    const box = new THREE.Box3();
    const list = (ids?.length ? ids : [...asm.wrappers.keys()]).map((id) => asm.wrappers.get(id)).filter(Boolean);
    for (const w of list) box.expandByObject(w);
    if (box.isEmpty()) return [0, 0, 0];
    const c = box.getCenter(new THREE.Vector3());
    return [c.x, c.y, c.z].map((v) => Math.round(v * 100) / 100);
  }

  function makeCrosshair(hexColor, size = 0.22) {
    const { THREE } = L;
    const g = new THREE.Group();
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(size * 0.24, 14, 10),
      new THREE.MeshBasicMaterial({ color: hexColor, depthTest: false, transparent: true, opacity: 0.92 }),
    );
    sphere.renderOrder = 999;
    const pts = [
      new THREE.Vector3(-size, 0, 0), new THREE.Vector3(size, 0, 0),
      new THREE.Vector3(0, -size, 0), new THREE.Vector3(0, size, 0),
      new THREE.Vector3(0, 0, -size), new THREE.Vector3(0, 0, size),
    ];
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: hexColor, depthTest: false, transparent: true, opacity: 0.92 }),
    );
    lines.renderOrder = 999;
    g.add(sphere, lines);
    return g;
  }

  /** Déplace au gizmo un marqueur 3D ponctuel (pivot d'animation ou point d'attache). */
  function setMarkerGizmo(spec, onMove = null) {
    if (!asm || !L) return;
    if (!spec) {
      if (asm.marker) {
        if (asm.gizmo?.object === asm.marker) asm.gizmo.detach();
        scene.remove(asm.marker);
        disposeObject(asm.marker);
        asm.marker = null;
        asm.onMarkerMove = null;
      }
      if (!asm.ghost && asm.sels.length) select(asm.sels, asm.gizmo?.mode ?? "translate");
      requestRender();
      return;
    }
    if (!asm.marker) {
      asm.marker = makeCrosshair(spec.color ?? 0xffd166, 0.28);
      scene.add(asm.marker);
    }
    asm.onMarkerMove = onMove;
    const pos = spec.position || [0, 0, 0];
    if (!asm.gizmo?.dragging) asm.marker.position.set(pos[0], pos[1], pos[2]);
    const g = ensureGizmo();
    if (g && !texDrag && !asm.ghost) { g.attach(asm.marker); g.setMode("translate"); }
    requestRender();
  }

  /** Affiche les points d'attache (sockets) sur l'assemblage. */
  function setAttachmentMarkers(points, activeId = null) {
    if (!asm || !L) return;
    for (const m of asm.ptMarkers) { scene.remove(m); disposeObject(m); }
    asm.ptMarkers = [];
    for (const pt of points ?? []) {
      const m = makeCrosshair(pt.id === activeId ? 0xff8997 : 0x7fd4ff, pt.id === activeId ? 0.2 : 0.14);
      m.position.set(...(pt.position || [0, 0, 0]));
      m.userData.pt = pt;
      scene.add(m);
      asm.ptMarkers.push(m);
    }
    requestRender();
  }

  function evalEasingJS(u, easing) {
    const t = Math.max(0, Math.min(1, u));
    if (easing === "linear") return t;
    if (easing === "ease_in") return t * t;
    if (easing === "ease_out") return 1 - (1 - t) * (1 - t);
    return t * t * (3 - 2 * t);
  }

  function evalTrackAtJS(track, u, easing) {
    const cles = [...(track.cles ?? [])].sort((a, b) => a.t - b.t);
    if (!cles.length) return { position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1], visible: true };
    const c = Math.max(0, Math.min(1, u));
    let a = cles[0], b = cles[cles.length - 1];
    if (c <= a.t) b = a;
    else if (c >= b.t) a = b;
    else {
      for (let i = 0; i < cles.length - 1; i++) {
        if (c >= cles[i].t && c <= cles[i + 1].t) { a = cles[i]; b = cles[i + 1]; break; }
      }
    }
    const span = b.t - a.t;
    const k = evalEasingJS(span > 1e-6 ? (c - a.t) / span : 0, easing);
    const lerp3 = (v0, v1, def) => {
      const p0 = v0 ?? def, p1 = v1 ?? def;
      return [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k, p0[2] + (p1[2] - p0[2]) * k];
    };
    const visible =
      a.visible === false && b.visible === false ? false
        : a.visible === false && c <= a.t + 0.001 ? false
          : b.visible === false && c >= b.t - 0.001 ? false
            : true;
    return {
      position: lerp3(a.position, b.position, [0, 0, 0]),
      rotation: lerp3(a.rotation, b.rotation, [0, 0, 0]),
      echelle: lerp3(a.echelle, b.echelle, [1, 1, 1]),
      visible,
    };
  }

  /** Applique en direct la pose d'animation au temps `timeSec` sans modifier les placements au repos. */
  function setAnimationPose(clip, timeSec, restPlacements) {
    if (!asm || !L) return;
    const { THREE } = L;
    asm.animTime = timeSec;
    const restMap = new Map();
    for (const p of restPlacements ?? []) {
      restMap.set(p.id, p);
      const w = asm.wrappers.get(p.id);
      if (w) { placeWrapper(w, p); w.visible = true; w.updateMatrixWorld(true); }
    }
    const dur = Math.max(0.05, Number(clip?.duree) || 1);
    const u = clip?.mode === "ping_pong"
      ? (timeSec <= dur ? timeSec / dur : Math.max(0, 2 - timeSec / dur))
      : Math.max(0, Math.min(1, timeSec / dur));
    const d = Math.PI / 180;
    const deltas = new Map();
    for (const tr of clip?.pistes ?? []) {
      const w = asm.wrappers.get(tr.cible);
      if (!w) continue;
      const pv = tr.pivot?.length === 3 ? tr.pivot : (w.userData.localCenter ? w.userData.localCenter.clone().applyMatrix4(w.matrixWorld).toArray() : [0, 0, 0]);
      const pose = evalTrackAtJS(tr, u, clip.lissage || "smooth");
      const mP = new THREE.Matrix4().makeTranslation(pv[0] + pose.position[0], pv[1] + pose.position[1], pv[2] + pose.position[2]);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.rotation[0] * d, pose.rotation[1] * d, pose.rotation[2] * d, "XYZ"));
      const mRS = new THREE.Matrix4().compose(new THREE.Vector3(), q, new THREE.Vector3(...pose.echelle));
      const mInvP = new THREE.Matrix4().makeTranslation(-pv[0], -pv[1], -pv[2]);
      const mAnim = new THREE.Matrix4().multiplyMatrices(mP, mRS).multiply(mInvP);
      deltas.set(tr.cible, mAnim);
      const mFinal = new THREE.Matrix4().multiplyMatrices(mAnim, w.matrixWorld);
      const pos = new THREE.Vector3(), qOut = new THREE.Quaternion(), scl = new THREE.Vector3();
      mFinal.decompose(pos, qOut, scl);
      w.position.copy(pos);
      w.rotation.setFromQuaternion(qOut, "XYZ");
      w.scale.copy(scl);
      w.visible = pose.visible;
      w.updateMatrixWorld(true);
    }
    for (const m of asm.ptMarkers) {
      const pt = m.userData.pt;
      if (!pt) continue;
      const base = new THREE.Vector3(...(pt.position || [0, 0, 0]));
      const mAnim = pt.parent ? deltas.get(pt.parent) : null;
      if (mAnim) base.applyMatrix4(mAnim);
      m.position.copy(base);
    }
    for (const b of asm.boxes) b.update();
    requestRender();
  }

  function clearAnimationPose(restPlacements) {
    if (!asm || !L) return;
    asm.animTime = null;
    for (const p of restPlacements ?? []) {
      const w = asm.wrappers.get(p.id);
      if (w) { placeWrapper(w, p); w.visible = true; w.updateMatrixWorld(true); }
    }
    for (const m of asm.ptMarkers) {
      const pt = m.userData.pt;
      if (pt) m.position.set(...(pt.position || [0, 0, 0]));
    }
    for (const b of asm.boxes) b.update();
    if (asm.pivot && !asm.dragSnap) centerPivot();
    requestRender();
  }

  function clearAssembly() {
    if (!asm) return;
    if (asm.gizmo) { asm.gizmo.detach(); scene.remove(asm.gizmo.getHelper()); asm.gizmo.dispose(); }
    for (const b of asm.boxes) { scene.remove(b); b.geometry.dispose(); b.material.dispose(); }
    if (asm.pivot) scene.remove(asm.pivot);
    if (asm.ghost) { scene.remove(asm.ghost); disposeObject(asm.ghost); }
    if (asm.marker) { scene.remove(asm.marker); disposeObject(asm.marker); }
    for (const m of asm.ptMarkers ?? []) { scene.remove(m); disposeObject(m); }
    asm = null;
  }

  /** Ce qui est sous le point (coordonnées écran) : { placement, piece, materiau, key, hit } ou null. */
  function pick(clientX, clientY) {
    if (!asm || !model || !L) return null;
    const { THREE } = L;
    const r = renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObject(model, true)[0];
    if (!hit) return null;
    let o = hit.object;
    while (o && !o.userData.placement) o = o.parent;
    if (!o) return null;
    const m = Array.isArray(hit.object.material) ? hit.object.material[hit.face?.materialIndex ?? 0] : hit.object.material;
    const materiau = m?.name ?? null;
    return { placement: o.userData.placement, piece: o.userData.piece, materiau, key: `${o.userData.piece}/${materiau}`, hit };
  }

  // Mode « glisser la texture » : { keys: Set("piece/materiau"), get() → réglages, onEdit(partiel, fini) }.
  let texDrag = null, texGrab = null;
  function setTextureDrag(opts) {
    texDrag = opts;
    texGrab = null;
    if (controls) { controls.enableZoom = !opts; controls.enabled = true; }
    if (opts && asm?.gizmo) asm.gizmo.detach();
    else if (!opts && asm?.marker && asm.gizmo) { asm.gizmo.attach(asm.marker); asm.gizmo.setMode("translate"); }
    else if (!opts && asm?.ghost && asm.gizmo) asm.gizmo.attach(asm.ghost);
    else if (!opts && asm?.sels?.length) select(asm.sels, asm.gizmo?.mode ?? "translate");
    host.style.cursor = opts ? "grab" : "";
    requestRender();
  }
  /** Partie linéaire du placement de texture (taille, angle) : uv' = L·uv + décalage. */
  const linear = (r) => {
    const k = 1 / (r.taille > 0 ? r.taille : 1), a = ((r.angle ?? 0) * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    return [k * c, k * sn, -k * sn, k * c];
  };

  let down = null;
  // Phase de capture : avant l'orbite de la caméra (écoutée sur le canevas), pour qu'elle ne démarre pas.
  host.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY };
    if (!texDrag || e.button !== 0) return;
    const p = pick(e.clientX, e.clientY);
    if (!p || !texDrag.keys.has(p.key) || !p.hit.uv) return;
    // On attrape la texture au point touché : ce point la suit sous le pointeur.
    e.stopPropagation();
    controls.enabled = false;
    host.setPointerCapture(e.pointerId);
    host.style.cursor = "grabbing";
    const r = texDrag.get();
    texGrab = { object: p.hit.object, uv0: p.hit.uv.clone(), off0: [...(r.decalage ?? [0, 0])], r };
  }, true);
  host.addEventListener("pointermove", (e) => {
    if (!texGrab || !texDrag) return;
    const p = pick(e.clientX, e.clientY);
    if (!p || p.hit.object !== texGrab.object || !p.hit.uv) return; // hors de l'élément attrapé : on attend
    const [a, b, c, d] = linear(texGrab.r);
    const du = texGrab.uv0.x - p.hit.uv.x, dv = texGrab.uv0.y - p.hit.uv.y;
    const off = [texGrab.off0[0] + a * du + b * dv, texGrab.off0[1] + c * du + d * dv].map((x) => Math.round((((x % 1) + 1) % 1) * 10000) / 10000);
    texDrag.onEdit({ decalage: off }, false);
  });
  const endGrab = (e) => {
    if (!texGrab) return;
    texGrab = null;
    controls.enabled = true;
    host.style.cursor = texDrag ? "grab" : "";
    try { host.releasePointerCapture(e.pointerId); } catch { /* déjà relâché */ }
    texDrag?.onEdit({}, true);
  };
  host.addEventListener("pointercancel", endGrab);
  host.addEventListener("wheel", (e) => {
    if (!texDrag) return;
    e.preventDefault();
    const r = texDrag.get();
    if (e.shiftKey) texDrag.onEdit({ angle: Math.round(((r.angle ?? 0) + (e.deltaY > 0 ? 5 : -5)) * 10) / 10 }, false);
    else texDrag.onEdit({ taille: Math.max(0.02, Math.round((r.taille ?? 1) * (e.deltaY > 0 ? 1.1 : 1 / 1.1) * 1000) / 1000) }, false);
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(() => texDrag?.onEdit({}, true), 400);
  }, { passive: false });
  let wheelEnd = 0;

  // Clic sans glisser : sélection de la pièce et du matériau touchés.
  host.addEventListener("pointerup", (e) => {
    if (texGrab) { endGrab(e); down = null; return; }
    if (!down || !asm || !onPick || asm.gizmo?.dragging) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 4) return;
    const p = pick(e.clientX, e.clientY);
    onPick(p ? { placement: p.placement, piece: p.piece, materiau: p.materiau } : null, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });
  });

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
    clearAssembly();
    for (const p of texCache.values()) p.then((t) => t.dispose()).catch(() => {});
    controls?.dispose();
    if (model) disposeObject(model);
    if (grid) { grid.geometry.dispose(); grid.material.dispose(); }
    env?.dispose();
    pmrem?.dispose();
    if (renderer) { renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); }
    renderer = scene = camera = controls = model = null;
  }

  const api = {
    el, load, loadTexture, loadAssembly, materialsOf, allMaterials, highlight, pick, setTextureDrag, select, setGizmoMode,
    setPlacementInPlace, placementBounds, setMarkerGizmo, setAttachmentMarkers, setAnimationPose, clearAnimationPose,
    setShapeGhost, updateShapeGhost, clearShapeGhost, selectionCenter, capture, destroy, fit, mode: "3d",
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
