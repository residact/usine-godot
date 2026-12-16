// Pont MCP générique : chaque serveur de `toolpacks.mcp` (usine.yaml) est lancé une fois en stdio ; les outils listés
// deviennent des outils durables « mcp_<serveur>_<outil> ». Un argument `projectPath` absent est rempli avec le projet
// du worktree de l'agent (godot-mcp en a besoin à chaque appel).
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { defineTool, type ToolRegistration } from "@earendil-works/pi-durable";
import type { Manifest, McpServerDef } from "../manifest.ts";
import { cwdOf } from "../tools.ts";
import { fill } from "../util.ts";

interface Connected { client: Client; tools: { name: string; description?: string; inputSchema: Record<string, unknown> }[] }

export class McpBridge {
  private servers = new Map<string, Promise<Connected>>();
  constructor(private readonly m: Manifest) {}

  private connect(name: string, def: McpServerDef): Promise<Connected> {
    let p = this.servers.get(name);
    if (!p) {
      p = (async () => {
        const env = Object.fromEntries(Object.entries(def.env).map(([k, v]) => [k, fill(v, { main: this.m.root })]));
        const transport = new StdioClientTransport({
          command: def.command,
          args: def.args.map((a) => (a.startsWith("/") ? a : resolve(this.m.root, a))),
          env: { ...(process.env as Record<string, string>), ...env },
          stderr: "ignore",
        });
        const client = new Client({ name: "usine", version: "1.0.0" });
        await client.connect(transport);
        const listed = await client.listTools();
        return { client, tools: listed.tools.filter((t) => def.tools.length === 0 || def.tools.includes(t.name)) as Connected["tools"] };
      })();
      p.catch(() => this.servers.delete(name));
      this.servers.set(name, p);
    }
    return p;
  }

  /** Les outils de tous les serveurs déclarés ; un serveur injoignable est signalé et ignoré. */
  async tools(onError: (msg: string) => void): Promise<ToolRegistration[]> {
    const out: ToolRegistration[] = [];
    const projectDir = this.m.toolpacks.godot?.project ?? ".";
    for (const [name, def] of Object.entries(this.m.toolpacks.mcp)) {
      try {
        const { client, tools } = await this.connect(name, def);
        for (const t of tools) {
          const schema = { type: "object", properties: {}, ...t.inputSchema } as { properties: Record<string, unknown>; required?: string[] };
          // projectPath est rempli par l'usine : on le retire des obligatoires pour le modèle.
          if (schema.properties.projectPath) schema.required = (schema.required ?? []).filter((r) => r !== "projectPath");
          out.push(
            defineTool({
              name: `mcp_${name}_${t.name}`.replace(/[^a-zA-Z0-9_]/g, "_"),
              description: `[${name}] ${t.description ?? t.name}`,
              parameters: schema as unknown as Record<string, never>,
              execute: async (args, api, context) => {
                const a = { ...(args as Record<string, unknown>) };
                if (schema.properties.projectPath && !a.projectPath) a.projectPath = resolve(await cwdOf(api, context), projectDir);
                const r = (await client.callTool({ name: t.name, arguments: a })) as {
                  content?: { type: string; text?: string; data?: string; mimeType?: string }[];
                  isError?: boolean;
                };
                const output = (r.content ?? []).map((c) =>
                  c.type === "image" && c.data
                    ? { type: "image" as const, data: c.data, mimeType: c.mimeType ?? "image/png" }
                    : { type: "text" as const, text: c.text ?? JSON.stringify(c) },
                );
                return { output: output.length ? output : [{ type: "text" as const, text: "(vide)" }], isError: r.isError === true };
              },
            }) as unknown as ToolRegistration,
          );
        }
      } catch (e) {
        onError(`serveur MCP « ${name} » indisponible : ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return out;
  }

  async close() {
    for (const p of this.servers.values()) await p.then((c) => c.client.close()).catch(() => {});
  }
}
