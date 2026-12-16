// Pack d'outils Godot : référence d'API (moteur 4.8 + extensions installées), tests GUT ciblés, captures d'écran
// renvoyées en images au modèle (vision). Activé par `toolpacks.godot` dans usine.yaml.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { defineTool } from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import type { Manifest } from "../manifest.ts";
import { cwdOf } from "../tools.ts";
import { run, tail } from "../util.ts";

interface ClassDoc { name: string; inherits: string; file: string }

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const clean = (s: string) =>
  decode(s).replace(/\[(?:code|b|i|kbd)\]|\[\/(?:code|b|i|kbd)\]/g, "`").replace(/\[(?:method|member|signal|constant|enum|param|annotation) ([^\]]+)\]/g, "`$1`").replace(/\[([A-Z]\w+)\]/g, "$1").replace(/\s+/g, " ").trim();
const firstSentence = (s: string) => {
  const c = clean(s);
  const m = /^(.{20,220}?[.!?])(\s|$)/.exec(c);
  return m ? m[1] : c.slice(0, 220);
};

/** Noms Godot 3 que les modèles écrivent encore, et leur équivalent Godot 4. */
const GODOT3: Record<string, string> = {
  spatial: "Node3D", kinematicbody: "CharacterBody3D", kinematicbody2d: "CharacterBody2D", rigidbody: "RigidBody3D",
  staticbody: "StaticBody3D", area: "Area3D", camera: "Camera3D", meshinstance: "MeshInstance3D", collisionshape: "CollisionShape3D",
  directionallight: "DirectionalLight3D", omnilight: "OmniLight3D", spotlight: "SpotLight3D", particles: "GPUParticles3D",
  cpuparticles: "CPUParticles3D", position3d: "Marker3D", raycast: "RayCast3D", visibilitynotifier: "VisibleOnScreenNotifier3D",
  spatialmaterial: "StandardMaterial3D", poolvector3array: "PackedVector3Array", poolintarray: "PackedInt32Array",
  poolrealarray: "PackedFloat32Array", poolstringarray: "PackedStringArray", poolbytearray: "PackedByteArray",
  poolcolorarray: "PackedColorArray", poolvector2array: "PackedVector2Array", quat: "Quaternion", transform: "Transform3D",
  opensimplexnoise: "FastNoiseLite", navigation: "NavigationRegion3D", tween: "Tween (créé par create_tween())",
  deg2rad: "deg_to_rad", rad2deg: "rad_to_deg", rand_range: "randf_range", stepify: "snappedf", lerp_angle: "lerp_angle",
  instance: "instantiate", yield: "await", translation: "position", get_world: "get_world_3d",
  linear_interpolate: "lerp", is_network_master: "is_multiplayer_authority", funcref: "Callable",
};

export class GodotApi {
  private index = new Map<string, ClassDoc>();

