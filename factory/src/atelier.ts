// Atelier d'assets : une conversation avec un agent « asset » par asset à créer ou à modifier. L'humain discute (texte,
// images), l'agent propose des versions (modèle, texture, effet…) que l'interface montre en 3D ; quand l'humain valide
// une version, elle est commitée dans assets_utilisateur/atelier/ et un ticket l'intègre au jeu.
// Un asset fait de plusieurs pièces (coque, ailes, propulseurs, train…) : chaque version appartient à une pièce, et
// l'assemblage (placements + réglages de matière/texture par pièce) est tenu par le code, modifiable par l'humain
// (interface) comme par l'agent (outil assembler). Le code le fusionne en un seul .glb (gltf.ts) rendu par Godot.
import { defineDoc, defineTool } from "@earendil-works/pi-durable";
import { arr, bool, num, obj, opt, str } from "@earendil-works/pi-schema";
import type { Context } from "@earendil-works/chord/context";
import type { ToolExecutionApi } from "@earendil-works/pi-durable";
import type {
  AnimationClip, AnimEasing, AnimKeyframe, AnimMode, AnimTrack, PointAttache, Reglage, Vec3,
} from "./gltf.ts";
export type { AnimationClip, AnimEasing, AnimKeyframe, AnimMode, AnimTrack, PointAttache };

const checkpointWhen = (_v: unknown, _o: readonly unknown[], info: { deltasSinceBase?: number }) => (info.deltasSinceBase ?? 0) >= 20;

export type AtelierVersion = {
  n: number;                    // numéro unique dans l'atelier (toutes pièces confondues)
  piece?: string;               // pièce de l'asset (absent : « principal », ateliers d'avant les pièces)
  fichier: string;              // copie figée de la version, relative au dépôt (.usine/atelier/<id>/v<n>/…)
  source: string | null;        // source éventuelle (.sculta, .efkproj…), copie figée
  apercu: string | null;        // image d'aperçu (PNG), copie figée
  note: string;
  at: number;
};

/** Pièce d'une version (les anciennes versions n'en ont pas). */
export const PRINCIPAL = "principal";
export const pieceOf = (v: AtelierVersion) => v.piece ?? PRINCIPAL;

export type Placement = { id: string; piece: string; position: Vec3; rotation: Vec3; echelle: Vec3 };

export type Assemblage = {
  rev: number;
  placements: Placement[];             // une pièce peut être placée plusieurs fois (paire d'ailes : échelle x = -1)
  versions: Record<string, number>;    // version retenue par pièce (absente : la plus récente)
  materiaux: Record<string, Reglage>;  // « piece/materiau » → réglages (texture : copie figée dans .usine/atelier/<id>/)
  fichier: string | null;              // .glb fusionné de la révision courante (pour /api/files)
  apercu: string | null;               // rendu Godot (planche 4 vues) de la dernière révision rendue
  apercuRev: number;                   // révision rendue par `apercu`
  parHumain: boolean;                  // dernière modification faite par l'humain, pas encore signalée à l'agent
  boite?: { min: Vec3; max: Vec3 };    // boîte englobante de l'assemblage (projection des références, mêmes UV dans l'interface)
  colonnes?: Record<string, number[]>; // étendues verticales du modèle assemblé par colonne de chaque vue (calage de la projection)
  animations?: AnimationClip[];        // animations génériques exportées dans le .glb (AnimationPlayer Godot)
  points?: PointAttache[];             // points d'attache / sockets nommés dans le .glb
};

export type Atelier = {
  id: string;                   // A-1, A-2…
  titre: string;
  description: string;
  kind: string;                 // modele, texture, materiau, effet, son…
  cible: string | null;         // asset existant à modifier (chemin du dépôt), sinon nouvel asset
  usage: string;                // où et comment il sert dans le jeu (pour le ticket d'intégration)
  statut: "preparation" | "en_cours" | "valide" | "abandonne";
  conversationId: number;
  worktree: string;
  versions: AtelierVersion[];
  assemblage?: Assemblage;      // présent dès que l'asset a plusieurs pièces ou un réglage de matière
  images?: string[];            // images envoyées par l'humain dans la discussion (références, textures), dans l'ordre
  imagesAnnoncees?: number;     // combien de ces images l'agent sait trouver dans son dossier (.cache/references/)
  references?: { vue: string; image: string }[];  // vues de référence figées (.usine/atelier/<id>/references/) pour comparer_reference
  longueur?: number;            // longueur réelle de l'objet (m), échelle des mesures des références
  projection?: { texture: string; vues: Record<string, number[]>; colonnes?: Record<string, number[]> };  // planche des vues recadrées (matériaux « projection »)
  contours?: string;            // contours des silhouettes (JSON, repère sculta) : base de generer_piece
  comparaison?: { cible: string; vues: { vue: string; iou: number }[]; moyenne: number; at: number };  // dernière comparaison
  ticketId: string | null;      // ticket d'intégration créé à la validation
  createdAt: number;
  updatedAt: number;
};

