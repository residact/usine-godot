---
titre: Scénarios DebugHook et captures d'écran
description: Pour écrire un scénario game/scenarios/*.json, enregistrer des commandes de debug dans le jeu et obtenir des captures (godot_screenshot, tools/screens.sh, contrôle « captures » d'un ticket).
fichiers: ["game/scenarios/**", "game/src/main.gd", "game/src/*.gd"]
mots: [scénario, scenario, capture, screenshot, DebugHook, register_command, screens.sh]
---
Vérifié en lançant le vrai `tools/screens.sh` (Xvfb + lavapipe) sur des scénarios de test. Source : `game/src/debug/debug_hook.gd`
(autoload `DebugHook`, fichier réservé : on ne le modifie pas, on l'utilise).

## La chaîne
1. Le jeu enregistre des commandes : `DebugHook.register_command("nom", callable)` (dans le `_ready` du nœud qui possède
   la donnée, ou dans un module d'intégration `src/*.gd`, jamais dans `src/sim/`).
2. Un scénario JSON dans `game/scenarios/<nom>.json` charge une scène, attend, appelle, vérifie, capture.
3. On le joue : outil `godot_screenshot` (te montre jusqu'à 4 images), ou `tools/screens.sh [--out DOSSIER] game/scenarios/a.json…`
   (PNG + `DOSSIER/<scénario>.log`, défaut `.cache/shots/`). Pour un ticket, le champ `captures:` liste les scénarios :
   le contrôle « captures » les joue dans `.cache/shots/<ticket>/` et le relecteur visuel regarde les PNG.
4. Code de sortie : 0 = toutes les étapes passées ; 1 = étape en échec (message `ERROR: [debug] …` dans le log et dans la
   sortie) ; 2 ou 124 = délai dépassé. `godot --headless` ne rend RIEN : les captures exigent `screens.sh` (rendu Vulkan
   logiciel lavapipe, 1280×720, lent : quelques secondes par scénario, garder des scènes légères).

## Format du scénario
```json
{
  "scene": "res://src/demo.tscn",
  "steps": [
    {"wait_frames": 5},
    {"call": "set_count", "args": [4]},
    {"expect": "count", "equals": 4},
    {"expect": "ship_hull", "min": 100, "max": 100},
    {"call": "teleport", "args": [1.5, 0, -2]},
    {"call": "hold", "args": ["thrust", 0.5]},
    {"wait_frames": 2},
    {"expect": "thrusting", "equals": true},
    {"press": "thrust", "seconds": 0.2},
    {"wait_seconds": 0.5},
    {"wait_until": "frames", "min": 40, "timeout": 5},
    {"screenshot": "demo-vue"}
  ]
}
```
- `scene` (facultatif) : scène chargée par `change_scene_to_file`, puis 2 frames d'attente. Absent : la scène principale
  (`run/main_scene` = `res://src/main.tscn`).
- Une étape = un objet avec UNE de ces clés :

| Étape | Effet |
|---|---|
| `{"wait_frames": n}` | attend n frames de rendu |
| `{"wait_seconds": s}` | attend s secondes (minuterie qui tourne même en pause) |
| `{"call": "cmd", "args": [...]}` | appelle la commande ; la valeur rendue est ignorée |
| `{"expect": "cmd", "args": [...], "equals": v}` | appelle et compare (`equals` ; nombres comparés à peu près) |
| `{"expect": "cmd", "min": a, "max": b}` | bornes incluses (une seule suffit) ; imprime `[debug] cmd = valeur` |
| `{"wait_until": "cmd", "equals"/"min"/"max": …, "timeout": s}` | rappelle la commande chaque frame jusqu'à vrai ; défaut 30 s |
| `{"press": "action", "seconds": s}` | appuie sur une action de l'InputMap pendant s (défaut 0,2), BLOQUE pendant ce temps |
| `{"call": "hold", "args": ["action", s]}` | appuie s secondes SANS bloquer (commande intégrée) |
| `{"screenshot": "nom"}` | attend la fin du rendu de la frame, écrit `<dossier>/nom.png` |

- Une étape inconnue (`{"bogus": 1}` → « étape inconnue »), une commande non enregistrée (« commande de debug inconnue »)
  ou une attente fausse (« attente count : obtenu 0, attendu 9.0 ») arrête le scénario en code 1 : les captures suivantes
  ne sont pas prises.
- Les nombres JSON sont des float ; `DebugHook` les convertit en `int` quand le paramètre de la méthode est `int`
  (méthodes nommées et lambdas typées : vérifié). Pas de `Vector3` en JSON : passer `x, y, z` séparés.
- `press`/`hold` envoient des `InputEventAction` : `Input.is_action_pressed("thrust")` et `_unhandled_input` les voient.
  L'action doit exister dans l'InputMap (déclarée par l'architecture dans `project.godot`).
- Le JSON n'est pas vérifié par `run_check` : une faute de syntaxe donne « scénario illisible » seulement au lancement.

## Côté jeu : enregistrer des commandes
```gdscript
extends Node3D
## Scène de démo : enregistre des commandes de debug pour les scénarios.

var _count: int = 0

@onready var _ship: ShipBody = $Ship


func _ready() -> void:
	DebugHook.register_command("teleport", _teleport)
	DebugHook.register_command("set_count", _set_count)
	DebugHook.register_command("count", func() -> int: return _count)
	DebugHook.register_command("ship_hull", func() -> int: return _ship.hull)
	DebugHook.register_command("thrusting", func() -> bool: return Input.is_action_pressed("thrust"))
	DebugHook.register_command("frames", func() -> int: return Engine.get_process_frames())


func _teleport(x: float, y: float, z: float) -> void:
	_ship.global_position = Vector3(x, y, z)


func _set_count(n: int) -> void:
	_count = n
```
- Commande de lecture = renvoie un `bool`, `int`, `float` ou `String` comparable à `equals`/`min`/`max`.
- Commande d'action = `-> void`, paramètres simples (`float`, `int`, `String`, `bool`).
- Noms en `snake_case`, stables : d'autres scénarios en dépendent. Les documenter dans `docs/architecture.md`.
- `DebugHook.is_active()` est vrai pendant un scénario : couper menus, capture de souris, cinématiques, aléatoire non semé.
- Le scénario démarre après le `_ready` de la scène : enregistrer dans `_ready` suffit.

## Faire une capture utile
- Caméra explicite (`Camera3D` avec `current = true` ou une commande qui la place) ; lumière (`DirectionalLight3D`).
- Le fond par défaut est NOIR (`default_clear_color`) : ajouter un `WorldEnvironment` si le ciel compte.
- Attendre que le monde soit prêt : `wait_until` sur une commande (`terrain_ready`, `frames`), pas un `wait_seconds` au hasard.
- Une capture par point de vue à juger, nommée par ce qu'elle montre (`vaisseau-face`, `hud-degats`), pas `shot1`.
- Un `expect` AVANT la capture prouve l'état (position, vitesse, PV) : l'image seule ne suffit pas au relecteur.
- Regarder vraiment l'image renvoyée par `godot_screenshot` : objet visible, cadré, couleurs attendues, pas d'écran noir/rose.

## Lancement à la main (rare)
`tools/screens.sh --out .cache/shots/essai game/scenarios/demo.json` — accepte `game/scenarios/x.json`, `scenarios/x.json`
ou `res://scenarios/x.json`. Ne pas lancer `godot` sans `--headless` en dehors de ce script. Arguments utilisateur vus par
DebugHook (après `--`) : `--scenario=res://scenarios/x.json`, `--shots=/chemin/absolu`, `--max-seconds=120`.