  constructor(dir: string) {
    const walk = (d: string) => {
      if (!existsSync(d)) return;
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name.endsWith(".xml")) {
          const head = readFileSync(p, "utf8").slice(0, 600);
          const cls = /<class name="([^"]+)"(?:\s+inherits="([^"]*)")?/.exec(head);
          if (cls) this.index.set(cls[1].toLowerCase(), { name: cls[1], inherits: cls[2] ?? "", file: p });
        }
      }
    };
    walk(dir);
  }

  private cache = new Map<string, string>();
  private read(file: string) {
    let x = this.cache.get(file);
    if (x === undefined) this.cache.set(file, (x = readFileSync(file, "utf8")));
    return x;
  }

  get size() {
    return this.index.size;
  }

  /** Classe complète ou filtrée par membre ; sans classe : recherche d'un membre dans toutes les classes. */
  lookup(className: string | undefined, member: string | undefined, prefer?: string): string {
    if (!className) {
      if (!member) return "Donne `classe`, ou `membre` pour chercher dans toutes les classes.";
      const key = member.replace(/[^\w]/g, "").toLowerCase();
      const re = new RegExp(`<(method|member|signal|constant) name="([^"]*${key}[^"]*)"`, "gi");
      const scored: { text: string; score: number }[] = [];
      for (const c of this.index.values()) {
        const xml = this.read(c.file);
        for (const m of xml.matchAll(re)) {
          const exact = m[2].toLowerCase() === key ? 0 : 2;
          const related = prefer && c.name.slice(0, 5).toLowerCase() === prefer.slice(0, 5).toLowerCase() ? 0 : 1;
          scored.push({ text: `${c.name}.${m[2]} (${m[1]})`, score: exact + related });
        }
      }
      const hits = scored.sort((a, b) => a.score - b.score).map((h) => h.text);
      const g3 = GODOT3[member.toLowerCase()];
      if (g3 && !hits.length) return `« ${member} » est un nom Godot 3. En Godot 4 : ${g3}.`;
      return hits.length ? `Membres trouvés :\n${hits.slice(0, 60).join("\n")}` : `Aucun membre ne contient « ${member} ».`;
    }
    const c = this.index.get(className.toLowerCase());
    if (!c && GODOT3[className.toLowerCase()]) return `« ${className} » est un nom Godot 3. En Godot 4 : ${GODOT3[className.toLowerCase()]}. Interroge cette classe.`;
    if (!c) {
      const near = [...this.index.values()]
        .map((x) => x.name)
        .filter((n) => n.toLowerCase().includes(className.toLowerCase().slice(0, 5)))
        .slice(0, 15);
      return `Classe « ${className} » introuvable dans Godot 4.8 ni dans les extensions installées.${near.length ? ` Proches : ${near.join(", ")}` : ""}\nAttention aux noms Godot 3 (Spatial→Node3D, KinematicBody→CharacterBody3D…).`;
    }
    const xml = this.read(c.file);
    const want = member?.toLowerCase();
    const lines: string[] = [`${c.name}${c.inherits ? ` (hérite de ${c.inherits})` : ""} — ${firstSentence(/<brief_description>([\s\S]*?)<\/brief_description>/.exec(xml)?.[1] ?? "")}`];
    const pick = (name: string) => !want || name.toLowerCase().includes(want);

    const methods = [...xml.matchAll(/<method name="([^"]+)"(?: qualifiers="([^"]*)")?>([\s\S]*?)<\/method>/g)].filter((m) => pick(m[1]));
    if (methods.length) {
      lines.push("", "Méthodes :");
      for (const m of methods.slice(0, want ? 30 : 120)) {
        const ret = /<return type="([^"]+)"/.exec(m[3])?.[1] ?? "void";
        const params = [...m[3].matchAll(/<param index="\d+" name="([^"]+)" type="([^"]+)"(?: enum="([^"]+)")?(?: default="([^"]*)")?/g)]
          .map((p) => `${p[1]}: ${p[3] ?? p[2]}${p[4] !== undefined ? ` = ${decode(p[4])}` : ""}`)
          .join(", ");
        const desc = want ? ` — ${firstSentence(/<description>([\s\S]*?)<\/description>/.exec(m[3])?.[1] ?? "")}` : "";
        lines.push(`  ${m[1]}(${params}) -> ${ret}${m[2] ? ` [${m[2]}]` : ""}${desc}`);
      }
    }
    const members = [...xml.matchAll(/<member name="([^"]+)" type="([^"]+)"([^>]*)>([\s\S]*?)<\/member>/g)].filter((m) => pick(m[1]));
    if (members.length) {
      lines.push("", "Propriétés :");
      for (const m of members.slice(0, want ? 30 : 120)) {
        const def = /default="([^"]*)"/.exec(m[3])?.[1];
        const en = /enum="([^"]*)"/.exec(m[3])?.[1];
        lines.push(`  ${m[1]}: ${en ?? m[2]}${def !== undefined ? ` = ${decode(def)}` : ""}${want ? ` — ${firstSentence(m[4])}` : ""}`);
      }
    }
    const signals = [...xml.matchAll(/<signal name="([^"]+)">([\s\S]*?)<\/signal>/g)].filter((m) => pick(m[1]));
    if (signals.length) {
      lines.push("", "Signaux :");
      for (const s of signals) {
        const params = [...s[2].matchAll(/<param index="\d+" name="([^"]+)" type="([^"]+)"/g)].map((p) => `${p[1]}: ${p[2]}`).join(", ");
        lines.push(`  ${s[1]}(${params})`);
      }
    }
    const constants = [...xml.matchAll(/<constant name="([^"]+)" value="([^"]*)"(?: enum="([^"]+)")?/g)].filter((m) => pick(m[1]));
    if (constants.length) {
      lines.push("", "Constantes :");
      for (const k of constants.slice(0, want ? 40 : 150)) lines.push(`  ${k[3] ? `${k[3]}.` : ""}${k[1]} = ${k[2]}`);
    }
    if (lines.length === 1 && want) {
      // Pas ici : on remonte les classes parentes, puis on cherche ailleurs.
      for (let p = this.index.get(c.inherits.toLowerCase()); p; p = this.index.get(p.inherits.toLowerCase())) {
        const found = this.lookup(p.name, member);
        if (!found.includes("ne contient")) return `${c.name} hérite ce membre de ${p.name} :\n${found}`;
      }
      const elsewhere = this.lookup(undefined, member, c.name);
      const g3 = GODOT3[want];
      lines.push(
        `Aucun membre de ${c.name} (ni de ses parents) ne contient « ${member} ».` +
          (g3 ? ` C'est un nom Godot 3 ; en Godot 4 : ${g3}.` : "") +
          (elsewhere.startsWith("Membres trouvés") ? `\nIl existe ailleurs :\n${elsewhere.split("\n").slice(1, 16).join("\n")}` : ""),
      );
    } else if (lines.length === 1) lines.push("(classe sans membres propres)");
    if (!want && c.inherits) lines.push("", `Membres hérités : interroge ${c.inherits}.`);
    return lines.join("\n");
  }
}

