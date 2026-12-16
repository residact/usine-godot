---
titre: "Navigation (Recast/Detour intégrés : NavigationRegion3D, NavigationAgent3D)"
description: Pour faire marcher des PNJ sur un maillage de navigation — bake à l'exécution (depuis la scène ou une géométrie en code), suivi de chemin avec évitement, requêtes NavigationServer3D et leur synchronisation.
fichiers: ["game/src/ai/**", "game/src/entities/**"]
mots: [NavigationRegion3D, NavigationMesh, NavigationAgent3D, NavigationServer3D, NavigationObstacle3D, Recast, navmesh, pathfinding]
---
# Navigation Godot 4.8 (Recast pour le bake, Detour-like pour les chemins) — vérifié en headless

Pas d'addon : tout est dans le moteur. Il n'existe PAS de classe `Recast*`, `DetourCrowd` ni `NavigationMeshInstance`
(nom Godot 3). Classes : `NavigationRegion3D` (porte un `NavigationMesh`), `NavigationAgent3D` (suivi + évitement),
`NavigationObstacle3D`, `NavigationMeshSourceGeometryData3D`, singleton `NavigationServer3D`.

## Bake à l'exécution — 2 façons
**A) Depuis les nœuds enfants de la région** (le plus simple) :
```gdscript
	var region: NavigationRegion3D = NavigationRegion3D.new()
	add_child(region)                       # la région DOIT être dans l'arbre avant le bake
	# … ajouter sol/murs (StaticBody3D + CollisionShape3D) comme ENFANTS de region …
	var nm: NavigationMesh = NavigationMesh.new()
	nm.agent_radius = 0.5
	nm.agent_height = 2.0                   # multiple de cell_height (0.25), sinon avertissement
	nm.geometry_parsed_geometry_type = NavigationMesh.PARSED_GEOMETRY_STATIC_COLLIDERS
	region.navigation_mesh = nm
	region.bake_finished.connect(_on_bake_finished)
	region.bake_navigation_mesh(false)      # false = synchrone ; true (défaut) = thread, attendre bake_finished
```
`PARSED_GEOMETRY_STATIC_COLLIDERS` (formes de collision, filtrées par `nm.geometry_collision_mask`) : rapide.
`PARSED_GEOMETRY_MESH_INSTANCES` / `BOTH` (défaut) : relit les maillages GPU → avertissement « had to parse
RenderingServer meshes at runtime » et lenteur. À l'exécution, toujours STATIC_COLLIDERS ou la voie B.

