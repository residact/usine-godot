# Règles de code de {{NOM}} — pour tout agent ou humain

## Le jeu (`game/`, Godot 4.8, `res://` = `game/`)
- **GDScript typé partout.** Les avertissements importants sont des erreurs (`project.godot` › `debug/gdscript/warnings`).
- Tabulations, 120 colonnes, 300 lignes par fichier (`.gdlintrc`). `snake_case`, classes `PascalCase`, constantes `UPPER_SNAKE_CASE`.
- **Aucune valeur de réglage en dur** : elles vivent dans la classe de configuration décrite par `docs/architecture.md`.
- **Couches** : `src/core/` (contrats : config, types, signaux) ← `src/sim/` (logique pure, `RefCounted`, aucun `Node`, testable sans
  scène) ← `src/world/`, `src/entities/`, `src/fx/`, `src/ui/`, `src/audio/`, `src/ai/` ← modules d'intégration `src/*.gd` ← `main.gd`.
- Communication montante par `Events` (signaux typés). Autoloads : `Events`, `DebugHook`, et ceux que l'architecture déclare.
- Repère Godot : −Z avant, +Y haut, unités en mètres.
- Pas de nom de fonction globale de Godot pour une méthode ou une variable (`wrap`, `clamp`, `lerp`, `min`, `max`…).
- API : la référence est `.cache/godot-api/` (moteur 4.8 et extensions installées) et les skills de l'usine, pas la mémoire.
- Tests GUT : `game/tests/unit/` (sim pure), `game/tests/integration/` (nœuds). Scénarios de capture : `game/scenarios/`.

## Outillage installé (partagé par l'usine)
Godot 4.8 (Jolt intégré), Voxel Tools, Terrain3D, LimboAI, Effekseer, GUT (`game/addons/`) ; godot-mcp ; Material Maker ;
meshoptimizer (gltfpack) ; sculta (modèles 3D en script) ; Recast via `NavigationServer3D`.

## Vérifier — le code décide, pas l'agent
- `tools/check.sh` : import, chargement de chaque script et scène, GUT, gdlint, noms Godot 3. Doit afficher `CHECK OK`.
- `tools/test.sh [fichier]` : tests GUT seuls. `tools/screens.sh --out DIR scenario.json…` : captures (Xvfb + lavapipe).
- `tools/jouer.sh` : pour l'humain, réimporte puis lance le jeu en fenêtre.
- `tools/asset.sh fichier.sculta [nom]` : modèle 3D → `game/assets/models/<nom>.glb` + aperçu `.cache/assets/<nom>.png`.

## Fichiers réservés
`usine.yaml`, `tools/`, `tickets/`, `docs/`, `game/project.godot`, `game/addons/`, `game/src/core/`, `game/src/debug/debug_hook.gd`,
`.gitignore`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.agents/`, `.claude/` : seulement par un ticket `contrat`, `integration` ou `architecture` qui les cite.

## Assistance IA externe (pi.dev, Gemini CLI, Claude Code, Codex, Antigravity…)
Un agent IA externe peut intervenir ponctuellement quand l'usine bloque ou régresse :
- Skills standards : `.agents/skills/usine-assist/SKILL.md` (général), `.agents/skills/usine-debloquer/SKILL.md` (ticket bloqué) — également sous `.claude/skills/`.
- CLI : `./tools/assist.sh status | ticket <ID> | create | claim <ID> | complete <ID> | release <ID> | escalate <ID>` (API HTTP `/api/assist/*`, `USINE_URL=http://127.0.0.1:4800`).
- **Tâche simple / localisée (1–4 fichiers)** → `./tools/assist.sh create --assign worker` : validée et prise en charge par les ouvriers de l'usine.
- **Tâche difficile / transversale / échecs répétés** → `./tools/assist.sh create --assign self` ou `claim <ID>` : worktree isolé dédié, vérifié par `tools/check.sh`, puis clôturé et fusionné proprement par `./tools/assist.sh complete <ID>`.
