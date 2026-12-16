---
titre: GDScript Godot 4.8 typé (avertissements = erreurs)
description: À lire avant d'écrire ou de corriger tout fichier .gd — typage strict, pièges qui cassent le chargement, signaux/await/lambdas, Resources, autoloads, table Godot 3 → Godot 4.
fichiers: ["game/src/**/*.gd", "game/tests/**/*.gd"]
mots: [GDScript, class_name, "@export", "@onready", await, signal, autoload, Resource]
---
Toutes les règles et recettes ci-dessous ont été exécutées sous Godot 4.8 avec le `project.godot` de l'usine
(avertissements réglés à 2 = **erreur de chargement** : le script entier ne se charge plus, tous ses tests disparaissent).

## 1. Ce qui fait échouer le chargement (messages réels)
| Code fautif | Message | Correction |
|---|---|---|
| `var x = 3` | `Variable "x" has no static type` | `var x: int = 3` ou `var x := 3` |
| `func f(x):` / `func f():` | `Parameter "x" has no static type` / `no static return type` | `func f(x: int) -> void:` |
| `var x := d["a"]` (Dictionary non typé), `var x := arr[0]` (Array non typé) | `Cannot infer the type of "x" variable because the value doesn't have a set type` | `var x: int = d["a"]` |
| `var m := max(a, b)`, `abs(x)`, `d.get("k", 0)`, `arr.pick_random()`, `arr.front()` | `The variable type is being inferred from a Variant value` | `maxf/maxi`, `absf/absi`, `clampf/clampi`, `minf/mini`, `signf`… ou type explicite `var v: int = d.get("k", 0)` |
| `for k in d.keys():` (tableau non typé) | `"for" iterator variable "k" has no static type` | `for k: String in d.keys():` |
| `var x: int = 1` jamais lu (même avec `x += 1`) | `The local variable "x" is declared but never used` | la lire, la supprimer, ou `_x` |
| `var _x: int` membre privé jamais lu | `The class variable "_x" is declared but never used` | idem |
| `var max: int`, paramètre `range`, `var str`, `var wrap` | `has the same name as a built-in function` | `max_value`, `count`, `text`, `wrapped` |
| paramètre `speed` alors que la classe a `var speed` | `is shadowing an already-declared variable` | `p_speed` / `new_speed` |
| `var position := …` dans un `Node3D` | `shadowing an already-declared property in the base class` | `target_pos` |
| `s = 1` sur une variable d'enum | `Integer used when an enum value is expected` | `s = raw as State` ou `State.RUN` |
| `var x: int` puis `x += 1` | `modified with the compound-assignment operator "+=" but was not previously initialized` | `var x: int = 0` |
| `var v := 1 if b else "x"` | `Values of the ternary operator are not mutually compatible` | même type des deux côtés |
| `a == 1` seul sur une ligne | `Standalone expression` | supprimer |
| `var n: Node = $A` (membre) | `The default value uses "$"…` | `@onready var n: Node = $A` |
| `@export @onready var n: Node` | `"@onready" will set the default value after "@export"` | l'un ou l'autre |
| `class_name Events` dans un script autoload `Events` | `Class "Events" hides an autoload singleton` | pas de `class_name` dans un autoload |
| `class Ship:` (classe interne, ex. dans `Cfg`) alors qu'un script a `class_name Ship` | `Class "Ship" hides a global script class` | noms distincts : `Cfg.Ship` + `class_name ShipBody` |

**Piège `wrap`/`clamp`/`lerp`…** : déclarer `func wrap(x: int) -> int` se charge, mais un appel `wrap(1)` dans la classe
appelle la fonction GLOBALE (`Too few arguments for "wrap()" call. Expected at least 3`). Ne nomme jamais une méthode,
une variable ou un paramètre comme une fonction globale (`wrap min max clamp lerp abs sign snapped remap range str print
load floor round ceil step`). Si un contrat impose ce nom : appeler `self.wrap(1)` ou `MaClasse.wrap(1)` (statique).

Avertissements seulement (pas bloquants ici) : `unused_parameter` (préfixer `_delta`), `integer_division` (`5 / 2` vaut
`2` ; écrire `float(a) / float(b)` ou `@warning_ignore("integer_division")` sur la ligne avant), `missing_await`.
Les erreurs de **type à l'exécution** (ex. `hit.emit("x")` pour `signal hit(dmg: int)`) ne sont PAS vues au chargement :
seuls les tests les attrapent.