**B) Depuis une géométrie fournie en code** (terrain procédural, voxels…) — recette vérifiée :
```gdscript
extends Node3D

signal nav_ready

var region: NavigationRegion3D


func _ready() -> void:
	region = NavigationRegion3D.new()
	add_child(region)
	var nm: NavigationMesh = NavigationMesh.new()
	nm.agent_radius = 0.5
	nm.agent_height = 2.0
	var src: NavigationMeshSourceGeometryData3D = NavigationMeshSourceGeometryData3D.new()
	var floor_faces: PackedVector3Array = PackedVector3Array([
		Vector3(-20, 0, -20), Vector3(20, 0, -20), Vector3(20, 0, 20),
		Vector3(-20, 0, -20), Vector3(20, 0, 20), Vector3(-20, 0, 20)])
	src.add_faces(floor_faces, Transform3D.IDENTITY)          # triangles, 3 sommets chacun
	var wall: BoxMesh = BoxMesh.new()
	wall.size = Vector3(1, 2, 20)
	src.add_mesh_array(wall.get_mesh_arrays(), Transform3D(Basis.IDENTITY, Vector3(0, 1, 0)))
	NavigationServer3D.bake_from_source_geometry_data(nm, src, _on_baked.bind(nm))


func _on_baked(nm: NavigationMesh) -> void:
	region.navigation_mesh = nm
	await wait_region_in_map(region)
	nav_ready.emit()


## Attend que la carte contienne vraiment le nouveau maillage de `reg` (constaté : ~3 images physiques).
func wait_region_in_map(reg: NavigationRegion3D) -> void:
	var map: RID = reg.get_navigation_map()
	var reg_it: int = NavigationServer3D.region_get_iteration_id(reg.get_rid())
	while NavigationServer3D.region_get_iteration_id(reg.get_rid()) == reg_it:
		await get_tree().physics_frame
	var map_it: int = NavigationServer3D.map_get_iteration_id(map)
	while NavigationServer3D.map_get_iteration_id(map) == map_it:
		await get_tree().physics_frame
```
`bake_from_source_geometry_data` est synchrone (le callback part tout de suite) ; `…_async` pour un thread.
`add_mesh(mesh, xform)` marche aussi mais relit le GPU (même avertissement) : préférer `add_mesh_array` / `add_faces`.
`NavigationServer3D.parse_source_geometry_data(nm, src, noeud_racine)` remplit `src` depuis une scène (racine dans l'arbre).

## Synchronisation de la carte (piège n°1)
- Les changements (région ajoutée, maillage remplacé) ne sont pris qu'aux synchros de **fin d'image physique**, et la
  région se synchronise elle-même avant la carte. Constaté : région assignée → chemin vide pendant 4 images.
- Requête trop tôt → `ERROR: … map query failed because it was made before first map synchronization` et `[]`.
- Attendre avec `wait_region_in_map` (ci-dessus). Un seul `await NavigationServer3D.map_changed` NE suffit PAS
  (constaté : la première synchro arrive sans la région). `map_force_update` est déprécié en 4.8 : ne pas l'utiliser.
- `NavigationAgent3D` recalcule seul son chemin quand la carte change : on peut lui donner sa cible tout de suite.

## Requêtes directes
```gdscript
	var map: RID = get_world_3d().navigation_map
	var path: PackedVector3Array = NavigationServer3D.map_get_path(map, depart, arrivee, true)  # true = optimisé
	var p: Vector3 = NavigationServer3D.map_get_closest_point(map, position_quelconque)
```

## Suivi de chemin avec évitement (CharacterBody3D) — vérifié : contourne un mur et s'arrête
```gdscript
extends CharacterBody3D

@export var speed: float = 5.0

@onready var _agent: NavigationAgent3D = $NavigationAgent3D


func _ready() -> void:
	_agent.avoidance_enabled = true
	_agent.radius = 0.5
	_agent.max_speed = speed
	_agent.velocity_computed.connect(_on_velocity_computed)
	_agent.navigation_finished.connect(func() -> void: print("arrivé"))


func go_to(target: Vector3) -> void:
	_agent.target_position = target


func _physics_process(_delta: float) -> void:
	if _agent.is_navigation_finished():
		return
	var next: Vector3 = _agent.get_next_path_position()
	var dir: Vector3 = global_position.direction_to(next)
	dir.y = 0.0
	_agent.velocity = dir.normalized() * speed   # avec évitement : on PROPOSE une vitesse…


func _on_velocity_computed(safe_velocity: Vector3) -> void:
	velocity = safe_velocity                     # … et on bouge avec la vitesse sûre
	move_and_slide()
```
Sans évitement (`avoidance_enabled = false`) : `velocity_computed` n'est pas émis → faire `velocity = …;
move_and_slide()` directement dans `_physics_process`.
Signaux utiles : `navigation_finished`, `target_reached`, `waypoint_reached(details)`, `path_changed`.
Autres : `is_target_reachable()`, `distance_to_target()`, `get_current_navigation_path()`, `get_final_position()`.

## Pièges (constatés)
- **Origine du corps aux pieds** : les points du chemin sont près du sol (≈ +0.5 m à cause de `cell_height`).
  Avec une capsule centrée à y = 1 et `path_desired_distance` petit, l'agent ne valide jamais le point et reste bloqué.
  → Décaler la `CollisionShape3D` (`position.y = 1.0`) pour que l'origine soit aux pieds, garder
  `path_desired_distance` et `target_desired_distance` ≥ 0.5 (défaut 1.0).
- Bake/parse avec une racine hors de l'arbre → « The root node needs to be inside the SceneTree » et 0 polygone.
- Vérifier le résultat : `nm.get_polygon_count() > 0`.
- Obstacle mobile : `NavigationObstacle3D` (`radius`, `velocity`, `avoidance_enabled`) agit sur l'évitement des
  agents ; `affect_navigation_mesh = true` le fait creuser le maillage au prochain bake seulement.
- Agents sur couches différentes : `navigation_layers` (région ↔ agent) et `avoidance_layers` / `avoidance_mask`.
- Planète sphérique : le navmesh Recast suppose +Y haut ; pour marcher sur une sphère, une région par zone
  locale orientée, ou un pathfinding maison (A*, `AStar3D`) sur une grille.
