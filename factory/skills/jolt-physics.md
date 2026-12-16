---
titre: Physique Jolt (Godot 4.8 intégré)
description: Pour tout corps physique (RigidBody3D, CharacterBody3D, Area3D, rayons), couches/masques, gravité de planète, intégrateur personnalisé, et ce qui change avec Jolt par rapport à GodotPhysics.
fichiers: ["game/src/entities/**", "game/src/world/**"]
mots: [RigidBody3D, CharacterBody3D, Area3D, Jolt, _integrate_forces, move_and_slide, collision_layer, collision_mask, intersect_ray, physique]
---
# Physique Jolt (moteur intégré de Godot 4.8) — recettes vérifiées en headless

Le projet l'active déjà : `project.godot` › `[physics]` `3d/physics_engine="Jolt Physics"` (réservé, ne pas toucher).
Vérifier en jeu : `ProjectSettings.get_setting("physics/3d/physics_engine")` → `"Jolt Physics"`.
Ce ne sont PAS des classes à part : on utilise les nœuds habituels (`RigidBody3D`, `StaticBody3D`, `CharacterBody3D`,
`Area3D`, `CollisionShape3D`), Jolt est dessous. Il n'existe pas de `JoltRigidBody3D` ni de `JoltPhysicsServer3D` à scripter.
Réglages propres à Jolt : `ProjectSettings` › `physics/jolt_physics_3d/*` (réservés au ticket d'architecture).

## Ce qui diffère de GodotPhysics (docs 4.8)
- **Vitesse plafonnée** : `physics/jolt_physics_3d/limits/max_linear_velocity` = **500 m/s** (et `max_angular_velocity`
  ≈ 47 rad/s). Constaté : un RigidBody3D lancé à 2000 m/s retombe à 500. Jeu spatial rapide → relever ce réglage
  (ticket architecture) OU déplacer le vaisseau soi-même (corps cinématique / origine flottante).
- `WorldBoundaryShape3D` n'est **pas infini** : boîte de `limits/world_boundary_shape_size` = 2000 m. Préférer une boîte.
- Joints : `solver_priority`, la plupart des paramètres « softness/restitution/damping » de Hinge/Slider/ConeTwist
  sont **ignorés** ; `Generic6DOFJoint3D` a des cibles angulaires et limites de force réservées à Jolt.
- `PhysicsServer3D.BODY_PARAM`… seuils de sommeil par corps ignorés ; `custom_solver_bias` sans effet.
- `SoftBody3D` : bien plus fiable sous Jolt. Rayons : face_index seulement si `queries/enable_ray_cast_face_index`.
- `HeightMapShape3D` et `ConcavePolygonShape3D` (trimesh) : OK pour le statique ; un trimesh sur un RigidBody3D
  dynamique est à éviter (utiliser `ConvexPolygonShape3D` ou des primitives).

## Couches et masques
`collision_layer` = ce que je SUIS, `collision_mask` = ce que je DÉTECTE (bits ; couche n = `1 << (n - 1)`).
Définir les constantes dans la config du jeu (`src/core/`), jamais de nombres magiques. Aides :
`set_collision_layer_value(n, true)`, `set_collision_mask_value(n, true)` (n de 1 à 32).

## Recette — sol statique, objet dynamique, personnage, rayon
```gdscript
const LAYER_WORLD: int = 1 << 0
const LAYER_PLAYER: int = 1 << 1
const LAYER_PROPS: int = 1 << 2


func _make_floor(parent: Node3D) -> StaticBody3D:
	var body: StaticBody3D = StaticBody3D.new()
	body.collision_layer = LAYER_WORLD
	body.collision_mask = 0
	var cs: CollisionShape3D = CollisionShape3D.new()
	var box: BoxShape3D = BoxShape3D.new()
	box.size = Vector3(50, 1, 50)
	cs.shape = box
	body.add_child(cs)
	body.position = Vector3(0, -0.5, 0)
	parent.add_child(body)
	return body


func _make_ball(parent: Node3D) -> RigidBody3D:
	var ball: RigidBody3D = RigidBody3D.new()
	ball.mass = 2.0
	ball.collision_layer = LAYER_PROPS
	ball.collision_mask = LAYER_WORLD | LAYER_PROPS
	ball.contact_monitor = true          # requis pour body_entered…
	ball.max_contacts_reported = 4       # … et > 0
	ball.body_entered.connect(func(other: Node) -> void: print("choc ", other.name))
	var cs: CollisionShape3D = CollisionShape3D.new()
	var sph: SphereShape3D = SphereShape3D.new()
	sph.radius = 0.5
	cs.shape = sph
	ball.add_child(cs)
	ball.position = Vector3(0, 5, 0)
	parent.add_child(ball)
	return ball
```
Personnage (`extends CharacterBody3D`, forme `CapsuleShape3D` radius 0.4 height 1.8) :
```gdscript
func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity += get_gravity() * delta    # gravité effective (zones Area3D comprises)
	else:
		velocity.x = 3.0
	move_and_slide()
```
Rayon (dans `_physics_process`) :
```gdscript
	var space: PhysicsDirectSpaceState3D = get_world_3d().direct_space_state
	var q: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(from, to, LAYER_WORLD)
	var hit: Dictionary = space.intersect_ray(q)   # {} si rien ; sinon "position", "normal", "collider", …
	if not hit.is_empty():
		var p: Vector3 = hit["position"]
```

## Recette — gravité de planète
A) Sans code de physique : une `Area3D` ponctuelle.
```gdscript
	var field: Area3D = Area3D.new()
	field.gravity_space_override = Area3D.SPACE_OVERRIDE_REPLACE
	field.gravity_point = true
	field.gravity_point_center = Vector3.ZERO      # LOCAL à l'Area3D
	field.gravity_point_unit_distance = 100.0      # vaut `gravity` à 100 m, décroît en 1/r² ensuite
	field.gravity = 9.8
	# + un CollisionShape3D (SphereShape3D de rayon = sphère d'influence)
```
Constaté : à 200 m, `get_gravity()` ≈ (−2.45, 0, 0) = 9.8/4. La toute première image utilise encore la gravité par défaut.
B) Intégrateur personnalisé : tout est à ta charge (ni gravité ni amortissement appliqués).
```gdscript
class_name RadialBody
extends RigidBody3D

@export var center: Vector3 = Vector3.ZERO
@export var mu: float = 4.0e5


func _ready() -> void:
	custom_integrator = true


func _integrate_forces(state: PhysicsDirectBodyState3D) -> void:
	var to_c: Vector3 = center - state.transform.origin
	var r2: float = maxf(to_c.length_squared(), 1.0)
	state.linear_velocity += to_c.normalized() * (mu / r2) * state.step
```
Sans `custom_integrator`, `_integrate_forces` est aussi appelée mais Godot ajoute gravité + amortissement ensuite.
Pour pousser : `apply_central_force(f)` (continu, à chaque image), `apply_central_impulse(i)` (instantané),
`apply_force(f, point_relatif)`, `apply_torque(t)`. Dans `_integrate_forces` : `state.apply_central_force(f)`.

