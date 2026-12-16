---
titre: Scènes Godot 4 (.tscn à la main ou construites en code)
description: Pour créer ou modifier une scène .tscn en texte, instancier des sous-scènes, relier des signaux et des exports de nœuds, ou construire une scène depuis GDScript ; quand préférer l'un ou l'autre.
fichiers: ["game/**/*.tscn", "game/**/*.tres", "game/src/main.gd"]
mots: [tscn, PackedScene, instantiate, ext_resource, sub_resource, scène, intégration, NodePath]
---
Tout ce qui suit a été chargé et testé (GUT) sous Godot 4.8. ATTENTION : beaucoup d'erreurs de .tscn ne sont que des
**WARNING** → `run_check` peut passer avec une scène cassée. Toujours un test d'intégration qui instancie la scène.

## Format texte Godot 4.8 (format=3)
```
[gd_scene format=3]

[ext_resource type="Script" path="res://src/world/arena.gd" id="1_arena"]
[ext_resource type="PackedScene" path="res://src/entities/ship.tscn" id="2_ship"]

[sub_resource type="BoxMesh" id="BoxMesh_ground"]
size = Vector3(40, 1, 40)

[sub_resource type="Environment" id="Env_1"]
background_mode = 1
background_color = Color(0.05, 0.07, 0.15, 1)

[node name="Arena" type="Node3D" node_paths=PackedStringArray("ship", "hud_label")]
script = ExtResource("1_arena")
target_path = NodePath("Ship")
ship = NodePath("Ship")
hud_label = NodePath("Hud/Label")

[node name="WorldEnvironment" type="WorldEnvironment" parent="."]
environment = SubResource("Env_1")

[node name="Sun" type="DirectionalLight3D" parent="."]
unique_name_in_owner = true
transform = Transform3D(1, 0, 0, 0, 0.707, 0.707, 0, -0.707, 0.707, 0, 5, 0)

[node name="Ground" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, -1, 0)
mesh = SubResource("BoxMesh_ground")

[node name="Ship" parent="." groups=["ships"] instance=ExtResource("2_ship")]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 0, -3)
ship_id = 5

[node name="Mesh" parent="Ship"]
visible = false

[node name="Hud" type="CanvasLayer" parent="."]

[node name="Label" type="Label" parent="Hud"]
offset_right = 200.0
offset_bottom = 30.0
text = "PV"

[connection signal="hull_changed" from="Ship" to="." method="_on_ship_hull_changed"]
```
Ordre obligatoire : en-tête, `ext_resource`, `sub_resource`, `node` (parent avant enfants), `connection`.

