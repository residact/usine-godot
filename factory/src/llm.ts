// Modèles locaux via un serveur compatible OpenAI (Basalt, vLLM, SGLang, llama.cpp…), déclarés dans pi-ai.
import type { Model } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { createModels, createProvider, type MutableModels } from "@earendil-works/pi-ai/models";
import type { Manifest } from "./manifest.ts";

export const PROVIDER = "local";

export interface ModelStatus { url: string; ok: boolean; models: string[]; error: string | null }

/** Liste des modèles servis, ou l'erreur lisible si le serveur ne répond pas. */
export async function probeModels(m: Manifest): Promise<ModelStatus> {
  try {
    const res = await fetch(`${m.models.endpoint}/models`, {
      headers: { Authorization: `Bearer ${m.models.apiKey}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return { url: m.models.endpoint, ok: false, models: [], error: `HTTP ${res.status}` };
    const data = ((await res.json()) as { data?: { id: string }[] }).data ?? [];
    return { url: m.models.endpoint, ok: true, models: data.map((d) => d.id), error: null };
  } catch (e) {
    return { url: m.models.endpoint, ok: false, models: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** Déclare chaque modèle cité par un rôle de usine.yaml sous le fournisseur « local ». */
export function createLocalModels(m: Manifest): MutableModels {
  const models = createModels();
  applyLocalModels(models, m);
  return models;
}

/** (Re)déclare les modèles d'après le manifeste : appelé aussi quand l'humain change le personnel (modèles, limites). */
export function applyLocalModels(models: MutableModels, m: Manifest) {
  const ids = [...new Set(Object.values(m.models.roles).map((r) => r.model))];
  // Le plafond déclaré est le plus grand des rôles : chaque requête est ensuite réduite au plafond de son rôle (hook).
  const maxTokens = Math.max(m.models.maxTokens, ...Object.values(m.models.roles).map((r) => r.maxTokens ?? 0));
  const chat: Model<"openai-completions">[] = ids.map((id) => ({
    id,
    name: `${id} (local)`,
    api: "openai-completions",
    provider: PROVIDER,
    baseUrl: m.models.endpoint,
    input: m.models.vision ? ["text", "image"] : ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    reasoning: true,
    contextWindow: m.models.contextWindow,
    maxTokens,
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      // Basalt lit `reasoning_effort` (low/medium/high/xhigh) : la réflexion se règle par rôle et par ticket.
      supportsReasoningEffort: true,
      maxTokensField: "max_tokens",
    },
  }));
  models.setProvider(
    createProvider({
      id: PROVIDER,
      name: "Serveur local",
      baseUrl: m.models.endpoint,
      auth: { apiKey: { name: "Clé du serveur local", resolve: async () => ({ auth: { apiKey: m.models.apiKey }, source: "usine.yaml" }) } },
      models: chat,
      api: openAICompletionsApi(),
    }),
  );
}
