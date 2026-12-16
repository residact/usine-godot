---
titre: Architecture d'un jeu Godot 4 découpé en petits tickets
description: Pour l'architecte et les tickets contrat — couches de game/src, contrats dans core/ (Cfg, types, Events), sens des dépendances, nommage, rédaction de docs/architecture.md et docs/plan.md, tickets de 1 à 4 fichiers.
fichiers: ["game/src/core/**", "docs/architecture.md", "docs/plan.md"]
mots: [docs/plan.md, autoload, couches, "src/core/"]
---
But : des dizaines d'ouvriers (petits modèles) travaillent en parallèle, chacun sur 1 à 4 fichiers, sans se marcher
dessus. Tout ce qui est PARTAGÉ est écrit d'abord, une fois, dans `game/src/core/`. Les recettes ci-dessous ont été
chargées, testées (GUT) et passées à gdlint avec la configuration de l'usine.

## Couches et sens des dépendances
```
core/      contrats : Cfg (valeurs), Types (enums), données (*State, *Config), Events (signaux)
  ↑
sim/       logique pure : RefCounted, static func, AUCUN Node, AUCUN accès à l'arbre → tests unitaires
  ↑
world/ entities/ fx/ ui/ audio/ ai/    nœuds et scènes d'un domaine ; lisent core/, appellent sim/
  ↑
src/*.gd   modules d'intégration : relient les domaines entre eux (signaux Events, API publiques)
  ↑
main.gd / main.tscn   n'appelle que des modules d'intégration (≤ 300 lignes)
```
- Une flèche = « peut utiliser ». Jamais l'inverse : `sim/` n'utilise ni `Events` ni un `Node` ; `core/` n'utilise rien.
- Deux domaines (`ui/` et `entities/`) ne se lisent pas : ils communiquent par `Events` ou via un module d'intégration.
- Remonter une information = émettre un signal ; descendre un ordre = appeler une méthode publique typée.