## 2. Inférence `:=` : sûre / dangereuse
Sûre : littéraux, constructeurs (`Vector3(…)`, `Foo.new()`), méthodes typées de l'API (`v.length()`, `get_node("A")` → Node,
`$A` → Node, `create_tween()`, `clampf`, `lerpf`, `randf_range`, `load()` → Resource), `x as Label`, élément d'un
`Array[int]` (`a[0]`). Dangereuse (Variant) : `max/min/abs/clamp/lerp/sign` génériques, `Dictionary` ou `Array` non typés,
`JSON.parse_string`, `.get()`, `pick_random()`, `front()`, `back()`, `pop_back()`, `Callable.call()`.
`Array[int].map()` rend un `Array` NON typé : `var b: Array[int] = a.map(…)` plante À L'EXÉCUTION (« Trying to assign
an array of type "Array" to a variable of type "Array[int]" ») → `b.assign(a.map(…))`. `filter()` garde le type.

## 3. Squelette de classe (ordre imposé par gdlint)
```gdscript
class_name ShipBody
extends CharacterBody3D
## Vaisseau : lit ShipConfig, se déplace, annonce sa destruction sur Events.

signal hull_changed(value: int)

enum State { IDLE, FLYING, DEAD }

const DEFAULT_CONFIG: ShipConfig = preload("res://data/ship_default.tres")

@export var config: ShipConfig = DEFAULT_CONFIG
@export var ship_id: int = 0

var state: State = State.IDLE
var hull: int = 0:
	set(value):
		hull = clampi(value, 0, config.hull)
		hull_changed.emit(hull)
var waypoints: Array[Vector3] = []
var _hits_by_source: Dictionary[String, int] = {}

@onready var _mesh: MeshInstance3D = $Mesh
@onready var _label: Label3D = get_node("Label")


func _ready() -> void:
	hull = config.hull
	_label.text = "Vaisseau %d" % ship_id
	hull_changed.connect(_on_hull_changed)
	hull_changed.connect(func(v: int) -> void: _label.text = str(v))


func _physics_process(delta: float) -> void:
	if state != State.FLYING or waypoints.is_empty():
		return
	var to_target: Vector3 = waypoints[0] - global_position
	if to_target.length() < 1.0:
		waypoints.remove_at(0)
		return
	velocity = velocity.move_toward(to_target.normalized() * config.max_speed, config.acceleration * delta)
	move_and_slide()  # Godot 4 : pas d'argument, lit/écrit la propriété velocity


func take_hit(source: String, amount: int) -> void:
	_hits_by_source[source] = _hits_by_source.get(source, 0) + amount
	hull -= amount  # passe par le setter
	if hull == 0 and state != State.DEAD:
		state = State.DEAD
		Events.ship_destroyed.emit(ship_id, global_position)
		await get_tree().create_timer(0.5).timeout
		queue_free()


func set_state_from_int(raw: int) -> void:
	state = raw as State


func _on_hull_changed(value: int) -> void:
	var mat := _mesh.get_active_material(0) as StandardMaterial3D
	if mat != null:
		mat.albedo_color = config.color.lerp(Color.RED, 1.0 - float(value) / float(config.hull))
```
Ordre gdlint : `class_name`, `extends`, `##` doc, signaux, enums, constantes, `static var`, `@export`, variables
publiques, privées (`_x`), `@onready`, puis fonctions. Une `var` après une `func` = erreur gdlint.

## 4. Resource de configuration (nombres réglables)
```gdscript
class_name ShipConfig
extends Resource

@export_range(0.0, 500.0, 0.5, "suffix:m/s") var max_speed: float = 80.0
@export var acceleration: float = 20.0
@export var hull: int = 100
@export var color: Color = Color(0.3, 0.6, 1.0)
@export_enum("Chasseur", "Cargo") var kind: int = 0
```
Fichier `.tres` correspondant (texte) :
```
[gd_resource type="Resource" script_class="ShipConfig" format=3]

[ext_resource type="Script" path="res://src/core/ship_config.gd" id="1_cfg"]

[resource]
script = ExtResource("1_cfg")
max_speed = 80.0
hull = 100
```
Une Resource chargée est PARTAGÉE : `config.duplicate()` avant de la modifier par instance.

## 5. Signaux, await, lambdas, autoloads
- Déclarer typé : `signal score_changed(score: int)` ; émettre `score_changed.emit(3)` ; connecter
  `score_changed.connect(_on_score_changed)`, avec argument lié `sig.connect(_on_hit.bind(3))` (l'argument lié vient
  APRÈS ceux du signal), une fois : `sig.connect(f, CONNECT_ONE_SHOT)`. Déconnecter : `sig.disconnect(f)`, tester `sig.is_connected(f)`.
- `await sig` rend les arguments : `var v: int = await done`. `await get_tree().process_frame`, `await get_tree().physics_frame`,
  `await get_tree().create_timer(0.5).timeout`. Une fonction qui contient `await` est une coroutine : l'appelant doit
  écrire `await f()` s'il veut attendre sa fin.
