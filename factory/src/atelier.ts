// Atelier d'assets : une conversation avec un agent « asset » par asset à créer ou à modifier. L'humain discute (texte,
// images), l'agent propose des versions (modèle, texture, effet…) que l'interface montre en 3D ; quand l'humain valide
// une version, elle est commitée dans assets_utilisateur/atelier/ et un ticket l'intègre au jeu.
import { defineDoc, defineTool } from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import type { Context } from "@earendil-works/chord/context";
import type { ToolExecutionApi } from "@earendil-works/pi-durable";

const checkpointWhen = (_v: unknown, _o: readonly unknown[], info: { deltasSinceBase?: number }) => (info.deltasSinceBase ?? 0) >= 20;

export type AtelierVersion = {
  n: number;
  fichier: string;              // copie figée de la version, relative au dépôt (.usine/atelier/<id>/v<n>/…)
  source: string | null;        // source éventuelle (.sculta, .efkproj…), copie figée
  apercu: string | null;        // image d'aperçu (PNG), copie figée
  note: string;
  at: number;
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

export interface AtelierHost {
  proposeVersion(conversationId: number, a: { fichier: string; source?: string; apercu?: string; note: string }, cwd: string): Promise<string>;
}

const text = (t: string) => ({ output: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ output: [{ type: "text" as const, text: t }], isError: true });

export function atelierTools(host: AtelierHost) {
  return [
    defineTool({
      name: "proposer_version",
      description:
        "Montre une version de l'asset à l'humain (visionneuse 3D pour un .glb, image pour une texture). Appelle-le après chaque itération réussie. " +
        "Ton tour s'arrête : l'humain regarde, commente ou valide.",
      parameters: obj({
        fichier: str({ description: "Le fichier produit, relatif à ton dossier (ex. game/assets/models/caisse.glb)" }),
        source: opt(str({ description: "Sa source si elle existe (ex. game/assets/sculta/caisse.sculta)" })),
        apercu: opt(str({ description: "Image d'aperçu (ex. .cache/assets/caisse.png) ; par défaut celle de godot_asset" })),
        note: str({ description: "Ce qui a changé dans cette version et ce que tu proposes ensuite, en 2 ou 3 phrases" }),
      }),
      execute: async (a, api: ToolExecutionApi, context: Context) => {
        const cwd = (await api.agent(context)).cwd ?? process.cwd();
        try {
          const msg = await host.proposeVersion(Number(api.conversationId), a, cwd);
          return { ...text(msg), control: { terminate: true } };
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
  ];
}