export const AtelierDoc = defineDoc<{ items: Record<string, Atelier>; next: number }>({
  kind: "usine.ateliers",
  version: 1,
  scope: "session",
  checkpointWhen,
  initial: () => ({ items: {}, next: 1 }),
});

export type ProposeArgs = { fichier: string; piece?: string; source?: string; apercu?: string; note: string; pieces_separees?: boolean; continuer?: boolean };
export type PlacementArgs = { piece: string; position?: number[]; rotation?: number[]; echelle?: number[] };
export type MateriauArgs = { piece: string; materiau: string; couleur?: string; metal?: number; rugosite?: number; emission?: string; texture?: string; taille?: number; decalage?: number[]; angle?: number; projection?: boolean; effacer?: boolean };
export type AssembleArgs = {
  placements?: PlacementArgs[];
  materiaux?: MateriauArgs[];
  versions?: { piece: string; version: number }[];
  animations?: unknown[];
  points?: unknown[];
};
export type ToolOutput = ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[];

export type ReferencesArgs = { references: { image: string; vue: string }[]; longueur: number };
export type CompareArgs = { fichier?: string };
export type GenererArgs = {
  piece: string; type: "loft" | "revolution" | "plaque" | "bulle"; zone: { x: number[]; y: number[]; z: number[] };
  materiau?: string; couleur?: string; exposant?: number; symetrique?: boolean; lissage?: number; section?: "superellipse" | "face";
  rayon?: "dessus" | "cote" | "moyenne"; centre_z?: number; vue?: "dessus" | "cote"; epaisseur?: number; centre?: number; sommet?: number; sur?: string;
};
export type EbaucherArgs = { remplacer?: boolean };

export interface AtelierHost {
  proposeVersion(conversationId: number, a: ProposeArgs, cwd: string): Promise<string>;
  assembleAtelier(conversationId: number, a: AssembleArgs, cwd: string): Promise<ToolOutput>;
  measureReferences(conversationId: number, a: ReferencesArgs, cwd: string): Promise<ToolOutput>;
  compareReference(conversationId: number, a: CompareArgs, cwd: string): Promise<ToolOutput>;
  generatePiece(conversationId: number, a: GenererArgs, cwd: string): Promise<ToolOutput>;
  ebaucher(conversationId: number, a: EbaucherArgs, cwd: string): Promise<ToolOutput>;
}

const VUE_DESC = "face (de l'avant), arriere, cote_gauche, cote_droit, dessus, dessous";

const text = (t: string) => ({ output: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ output: [{ type: "text" as const, text: t }], isError: true });