## Règles
- En-tête : `[gd_scene format=3]`. `load_steps` est inutile (Godot 4.8 ne l'écrit plus). Godot 4.8 ajoute
  `unique_id=…` aux nœuds quand IL sauvegarde : ne pas en inventer, ils sont facultatifs.
- **uid** : ne jamais inventer `uid="uid://…"`. Un uid faux = WARNING « invalid UID … using text path instead »
  (ça marche par le chemin, mais c'est du bruit). Le chemin `path="res://…"` suffit. Les `.uid` créés à côté
  des `.gd` par l'import sont normaux (à garder dans le commit).
- `id` d'un `ext_resource` / `sub_resource` : chaîne libre unique dans le fichier (`"1_arena"`, `"BoxMesh_ground"`),
  référencée par `ExtResource("1_arena")` / `SubResource("BoxMesh_ground")`. Un `SubResource` non déclaré (ou déclaré
  APRÈS son usage) = la scène ne se charge pas (`Parse Error: Invalid parameter`).
- Racine : SANS `parent`. Enfant direct : `parent="."`. Petit-enfant : `parent="Hud"`, puis `parent="Hud/Label"`.
  Le chemin ne contient JAMAIS le nom de la racine : `parent="Arena/Hud"` = « Parent path … has vanished » (WARNING
  seulement, le nœud est mal placé ou perdu).
- `type=` : nom de classe Godot 4 (`Node3D`, `MeshInstance3D`…). Le script doit hériter de ce type : script
  `extends CharacterBody3D` sur un `type="Node3D"` = « Script inherits from native type 'CharacterBody3D', so it can't
  be assigned to an object of type 'Node3D' » et le script n'est PAS attaché.
- Sous-scène : `[node name="Ship" parent="." instance=ExtResource("2_ship")]` SANS `type=`. Ses propriétés
  (`ship_id = 5`) écrasent celles de la sous-scène. Modifier un enfant de la sous-scène :
  `[node name="Mesh" parent="Ship"]` + propriétés.
- **Export de nœud** (`@export var ship: ShipBody`) : valeur `ship = NodePath("Ship")` ET le nom dans
  `node_paths=PackedStringArray("ship", …)` de l'en-tête du nœud. Sans `node_paths`, la variable reste `null` sans
  aucune erreur. Un `@export var target_path: NodePath` n'en a pas besoin.
- Nom unique : `unique_name_in_owner = true` puis `%Sun` / `get_node("%Sun")` depuis le script de la scène.
- Groupes : `groups=["ships"]` dans l'en-tête du nœud. Connexion : `[connection signal="s" from="Ship" to="." method="_on_x"]`
  (chemins relatifs à la racine ; la méthode doit exister dans le script de `to`).
- Valeurs : `Vector3(1, 2, 3)`, `Color(r, g, b, a)`, `Transform3D(` 9 valeurs de base, puis 3 d'origine `)`,
  `NodePath("A/B")`, `PackedStringArray("a")`, `ExtResource("id")`, `SubResource("id")`, floats `30.0`.
  Matériau par surface : `surface_material_override/0 = SubResource("Mat_1")`.
- Les noms de types Godot 3 (`type="Spatial"`) sont parfois convertis en silence au chargement : n'en écris pas quand même.

## Construire en code (quand préférer)
`.tscn` texte : structure fixe, visible par l'humain dans l'éditeur, petites scènes (≤ ~15 nœuds), réglages
d'exports. Code : nombres de nœuds variables (astéroïdes, tuiles), contenu généré, positions issues de la config.
Combinaison courante : une scène `.tscn` minimale + un script qui instancie le reste dans `_ready`.
```gdscript
extends Node3D
## Module d'intégration : instancie les vaisseaux décrits par la configuration.

const SHIP_SCENE: PackedScene = preload("res://src/entities/ship.tscn")

var ships: Array[ShipBody] = []


func spawn(count: int, spacing: float) -> void:
	for i: int in count:
		var ship: ShipBody = SHIP_SCENE.instantiate()
		ship.name = "Ship%d" % i
		ship.ship_id = i
		ship.position = Vector3(i * spacing, 0.0, 0.0)  # propriétés AVANT add_child : _ready les voit
		add_child(ship)
		ship.hull_changed.connect(_on_hull_changed.bind(i))
		ships.append(ship)


func _on_hull_changed(value: int, ship_index: int) -> void:
	print("vaisseau %d : %d" % [ship_index, value])
```
- `instantiate()` (jamais `instance()`), `add_child(n)`, `queue_free()` pour retirer un nœud de l'arbre.
- `_ready` d'un enfant s'exécute dans `add_child` si le parent est déjà dans l'arbre ; les `@onready` ne sont valides
  qu'après. Pendant un signal physique / `_ready` du parent : `add_child.call_deferred(n)` si Godot se plaint d'un arbre occupé.
- Changer de scène : `get_tree().change_scene_to_file("res://…tscn")` ou `change_scene_to_packed(scene)`.

## Sauvegarder une scène générée en .tscn
```gdscript
var level := Node3D.new()
level.name = "Level"
var ground := MeshInstance3D.new()
ground.name = "Ground"
ground.mesh = PlaneMesh.new()
level.add_child(ground)
ground.owner = level  # sans owner, le nœud n'est PAS sauvegardé
var packed := PackedScene.new()
var err := packed.pack(level)
if err == OK:
	err = ResourceSaver.save(packed, "res://gen/level.tscn")
level.free()
```
Dans un script `extends SceneTree` (outil lancé par `godot --headless -s`), ne nomme pas une variable `root` : elle
masque `SceneTree.root` (erreur « shadowing an already-declared property »).

## Vérifier une scène
1. `run_check` (charge chaque `.tscn` ; mais parent invalide, `node_paths` manquant, uid faux ne sont que des warnings).
2. Un test `game/tests/integration/test_<scène>.gd` : `var s: Arena = ARENA.instantiate()`, `add_child_autofree(s)`,
   puis `assert_not_null` sur chaque nœud/export attendu, `is_in_group`, et un signal relié qui produit son effet.
3. Le rendu : un scénario dans `game/scenarios/` + `godot_screenshot` (skill `scenarios-captures`).
