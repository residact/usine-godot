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
`.gitignore`, `AGENTS.md` : seulement par un ticket `contrat`, `integration` ou `architecture` qui les cite.