export function godotTools(m: Manifest) {
  const cfg = m.toolpacks.godot ?? {};
  const api = new GodotApi(resolve(m.root, cfg.api_docs ?? ".cache/godot-api"));

  const godotApi = defineTool({
    name: "godot_api",
    description:
      "Référence officielle de Godot 4.8 ET des extensions installées (Voxel Tools, LimboAI, Terrain3D, Effekseer, GUT). Utilise-la AVANT d'appeler une méthode dont tu n'es pas sûr : signatures exactes, propriétés, signaux, constantes.",
    parameters: obj({
      classe: opt(str({ description: "Nom exact de la classe, ex. VoxelLodTerrain, RigidBody3D, BTPlayer" })),
      membre: opt(str({ description: "Filtre : une partie du nom de méthode/propriété/signal/constante" })),
    }),
    replay: "safe",
    execute: async (a) => ({ output: [{ type: "text", text: api.lookup(a.classe, a.membre) }] }),
  });

  const godotTest = defineTool({
    name: "godot_test",
    description: "Lance les tests GUT, tous ou un seul fichier (plus rapide que run_check pendant que tu itères).",
    parameters: obj({ fichier: opt(str({ description: "ex. res://tests/unit/test_flight.gd" })) }),
    execute: async (a, toolApi, context) => {
      const cwd = await cwdOf(toolApi, context);
      const r = await run(`${cfg.test ?? "tools/test.sh"} ${a.fichier ? JSON.stringify(a.fichier) : ""}`, { cwd, timeoutMs: 300_000 });
      return { output: [{ type: "text", text: `${r.code === 0 ? "OK" : `ÉCHEC (code ${r.code})`}\n${tail(r.out, 60)}` }], isError: r.code !== 0 };
    },
  });

  const godotScreenshot = defineTool({
    name: "godot_screenshot",
    description:
      "Joue un scénario de capture (fichier JSON de game/scenarios/) et te MONTRE les images obtenues. Sert à vérifier un rendu, une interface, une position.",
    parameters: obj({ scenario: str({ description: "ex. game/scenarios/planete-espace.json" }) }),
    execute: async (a, toolApi, context) => {
      const cwd = await cwdOf(toolApi, context);
      const outDir = resolve(cwd, ".cache/shots/agent");
      const r = await run(`${cfg.screens ?? "tools/screens.sh"} --out ${JSON.stringify(outDir)} ${JSON.stringify(a.scenario)}`, { cwd, timeoutMs: 600_000 });
      const pngs = existsSync(outDir) ? readdirSync(outDir).filter((f) => f.endsWith(".png")).map((f) => join(outDir, f)) : [];
      const fresh = pngs.filter((p) => statSync(p).mtimeMs > Date.now() - r.durationMs - 5000).slice(0, 4);
      const output: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[] = [
        { type: "text", text: `${r.code === 0 ? "Captures" : `Scénario en échec (code ${r.code})`} :\n${tail(r.out, 25)}` },
      ];
      for (const p of fresh) {
        output.push({ type: "text", text: basename(p) });
        output.push({ type: "image", data: readFileSync(p).toString("base64"), mimeType: "image/png" });
      }
      return { output, isError: r.code !== 0 };
    },
  });

  const godotAsset = defineTool({
    name: "godot_asset",
    description:
      "Construit un modèle 3D : script sculta (.sculta) → .glb optimisé (gltfpack) dans game/assets/models/, et te MONTRE l'aperçu sous 4 angles. Les erreurs du script sculta te reviennent avec leur ligne.",
    parameters: obj({
      source: str({ description: "ex. game/assets/sculta/vaisseau.sculta" }),
      nom: opt(str({ description: "Nom du .glb produit (défaut : nom du fichier source)" })),
    }),
    execute: async (a, toolApi, context) => {
      const cwd = await cwdOf(toolApi, context);
      const name = a.nom ?? basename(a.source).replace(/\.sculta$/, "");
      const r = await run(`${cfg.asset ?? "tools/asset.sh"} ${JSON.stringify(a.source)} ${JSON.stringify(name)}`, { cwd, timeoutMs: 300_000 });
      const preview = resolve(cwd, ".cache/assets", `${name}.png`);
      const output: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[] = [
        { type: "text", text: `${r.code === 0 ? "Modèle construit" : `ÉCHEC (code ${r.code})`} :\n${tail(r.out, 40)}` },
      ];
      if (r.code === 0 && existsSync(preview)) output.push({ type: "image", data: readFileSync(preview).toString("base64"), mimeType: "image/png" });
      return { output, isError: r.code !== 0 };
    },
  });

  return { api, tools: [godotApi, godotTest, godotScreenshot, godotAsset] };
}