- Lambda typée : `var sq := func(v: int) -> int: return v * v` puis `sq.call(3)`. Une lambda capture les variables
  locales PAR VALEUR (réassigner une locale capturée dans la lambda n'a pas d'effet dehors) : passe par un membre ou un Array.
- Autoload = nom global (`Events`, `DebugHook`) déclaré dans `project.godot` `[autoload]`, script `extends Node`, SANS `class_name`.
  Bus d'événements : `Events.ship_destroyed.emit(id, pos)` / `Events.ship_destroyed.connect(_on_ship_destroyed)`.
- `class_name` : connu des autres scripts seulement après l'import (`tools/check.sh` et `tools/test.sh` importent d'abord).
- Statique : `static func half(n: int) -> int:` appelée `SaveData.half(7)` ; pas de `self` ni de membre d'instance dedans.

## 6. Variant venu de JSON / Dictionary
```gdscript
static func load_scores(path: String) -> Dictionary[String, int]:
	var out: Dictionary[String, int] = {}
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
	if not parsed is Dictionary:
		return out
	var raw: Dictionary = parsed
	for key: String in raw:
		out[key] = int(raw[key])  # les nombres JSON sont des float
	return out
```

## 7. Godot 3 → Godot 4 (vérifié : l'ancien nom n'existe plus dans 4.8)
| Godot 3 | Godot 4.8 |
|---|---|
| `Spatial`, `KinematicBody`, `RigidBody`, `StaticBody`, `Area` | `Node3D`, `CharacterBody3D`, `RigidBody3D`, `StaticBody3D`, `Area3D` |
| `MeshInstance`, `CollisionShape`, `Camera`, `RayCast` | `MeshInstance3D`, `CollisionShape3D`, `Camera3D`, `RayCast3D` |
| `DirectionalLight`, `OmniLight`, `SpotLight`, `Position3D`/`Position2D` | `DirectionalLight3D`, `OmniLight3D`, `SpotLight3D`, `Marker3D`/`Marker2D` |
| `SpatialMaterial`, `OpenSimplexNoise`, `Particles`, `Sprite`, `KinematicBody2D` | `StandardMaterial3D`, `FastNoiseLite`, `GPUParticles3D`, `Sprite2D`, `CharacterBody2D` |
| `VisualServer`, `PhysicsServer`, `Reference`, `Quat`, `Transform` | `RenderingServer`, `PhysicsServer3D`, `RefCounted`, `Quaternion`, `Transform3D` |
| `PoolVector3Array`, `PoolIntArray`, `PoolRealArray`, `PoolStringArray` | `PackedVector3Array`, `PackedInt32Array`, `PackedFloat32Array`, `PackedStringArray` |
| `File.new()` / `Directory.new()` | `FileAccess.open(path, FileAccess.READ)` / `DirAccess.open(path)` |
| `export var`, `onready var`, `tool`, `setget` | `@export var`, `@onready var`, `@tool`, `var x: int: set(v): … get: …` |
| `yield(obj, "sig")` | `await obj.sig` |
| `connect("s", obj, "m")`, `emit_signal("s", a)` | `s.connect(obj.m)`, `s.emit(a)` |
| `scene.instance()`, `change_scene(p)` | `scene.instantiate()`, `get_tree().change_scene_to_file(p)` |
| `.translation`, `get_world()`, `rect_position`, `hint_tooltip` | `.position`, `get_world_3d()`, `position` (Control), `tooltip_text` |
| `move_and_slide(vel, Vector3.UP)` | `velocity = vel` ; `up_direction = Vector3.UP` ; `move_and_slide()` |
| `deg2rad`, `rad2deg`, `rand_range`, `stepify`, `range_lerp`, `str2var`, `linear_interpolate` | `deg_to_rad`, `rad_to_deg`, `randf_range`, `snapped`, `remap`, `str_to_var`, `lerp` |
| `OS.get_ticks_msec()`, `OS.get_window_size()`, `Engine.editor_hint` | `Time.get_ticks_msec()`, `get_viewport().get_visible_rect().size`, `Engine.is_editor_hint()` |
| `set_shader_param`, `pause_mode`, `find_node`, `funcref(o, "m")` | `set_shader_parameter`, `process_mode`, `find_child`, `Callable(o, "m")` ou `o.m` |
| nœud `Tween` + `interpolate_property` | `var t := create_tween()` ; `t.tween_property(self, "position", v, 0.5)` |
| `space.intersect_ray(from, to)` | `space.intersect_ray(PhysicsRayQueryParameters3D.create(from, to))` (`space = get_world_3d().direct_space_state`) |
| `image.lock()`, `viewport.get_texture().get_data()` | (supprimé), `get_viewport().get_texture().get_image()` |
| `arr.empty()`, `PoolStringArray.join(" ")` | `arr.is_empty()`, `" ".join(arr)` |
Avant tout nom douteux : `godot_api` (référence 4.8), jamais la mémoire.