## Les contrats de `core/` (exemples vérifiés)
```gdscript
class_name Cfg
extends RefCounted
## Toutes les valeurs de réglage du jeu, groupées par domaine. Aucune logique.
## Une valeur citée par la conception porte son origine en commentaire.


class Ship:
	const MAX_SPEED_SPACE: float = 300.0  # conception §4.2
	const ACCELERATION: float = 40.0
	const HULL_MAX: int = 100


class Planet:
	const SURFACE_GRAVITY: float = 9.8
	const RADIUS: float = 1000.0
```
Usage partout : `Cfg.Ship.MAX_SPEED_SPACE`. **Une classe interne de `Cfg` ne doit porter le nom d'aucune `class_name`**
(sinon : `Class "Ship" hides a global script class`) → les scripts de nœuds ont un suffixe de rôle (`ShipBody`).
```gdscript
class_name Types
extends RefCounted
## Enums partagés par plusieurs modules.

enum Faction { PLAYER, PIRATE, NEUTRAL }
enum FlightMode { SPACE, ATMOSPHERE, LANDED }
```
```gdscript
class_name ShipState
extends RefCounted
## Données d'un vaisseau, partagées entre sim/ et entities/. Pas de logique.

var position: Vector3 = Vector3.ZERO
var velocity: Vector3 = Vector3.ZERO
var mode: Types.FlightMode = Types.FlightMode.SPACE
```
```gdscript
extends Node
## Bus de signaux typés (autoload « Events »). Aucune logique, aucun état.

signal ship_destroyed(ship_id: int, where: Vector3)
signal score_changed(score: int)
```
- `Cfg` (constantes) pour les réglages uniques du jeu. Une `Resource` à `@export` (`ShipConfig` + fichiers `.tres`) quand
  il existe PLUSIEURS variantes (types d'ennemis, armes) ou qu'un humain doit régler dans l'éditeur (skill `gdscript-godot4` §4).
- `Events` : seulement des signaux typés, nommés au passé (`ship_destroyed`, `planet_entered`). Un signal par fait de jeu
  qui intéresse plus d'un domaine ; un signal local reste dans sa classe.
- Autoloads : `Events`, `DebugHook`, et seulement ce qui a un état global réel (sauvegarde, réglages). Déclarés dans
  `project.godot` `[autoload]` (`Nom="*res://src/…gd"`), `extends Node`, sans `class_name`.
- Actions d'entrée : déclarées dans `project.godot` par l'architecte (les scénarios `press`/`hold` les utilisent).
  Forme minimale acceptée par Godot 4.8 (touche par code physique ; 87 = W, 32 = Espace) :
  ```
  [input]

  fire={
  "deadzone": 0.2,
  "events": [Object(InputEventKey,"physical_keycode":32)]
  }
  ```
  Lecture : `Input.is_action_pressed("fire")`, `Input.get_axis("left", "right")`, `Input.get_vector(…)`.

## Logique pure testable
```gdscript
class_name FlightSim
extends RefCounted
## Logique pure du vol : aucun Node, testable sans scène.


static func step(state: ShipState, thrust: Vector3, dt: float) -> void:
	state.velocity += thrust * Cfg.Ship.ACCELERATION * dt
	state.velocity = state.velocity.limit_length(Cfg.Ship.MAX_SPEED_SPACE)
	state.position += state.velocity * dt


static func gravity_at(distance: float) -> float:
	if distance <= 0.0:
		return 0.0
	var r: float = Cfg.Planet.RADIUS
	return Cfg.Planet.SURFACE_GRAVITY * (r * r) / (distance * distance)
```
Test : `assert_almost_eq(FlightSim.gravity_at(2000.0), 2.45, 0.001)` — les exemples chiffrés du ticket deviennent les tests.
Le nœud (`entities/ship_body.gd`) garde un `ShipState`, appelle `FlightSim.step` dans `_physics_process`, et recopie
`state.position` sur lui-même : la physique de jeu est testée sans scène, le nœud est fin.

## Nommage
- Fichiers `snake_case.gd` ; `class_name` en `PascalCase` = nom du fichier (`flight_sim.gd` → `FlightSim`).
- Suffixe de rôle : `*State` (données), `*Config` (Resource), `*Sim` (logique pure), `*Body`/`*View`/`*Hud` (nœuds),
  module d'intégration sans suffixe (`src/flight.gd`). Pas de nom nu (`Ship`, `Planet`) : réservé aux classes de `Cfg`.
- Jamais un nom de fonction globale (`wrap`, `clamp`, `lerp`, `min`, `max`, `range`, `str`…) pour une méthode,
  variable ou paramètre (voir `gdscript-godot4`).
- Commandes DebugHook et scénarios : `snake_case`, documentés dans l'architecture (skill `scenarios-captures`).
- Repère : −Z avant, +Y haut, mètres, secondes, radians dans le code (degrés seulement dans `Cfg`, convertis par `deg_to_rad`).

## `docs/architecture.md` (plan à suivre, écrit AVANT le code)
```markdown
# Architecture de <jeu>
## Vue d'ensemble        (5 lignes : boucle de jeu, scènes principales, ce qui tourne à chaque frame)
## Couches et dossiers   (le schéma ci-dessus, adapté ; qui a le droit d'utiliser quoi)
## Contrats              (fichier → rôle → membres publics, signatures typées complètes)
| Fichier | Contenu |
| game/src/core/cfg.gd | Cfg.Ship (MAX_SPEED_SPACE…), Cfg.Planet (…) |
| game/src/core/events.gd | ship_destroyed(ship_id: int, where: Vector3) … |
## Configuration         (chaque clé Cfg : valeur, unité, source dans la conception)
## Scènes                (arbre de main.tscn, scènes par domaine, qui instancie quoi)
## Entrées               (actions de l'InputMap et touches)
## Debug et scénarios    (commandes DebugHook enregistrées, scénarios standard et ce qu'ils prouvent)
## Conventions propres au jeu, décisions « (choix de l'architecte) »
```

## `docs/plan.md` (découpage proposé au superviseur)
```markdown
## Jalon 1 — <nom> (critère de sortie : …)
| # | Titre | Type | Fichiers | Dépend de | Skill |
| 1 | Clés Cfg du vol | contrat | game/src/core/cfg.gd, game/tests/unit/test_cfg.gd | — | gdscript-godot4 |
| 2 | Pas de vol pur | code | game/src/sim/flight_sim.gd, game/tests/unit/test_flight_sim.gd | 1 | tests-gut |
| 3 | Corps du vaisseau | code | game/src/entities/ship_body.gd, game/src/entities/ship_body.tscn | 1, 2 | scenes-integration |
| 4 | Vol dans main + scénario | integration | game/src/flight.gd, game/scenarios/vol.json | 3 | scenarios-captures |
```
Règles du découpage :
1. Contrats d'abord : tout fichier lu par deux tickets est créé (même en stub typé) par un ticket `contrat` antérieur.
2. 1 à 4 fichiers par ticket, test compris ; deux tickets parallèles ne partagent AUCUN fichier.
   `cfg.gd` et `events.gd` sont des goulets : regrouper leurs ajouts dans un ticket `contrat` par jalon.
3. Un fichier ≤ 300 lignes : prévoir la découpe dès le plan (un `*Sim` par sous-problème).
4. Chaque ticket a des exemples chiffrés testables ; chaque ticket visuel a un scénario de capture.
5. L'intégration (main.tscn, autoloads, project.godot) est faite par des tickets `integration`/`contrat` explicites.

## Stubs de contrat
Un contrat déclare la signature exacte et renvoie une valeur neutre (`static func gravity_at(distance: float) -> float:`
puis `return 0.0`), avec un test qui vérifie que le membre existe et a le bon type. Le paramètre inutilisé d'un stub ne
donne qu'un avertissement (`unused_parameter` = 1, non bloquant) : garder le nom exact du contrat, ne pas le préfixer.