## Pièges
- **Amortissement par défaut** (`physics/3d/default_linear_damp` = 0.1) : un objet « dans le vide » ralentit. Pour
  l'espace : `linear_damp_mode = RigidBody3D.DAMP_MODE_REPLACE` et `linear_damp = 0.0` (idem angular).
- Un corps immobile **s'endort** (`sleeping` passe à true) : une collision, `apply_force` ou `apply_impulse` le réveillent
  (doc). Corps piloté en continu : `can_sleep = false`, ou `sleeping = false` pour le réveiller.
- Ne jamais écrire `position`/`global_position` d'un RigidBody3D chaque image : utiliser des forces, ou
  `freeze = true` + `freeze_mode = RigidBody3D.FREEZE_MODE_KINEMATIC`, ou modifier `state.transform` dans `_integrate_forces`.
- Objets rapides et fins : `continuous_cd = true`.
- `body_entered` muet tant que `contact_monitor` est false ou `max_contacts_reported` vaut 0.
- Requêtes d'espace (`direct_space_state`) : seulement dans `_physics_process`, pas dans `_ready`.
- Pas de nom Godot 3 : `KinematicBody`, `RigidBody`, `move_and_slide(velocity, up)` n'existent plus ; en 4.x
  `move_and_slide()` est sans argument et lit `velocity`, `up_direction`.
- Échelle non uniforme sur une forme de collision : à éviter (modifier la taille de la forme, pas le `scale`).
- Grandes distances (> quelques km de l'origine) : précision float → origine flottante (recentrer le monde).
