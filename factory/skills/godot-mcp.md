---
titre: Outils godot-mcp (mcp_godot_*) — quand s'en servir, quand les éviter
description: Ce que font réellement les outils mcp_godot_* (godot-mcp 0.1.1), leurs paramètres, leurs limites constatées dans ce projet, et quoi utiliser à la place (run_check, godot_test, godot_screenshot, .tscn écrit à la main).
mots: [mcp_godot, godot-mcp, run_project, get_debug_output, stop_project, create_scene, add_node, save_scene]
---
Source lue : `factory/node_modules/@coding-solo/godot-mcp/build/index.js` et `build/scripts/godot_operations.gd`.
Chaque outil a été appelé par un vrai client MCP sur une copie du projet. `projectPath` est rempli par l'usine
(le dossier `game/` de ton worktree) : ne le donne pas. Chemins de scène/fichier RELATIFS à `game/` (`src/x.tscn`, sans `res://`).

## Règle d'usage
| Besoin | Outil à utiliser |
|---|---|
| Savoir si le code compile, si les tests passent | `run_check`, `godot_test` (jamais `run_project`) |
| Voir le rendu, prouver un comportement en jeu | scénario + `godot_screenshot` (skill `scenarios-captures`) |
| Créer / modifier une scène | `.tscn` texte ou code (skill `scenes-integration`) ; `create_scene`/`add_node` pour un squelette simple |
| Lire les messages d'exécution du jeu (print, erreurs) | scénario + `godot_screenshot` (le log est dans la sortie) |
| Connaître l'uid d'un fichier | inutile : référencer par `path="res://…"` |

## Les outils et ce qu'ils font vraiment
Outils exposés par l'usine (`usine.yaml` › `toolpacks.mcp.godot.tools`) : `run_project`, `get_debug_output`,
`stop_project`, `create_scene`, `add_node`, `save_scene`. Non exposés : `get_uid`, `update_project_uids` (modifie tout
le projet : ton travail serait rejeté), `launch_editor` et les autres.

- **`run_project`** `{scene?}` → lance le jeu (`godot -d --path game [scène]`) ; l'usine force `--headless` : pas de
  fenêtre, pas de rendu, mais la logique, la physique et les `print` tournent. Un seul jeu à la fois (relancer tue le
  précédent). Il ne s'arrête pas tout seul : **toujours `stop_project` ensuite**.
- **`get_debug_output`** `{}` → JSON `{output: [lignes stdout], errors: [lignes stderr]}` du jeu lancé par `run_project`
  (cumulé depuis le lancement). Erreur « No active Godot process » si rien ne tourne.
- **`stop_project`** `{}` → tue le jeu, rend `finalOutput` / `finalErrors`.
- **`create_scene`** `{scenePath, rootNodeType?}` → crée un `.tscn` dont la racine s'appelle `root`.
- **`add_node`** `{scenePath, nodeType, nodeName, parentNodePath?, properties?}` → `parentNodePath` vaut `"root"` ou
  `"root/Box"`. `properties` passe par `node.set(nom, valeur JSON)` : nombres, booléens, chaînes OK ; un `Vector3`,
  une `Color`, une ressource sont IGNORÉS sans erreur (`"position": [1, 2, 3]` ne fait rien).
  Un `nodeType` qui est une `class_name` dont le script utilise un autoload (`Events`, `DebugHook`) échoue
  (« Identifier not found: Events ») et laisse quand même un nœud du type de base SANS script dans la scène.
- **`save_scene`** `{scenePath, newPath?}` → recharge et réenregistre (copie si `newPath`).
- **`get_uid`** `{filePath}` → l'uid, noyé dans une longue sortie de debug.
- **`update_project_uids`** `{}` → réenregistre toutes les ressources du projet : MODIFIE de nombreux fichiers hors
  de ton ticket → **interdit** (ton travail serait rejeté pour fichiers non autorisés).

## Limite dans CE projet
Le script d'opérations de godot-mcp n'est pas typé ; l'usine l'exempte des avertissements-erreurs (tools/setup.sh),
donc `create_scene`, `add_node`, `save_scene` fonctionnent. Ils restent limités (racine nommée `root`, propriétés
non scalaires ignorées, `nodeType` d'un script qui utilise un autoload refusé) : pour une scène non triviale, écris le
`.tscn` en texte (`scenes-integration`). Une ligne `ERROR: Condition "p_owner == this"` après `create_scene` est sans
conséquence (défaut du script d'origine).

## Si tu dois quand même lancer le jeu
1. `mcp_godot_run_project` avec `{"scene": "res://src/demo.tscn"}` (ou rien pour `main.tscn`).
2. Attendre quelques secondes (autre outil, lecture de fichier), puis `mcp_godot_get_debug_output`.
3. `mcp_godot_stop_project` — TOUJOURS, même en cas d'erreur.
Chercher dans `errors` : `SCRIPT ERROR`, `Parse Error`, `ERROR:` ; dans `output` : tes `print`.
Mieux : un scénario rejoue la même chose en rendu logiciel, sans fenêtre, avec des `expect` vérifiables, et produit des
images ; c'est la preuve que lisent les relecteurs.

## Exemples d'appels (arguments réels)
```json
{"scene": "res://src/demo.tscn"}                                   // mcp_godot_run_project
{}                                                                 // mcp_godot_get_debug_output, mcp_godot_stop_project
{"scenePath": "src/ui/hud.tscn", "rootNodeType": "Control"}        // mcp_godot_create_scene
{"scenePath": "src/ui/hud.tscn", "parentNodePath": "root", "nodeType": "Label",
 "nodeName": "Score", "properties": {"text": "0"}}                 // mcp_godot_add_node
{"scenePath": "src/ui/hud.tscn", "newPath": "src/ui/hud_copie.tscn"} // mcp_godot_save_scene
{"filePath": "src/entities/ship.gd"}                               // mcp_godot_get_uid
```
Sortie de `get_debug_output` (forme exacte) :
```json
{ "output": ["Godot Engine v4.8.stable.official…", "vaisseau 2 : 99"],
  "errors": ["SCRIPT ERROR: …", "   at: _ready (res://src/main.gd:12)"] }
```
Les lignes `ERROR: X11 Display is not available` / `WARNING: Display driver x11 failed` dans `errors` viennent de
l'absence d'écran, pas de ton code.

## Pièges
- Une scène créée par `create_scene` a une racine nommée `root` : renomme-la dans le `.tscn` (convention : nom de la scène).
- Ces outils écrivent des fichiers : seulement ceux de ton ticket. Ils ne remplacent ni un test GUT ni une capture.
- Ne jamais laisser tourner un jeu lancé par `run_project` à la fin du ticket.

## Diagnostic rapide
| Message | Cause | Que faire |
|---|---|---|
| `Parse Error: … godot_operations.gd … (Warning treated as error.)` | script de l'outil non typé, projet strict | scène en texte (`scenes-integration`) |
| `Scene file does not exist: …` | chemin avec `res://` ou mauvais dossier | chemin relatif à `game/` : `src/x.tscn` |
| `No active Godot process.` | `get_debug_output`/`stop_project` sans `run_project` actif, ou jeu déjà quitté | relancer, ou passer par un scénario |
| `Identifier not found: Events` (add_node) | `nodeType` = classe dont le script utilise un autoload | instancier la scène `.tscn` de cette classe |