export function atelierTools(host: AtelierHost) {
  return [
    defineTool({
      name: "proposer_version",
      description:
        "Montre une version de l'asset à l'humain (visionneuse 3D pour un .glb, image pour une texture). Appelle-le après chaque itération réussie. " +
        "Ton tour s'arrête (sauf continuer=true) : l'humain regarde, commente ou valide.",
      parameters: obj({
        fichier: str({ description: "Le fichier produit, relatif à ton dossier (ex. game/assets/models/caisse.glb)" }),
        piece: opt(str({ description: "Pièce de l'asset dont c'est une version, nom court (ex. coque, aile, propulseur, train_avant) ; omis : « principal »" })),
        source: opt(str({ description: "Sa source si elle existe (ex. game/assets/sculta/caisse.sculta)" })),
        apercu: opt(str({ description: "Image d'aperçu (ex. .cache/assets/caisse.png) ; par défaut celle de godot_asset" })),
        pieces_separees: opt(bool({ description: "true seulement si des pièces doivent vraiment rester détachées (le code refuse sinon les pièces flottantes)" })),
        note: str({ description: "Ce qui a changé dans cette version et ce que tu proposes ensuite, en 2 ou 3 phrases" }),
        continuer: opt(bool({ description: "true : tu enchaînes (autres pièces à faire, assemblage) au lieu d'attendre l'humain ; il voit déjà cette version" })),
      }),
      execute: async (a, api: ToolExecutionApi, context: Context) => {
        const cwd = (await api.agent(context)).cwd ?? process.cwd();
        try {
          const msg = await host.proposeVersion(Number(api.conversationId), a, cwd);
          return a.continuer ? text(msg.replace("Attends son retour.", "Continue (autres pièces, assemblage), puis finis ton tour par un message.")) : { ...text(msg), control: { terminate: true } };
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    defineTool({
      name: "assembler",
      description:
        "Assemble les pièces de l'asset (chacune proposée avec proposer_version et son paramètre piece) et règle leurs matières, " +
        "puis te MONTRE le rendu Godot de l'ensemble (face, côté, dessus, 3/4). Sans paramètre : rend l'assemblage actuel " +
        "(que l'humain a pu modifier dans l'interface). Repère Godot : Y en haut, avant en −Z, mètres, rotations en degrés (ordre XYZ).",
      parameters: obj({
        placements: opt(arr(obj({
          piece: str({ description: "Nom de la pièce" }),
          position: opt(arr(num(), { description: "[x, y, z] en mètres (défaut [0,0,0])" })),
          rotation: opt(arr(num(), { description: "[rx, ry, rz] en degrés (défaut [0,0,0])" })),
          echelle: opt(arr(num(), { description: "[sx, sy, sz] (défaut [1,1,1]) ; sx = -1 : symétrique gauche/droite" })),
        }), { description: "Liste COMPLÈTE des placements (remplace l'actuelle) ; une pièce peut y figurer plusieurs fois (aile droite + aile gauche en miroir)" })),
        materiaux: opt(arr(obj({
          piece: str(), materiau: str({ description: "Nom du matériau dans la pièce (celui de mat(\"…\") du .sculta)" }),
          couleur: opt(str({ description: "#rrggbb" })), metal: opt(num({ description: "0 à 1" })), rugosite: opt(num({ description: "0 à 1" })),
          emission: opt(str({ description: "#rrggbb (#000000 : éteint)" })),
          texture: opt(str({ description: "Image PNG/JPEG de ton dossier (couleur de base, répétée) ; des UV sont générées si la pièce n'en a pas" })),
          taille: opt(num({ description: "Mètres couverts par une répétition de la texture (défaut 1)" })),
          decalage: opt(arr(num(), { description: "[du, dv] : glissement de la texture, en répétitions (0.5 = une demi-case)" })),
          angle: opt(num({ description: "Rotation de la texture, en degrés" })),
          projection: opt(bool({ description: "true : peint ce matériau avec les vues de référence projetées (mesurer_references) : les couleurs et détails des images, chaque face prenant la vue vers laquelle elle est tournée" })),
          effacer: opt(bool({ description: "true : repart du matériau d'origine de la pièce (les autres réglages du même élément s'appliquent ensuite)" })),
        }), { description: "Réglages de matière à changer (les autres sont gardés)" })),
        versions: opt(arr(obj({ piece: str(), version: num() }), { description: "Version à retenir pour une pièce (défaut : sa plus récente)" })),
        animations: opt(arr(obj({
          id: opt(str({ description: "Identifiant court (ex. deployer, tourner)" })),
          nom: str({ description: "Nom du clip d'animation dans Godot (ex. deploiement, rotation)" }),
          mode: opt(str({ description: "une_fois | boucle | ping_pong | bascule | parametre" })),
          duree: opt(num({ description: "Durée en secondes (> 0.05)" })),
          lissage: opt(str({ description: "linear | smooth | ease_in | ease_out" })),
          description: opt(str({ description: "Quand / comment le jeu déclenche cette animation" })),
          pistes: arr(obj({
            cible: str({ description: "ID du placement animé (ex. aile-1, roue-2)" }),
            pivot: opt(arr(num(), { description: "Pivot de rotation/échelle [x, y, z] en mètres (repère assemblage)" })),
            cles: arr(obj({
              t: num({ description: "Instant normalisé 0..1" }),
              position: opt(arr(num(), { description: "Décalage [x, y, z] en mètres depuis le repos" })),
              rotation: opt(arr(num(), { description: "Rotation [rx, ry, rz] en degrés autour du pivot" })),
              echelle: opt(arr(num(), { description: "Échelle relative [sx, sy, sz]" })),
              visible: opt(bool({ description: "false pour masquer la pièce à cet instant" })),
            })),
          })),
        }), { description: "Liste complète des animations intégrées au .glb (remplace les animations existantes)" })),
        points: opt(arr(obj({
          id: str({ description: "Nom du nœud point d'attache dans Godot (ex. buse_1, point_camera)" }),
          parent: opt(str({ description: "ID du placement parent si le point doit suivre son animation" })),
          position: arr(num(), { description: "Position [x, y, z] en mètres (repère assemblage)" }),
          rotation: opt(arr(num(), { description: "Rotation locale [rx, ry, rz] en degrés" })),
          role: opt(str({ description: "Usage libre (effet, lumière, projectile, contact, caméra…)" })),
        }), { description: "Liste complète des points d'attache / sockets nommés dans le .glb" })),
      }),
      execute: async (a, api: ToolExecutionApi, context: Context) => {
        const cwd = (await api.agent(context)).cwd ?? process.cwd();
        try {
          return { output: await host.assembleAtelier(Number(api.conversationId), a, cwd) };
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    defineTool({
      name: "mesurer_references",
      description:
        "Enregistre les images de référence de l'objet (une par vue orthogonale) et les MESURE : silhouette détourée, taille " +
        "et profils en mètres (épaisseur et largeur tranche par tranche), à partir de la longueur réelle de l'objet. " +
        "À faire AVANT de modéliser : tes sections et tes dimensions viennent de ces mesures. Te montre le détourage (vérifie-le). " +
        "Ensuite, comparer_reference (et assembler) compare le modèle à ces références.",
      parameters: obj({
        references: arr(obj({
          image: str({ description: "Image de la vue, relative à ton dossier (ex. .cache/references/vue_cote.png)" }),
          vue: str({ description: `Vue : ${VUE_DESC}` }),
        }), { description: "Une entrée par vue ; au moins le côté et le dessus" }),
        longueur: num({ description: "Longueur réelle de l'objet d'avant en arrière, en mètres (donne l'échelle)" }),
      }),
      execute: async (a, api: ToolExecutionApi, context: Context) => {
        const cwd = (await api.agent(context)).cwd ?? process.cwd();
        try {
          return { output: await host.measureReferences(Number(api.conversationId), a, cwd) };
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    defineTool({
      name: "generer_piece",
      description:
        "Construit une pièce LISSE et propre ajustée aux images de référence (après mesurer_references) : le code lit les " +
        "silhouettes tranche par tranche dans la zone de la pièce et écrit son .sculta. Types : « loft » (coque, verrière, " +
        "nacelle : sections arrondies, largeur de la vue de dessus, haut/bas de la vue de côté), « revolution » (propulseur, " +
        "canon, réservoir : parfaitement rond, axe parallèle à l'avant), « plaque » (aile, dérive : contour exact d'une vue, " +
        "épaisseur donnée), « bulle » (verrière, cockpit, dôme : goutte lisse posée sur zone.z[0], sommet à zone.z[1], " +
        "largeur zone.x, longueur zone.y — forme propre garantie, sans escalier). Zone en repère sculta (X droite, Y avant, Z haut, mètres, centré — celui de silhouettes.sculta et " +
        "du tableau des mesures). Construit le .glb, te MONTRE l'aperçu et le propose comme version de la pièce (place-la à " +
        "[0,0,0] dans assembler). Tu peux ensuite éditer son .sculta (détails) et le reconstruire avec godot_asset.",
      parameters: obj({
        piece: str({ description: "Nom de la pièce (ex. coque, verriere, propulseur, canon, aile, derive)" }),
        type: str({ description: "loft | revolution | plaque | bulle" }),
        zone: obj({
          x: arr(num(), { description: "[xmin, xmax] (pour une pièce d'un seul côté : le côté x > 0 ; placée en miroir ensuite)" }),
          y: arr(num(), { description: "[ymin, ymax] (arrière → avant)" }),
          z: arr(num(), { description: "[zmin, zmax] : exclut ce qui n'est pas la pièce (train dessous, dérive dessus…)" }),
        }),
        materiau: opt(str({ description: "Nom du matériau (zone de couleur), défaut : le nom de la pièce" })),
        couleur: opt(str({ description: "#rrggbb de base (avant projection des images)" })),
        exposant: opt(num({ description: "loft : forme des sections, 2 = ellipse (verrière, nacelle), 2.5-3 = arrondi (coque), 4+ = presque carré" })),
        symetrique: opt(bool({ description: "loft : centré en x = 0 (coque d'un objet symétrique)" })),
        lissage: opt(num({ description: "Passes de lissage des profils (défaut 3 ; 6-8 pour une verrière ou une coque très lisse ; 0 = brut)" })),
        section: opt(str({ description: "loft : superellipse (défaut) | face (la silhouette de face dans la zone)" })),
        rayon: opt(str({ description: "revolution : vue d'où vient le rayon, dessus (défaut) | cote | moyenne" })),
        centre_z: opt(num({ description: "revolution : hauteur de l'axe (défaut : lue sur la vue de face)" })),
        vue: opt(str({ description: "plaque : dessus (aile, défaut) | cote (dérive)" })),
        epaisseur: opt(num({ description: "plaque : épaisseur en mètres (défaut 0.2)" })),
        centre: opt(num({ description: "plaque : hauteur z (vue dessus) ou position x (vue côté) du plan milieu" })),
        sommet: opt(num({ description: "bulle : position du point haut le long de la pièce, 0 = arrière, 1 = avant (défaut 0.4)" })),
        sur: opt(str({ description: "bulle : pièce support (ex. coque) — la verrière ÉPOUSE sa surface (peau gonflée de quelques %, découpée par l'ellipsoïde de la zone : centre x/y de la zone, base zone.z[0], demi-hauteur zone.z[1] − zone.z[0]). Recommandé : jamais d'œuf posé" })),
      }),
      execute: async (a, api: ToolExecutionApi, context: Context) => {
        const cwd = (await api.agent(context)).cwd ?? process.cwd();
        try {
          return { output: await host.generatePiece(Number(api.conversationId), a as GenererArgs, cwd) };
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    defineTool({
      name: "ebaucher",
      description:
        "Après mesurer_references (vues de dessus, de côté ET de face) : le code découpe les silhouettes en volumes et " +
        "génère d'un coup une ébauche LISSE complète — coque (loft, section de la vue de face), caissons latéraux, nacelles " +
        "rondes (propulseurs), ailes, panneaux de bout d'aile, dos et dérive, tubes (canons, antennes) —, construit chaque " +
        "pièce, l'assemble (pièces d'un côté placées en miroir), peint les matériaux avec les images et compare aux " +
        "références. Point de départ recommandé : ensuite, ajoute ce qui manque (verrière en « bulle », train…) et " +
        "corrige les pièces avec generer_piece ou en éditant leur .sculta.",
      parameters: obj({
        remplacer: opt(bool({ description: "true : retire de l'assemblage les pièces qui ne viennent pas de l'ébauche (défaut false : on les garde)" })),
      }),
      execute: async (a, api: ToolExecutionApi, context: Context) => {
        const cwd = (await api.agent(context)).cwd ?? process.cwd();
        try {
          return { output: await host.ebaucher(Number(api.conversationId), a, cwd) };
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    defineTool({
      name: "comparer_reference",
      description:
        "Compare la silhouette du modèle aux références (mesurer_references) vue par vue, en projection orthographique : " +
        "recouvrement (IoU, 1 = identique), tailles, et écarts de profil en mètres aux positions du modèle (repère Godot). " +
        "Te montre la planche référence | modèle | superposition (rouge : manque au modèle, cyan : en trop). " +
        "Sans fichier : l'assemblage actuel (ou la dernière version proposée).",
      parameters: obj({
        fichier: opt(str({ description: "Un .glb de ton dossier à comparer (ex. une pièce en cours, game/assets/models/x.glb)" })),
      }),
      execute: async (a, api: ToolExecutionApi, context: Context) => {
        const cwd = (await api.agent(context)).cwd ?? process.cwd();
        try {
          return { output: await host.compareReference(Number(api.conversationId), a, cwd) };
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
  ];
}
