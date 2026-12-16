# `usine.yaml` — le manifeste (format v1)

Un fichier à la racine du dépôt de chaque jeu décrit tout ce qui lui est propre. Il est créé depuis `template/usine.yaml`
à la création du jeu ; le concepteur y écrit les jalons. Schéma : `factory/schema/usine.schema.json`. Chemins relatifs à
la racine du jeu. Prompts (`agents.*.prompt`) : cherchés d'abord dans le dépôt du jeu, sinon dans `factory/`.

| Clé | Rôle | Défaut |
|---|---|---|
| `version` | toujours `1` | — |
| `project.name`, `description` | affichés dans l'interface et injectés dans les prompts (`{projet}`, `{description}`) | — |
| `project.brief[]` | documents que le pilote lit avant de planifier (`{brief}`) | `[]` |
| `project.references[]` | documents consultables à la demande (`{references}`) | `[]` |
| `models.endpoint` | serveur compatible OpenAI (`…/v1`) | — |
| `models.api_key_env` | variable d'environnement de la clé | `USINE_LLM_KEY` (« not-needed » si absente) |
| `models.context_window`, `max_tokens`, `vision` | capacités du modèle | 131072, 16384, true |
| `models.roles.{concepteur,pilote,ouvrier,relecteur}` | `model` (id servi par l'endpoint) et `thinking` (`off`…`xhigh`) | thinking `medium` |
| `factory.parallel` | ouvriers simultanés (1 à 8, modifiable à chaud) | 2 |
| `factory.worktrees` | dossier des worktrees | `../<dépôt>-wt` |
| `factory.data` | base durable, journaux, rapports | `.usine` |
| `factory.worker_timeout_min`, `reviewer_timeout_min` | délais par agent | 45, 15 |
| `factory.max_attempts` | tentatives avant `bloque` | 3 |
| `factory.auto_merge` | fusion automatique si tout est vert ; sinon `test_humain` | true |
| `factory.milestone_gate` | un jalon ne démarre qu'après validation humaine du précédent | true |
| `factory.commit_tickets` | l'usine commite `tickets/` sur la branche principale | true |
| `tickets.dir`, `prefix` | dossier et préfixe des ids (`T-0001`) | `tickets`, `T` |
| `tickets.types[]` | `{id, label, description}` ; `code` obligatoire ; `epic` et `test_humain` ne vont jamais à un ouvrier | — |
| `tickets.milestones[]` | `{id, title, objectif, sortie[]}` dans l'ordre ; écrits par le concepteur (`definir_jalons`) | `[]` |
| `workspace.prepare[]` | commandes lancées dans chaque nouveau worktree (`{usine}`, `{main}`, `{wt}`) ; aussi à la création du jeu (avec `{wt}` = le jeu) | `[]` |
| `workspace.reserved[]` | fichiers/dossiers (`/` final) qu'aucun ouvrier ne touche | `[]` |
| `workspace.reserved_override_types[]` | types qui peuvent toucher un fichier réservé s'il est cité exactement (le type `architecture` peut tout toucher dans ses dossiers) | `[]` |
| `gates[]` | contrôles : `id`, `label`, `run` (`{ticket}`, `{captures}`, `{out}`), `timeout_s`, `when: captures`, `produces` | — |
| `toolpacks.godot` | active `godot_api`, `godot_test`, `godot_screenshot` (`godot`, `project`, `api_docs`, `test`, `screens`) | absent |
| `toolpacks.mcp.<nom>` | serveur MCP stdio (`command`, `args`, `env`, `tools[]`) ; outils exposés en `mcp_<nom>_<outil>` ; `{usine}` permis | — |
| `agents.concepteur/pilote/ouvrier` | `prompt` et `tools[]` | — |
| `agents.specialites.<type>` | spécialité de l'ouvrier pour ce type de ticket : `prompt` (ajouté), `tools[]` (en plus), `skills[]` (joints au brief), `thinking` | `{}` |
| `agents.relecteurs[]` | `id`, `label`, `prompt`, `tools[]`, filtres `types[]`, `labels[]`, `when: captures` | — |
| `agents.review_policy` | `bloquant` (seuls les points bloquants comptent) ou `unanime` | `bloquant` |
| `ui.links[]` | liens de la barre du haut `{label, url}` | `[]` |

## Noms d'outils utilisables dans `tools`
`read`, `write`, `edit`, `bash` (gardé), `bash_lecture` (shell en lecture seule), `view_capture` (= `read`, images comprises),
`run_check` (lance le contrôle `check`), `rapport` (fin de l'ouvrier ; refusé tant que `check` échoue), `tickets` (outils du
pilote), `conception` (outils du concepteur), `skill`, `godot_api`, `godot_test`, `godot_screenshot`, `godot_asset`,
`mcp_<serveur>` (tous les outils de ce serveur). Les relecteurs ont toujours `read`, `bash_lecture`, `verdict`.

## Variables des prompts
`{projet}` `{description}` `{brief}` `{references}` `{types}` `{jalons}` `{reserves}` `{skills}` (catalogue des skills).

## Skills
Fichiers Markdown avec un en-tête YAML (`titre`, `description`, `fichiers` : globs, `mots` : mots-clés), dans
`<usine>/factory/skills/` puis `<jeu>/skills/` (même nom = celui du jeu gagne). Chargés par l'outil `skill`, joints au
brief de l'ouvrier selon sa spécialité, ses fichiers et le texte du ticket.

## Format d'un ticket (`tickets/T-0001-titre.md`)
En-tête YAML (`id, title, status, type, priority, milestone, labels, depends, files, parent, thinking, captures, attempts, assignee,
created, updated`), puis le corps en sections : Contexte, Contrats, Comportement attendu, Contraintes, Critères d'acceptation
(`- [ ]`), Tests attendus, Pièces jointes, et un Journal tenu par l'usine. Fichiers éditables à la main quand l'usine ne les a pas
en cours ; elle relit le dossier toutes les 1,5 s. Outil en ligne de commande : `cd factory && npx tsx scripts/ticket.ts`.
