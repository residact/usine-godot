---
titre: Modèles 3D (sculta → gltfpack → .glb → Godot)
description: Pour créer un modèle 3D en script sculta avec tools/asset.sh (outil godot_asset), puis l'utiliser dans Godot — repère, échelle, matériaux, collisions depuis le maillage, LOD.
fichiers: ["game/assets/**", "*.sculta", "*.glb"]
mots: [sculta, gltfpack, glb, glTF, godot_asset, asset.sh, MeshInstance3D, create_convex_shape, create_trimesh_shape, "modèle 3D"]
---
# Modèles 3D du projet — chaîne vérifiée de bout en bout

## La chaîne
`tools/asset.sh game/assets/sculta/vaisseau.sculta [nom]` (outil **godot_asset** pour l'ouvrier) :
1. `sculta eval --scene --critique --out .cache/assets/<nom>.raw.glb --render .cache/assets/<nom>.png --view quad --size 768`
2. `.bin/gltfpack -i <raw> -o game/assets/models/<nom>.glb -noq` (optimisation, sans quantification)
3. Aperçu 4 vues `.cache/assets/<nom>.png` (F = face, R = droite, T = dessus, ISO) : le REGARDER.
Le `.glb` est importé par Godot au prochain `tools/check.sh` (étape import).
Langage sculta : `"$(dirname "$(readlink -f .bin)")/factory/node_modules/.bin/sculta" spec` (+ `--topic deform|curves|uv|remesh|scene`).
Codes de sortie sculta : 0 OK, 1 erreur de script (avec `ERR: line N: …`), 3 maillage non étanche (`--strict`).

## Écrire un .sculta (exemple vérifié)
```
# Z en haut, unités en mètres. Le nez vers +Y deviendra l'avant (-Z) dans Godot.
coque = box(1.2, 4, 0.6) | bevel(all, 0.1) | mat("coque", color=(0.7,0.72,0.75), metallic=0.6, roughness=0.4)
nez = cone(0.5, 0.05, 1.2, axis=y, at=(0, 2.6, 0)) | mat("coque", color=(0.7,0.72,0.75), metallic=0.6, roughness=0.4)
cockpit = sphere(0.35, at=(0, 0.8, 0.35)) | mat("verre", color=(0.2,0.5,0.9), roughness=0.1)
moteur = cyl(0.3, 0.6, axis=y, at=(0, -2.2, 0)) | mat("moteur", color=(0.2,0.2,0.22), emissive=(1,0.4,0.1))
```
- Chaque `nom = …` est une pièce ; `_nom` = aide locale non exportée. `mat(...)` est une OPÉRATION à chaîner avec `|`
  (`mat("x")` seul en tête de ligne → `ERR: mat(): expected mesh`).
- Primitives : `box(sx,sy,sz)`, `cyl(r,h)`, `cone(r0,r1,h)`, `sphere(r)`, `torus(R,r)`, `revolve`, `extrude2d`, `loft`,
  `tube`… ; options `at=(x,y,z)`, `rot=(rx,ry,rz)`, `axis=x|y|z`. Opérations : `add`, `cut`, `mirror(x)`, `array`,
  `radial`, `bevel(edges,w)`, `smooth()`, `move`, `rot`, `scale`.
- `--critique` signale les interpénétrations (`lint[WARN|PART_INTERSECTION]`) : avertissement, pas une erreur.

## Ce que Godot reçoit (constaté sur l'exemple)
- **Repère** : sculta Z-haut → Godot Y-haut ; sculta +Y → Godot **−Z** (l'avant). Nez à y=3.2 sculta → z=−3.2 Godot.
- **Échelle** : 1 unité sculta = 1 m = 1 unité Godot (coque 4 m → AABB de 4 m). Ne pas mettre `scale` sur le nœud.
- **Une seule pièce** : `gltfpack` (sans `-kn`) FUSIONNE toutes les pièces en UN `MeshInstance3D` nommé `Mesh`, avec une
  surface par matériau (ici 3). Les noms de pièces et les `pivot()` sont perdus. Pièce mobile (tourelle, roue, porte)
  → un `.sculta` (donc un `.glb`) séparé, assemblé dans une scène Godot.
- **Origine** : le (0,0,0) sculta devient l'origine du nœud. Pour un objet posé au sol, construire la géométrie à z ≥ 0.
- **Matériaux** : chaque `mat()` → `StandardMaterial3D` (albedo, metallic, roughness ; `emissive` → `emission_enabled`).
  Remplacer à l'exécution : `mi.set_surface_override_material(i, mat)` ou `mi.material_override = mat`.
- Import Godot par défaut (`.glb.import`) : `meshes/generate_lods=true` (LOD automatiques, rien à coder),
  `meshes/create_shadow_meshes=true`, `nodes/root_scale=1.0`.

## Utiliser le modèle en GDScript (vérifié)
```gdscript
class_name ModelUtil
extends RefCounted


## Instancie un .glb ; null si le chemin est faux.
static func instantiate(path: String) -> Node3D:
	var scene: PackedScene = load(path) as PackedScene
	if scene == null:
		push_error("modèle introuvable : " + path)
		return null
	return scene.instantiate() as Node3D


## Ajoute à `body` une forme convexe par MeshInstance3D du modèle (corps mobiles).
static func add_convex_shapes(model: Node3D, body: CollisionObject3D) -> void:
	for node: Node in model.find_children("*", "MeshInstance3D", true, false):
		var mi: MeshInstance3D = node as MeshInstance3D
		var cs: CollisionShape3D = CollisionShape3D.new()
		cs.shape = mi.mesh.create_convex_shape(true, true)
		cs.transform = relative_transform(model, mi)
		body.add_child(cs)


## Transformée de `node` dans le repère de `ancestor` (marche hors de l'arbre, sans global_transform).
static func relative_transform(ancestor: Node3D, node: Node3D) -> Transform3D:
	var t: Transform3D = node.transform
	var p: Node = node.get_parent()
	while p != null and p != ancestor:
		if p is Node3D:
			t = (p as Node3D).transform * t
		p = p.get_parent()
	return t
```
Usage : `var ship: Node3D = ModelUtil.instantiate("res://assets/models/vaisseau.glb")`, `body.add_child(ship)`,
`ModelUtil.add_convex_shapes(ship, body)`. Vérifié : un rayon vers l'avant touche la coque convexe à z ≈ −3.19.
Collisions :
- Corps mobile (RigidBody3D, CharacterBody3D) : `mesh.create_convex_shape(true, true)` (convexe, simplifiée) ou mieux
  une primitive (`BoxShape3D`, `CapsuleShape3D`) dimensionnée sur l'AABB (`mi.get_aabb()`).
- Décor statique : `mesh.create_trimesh_shape()` (ConcavePolygonShape3D) sur un `StaticBody3D`, ou
  `mi.create_trimesh_collision()` qui crée lui-même le StaticBody3D enfant.
- Forme concave pour un objet mobile : `mi.create_multiple_convex_collisions()` (décomposition).

## Pièges
- `global_transform` d'un nœud hors de l'arbre → `ERROR: !is_inside_tree()` : utiliser `relative_transform` ou attendre `add_child`.
- `.glb` modifié mais vieux rendu : il faut un import (`tools/check.sh`) ; le `.glb.import` est à committer avec le `.glb`.
- Pas de `surface_get_lods()` en GDScript : les LOD d'import sont gérés par le moteur (`lod_bias` sur l'instance) ;
  distance d'affichage : `visibility_range_end` (GeometryInstance3D).
- Textures : sculta ne peint pas de texture (couleurs `mat`, couleurs de sommets `vcolor(...)`, UV `unwrap()`) ; une
  texture procédurale vient de Material Maker (skill `material-maker`).
- Taille de fichier : `-noq` garde des flottants (gros mais sans extension `KHR_mesh_quantization`).
- sculta, constaté (0.4.7) :
  - `b | mirror(x)` renvoie l'original ET son symétrique (2 composantes) : ne pas ajouter l'original une seconde fois ;
  - une variable dont le nom commence par `_` est un intermédiaire : elle n'est pas exportée avec `--scene` ;
  - profil de côté (points `(y, z)`) extrudé selon X : `extrude2d(pts, -l, l) | rot(90,0,90)` ; profil de face
    (points `(x, z)`) extrudé selon Y : `extrude2d(pts, -l, l) | rot(90,0,0)` ;
  - silhouette exacte : `volume | intersect(prisme)` (ex. un loft arrondi un peu trop grand, coupé par le prisme du
    profil de côté) ; c'est ce que fournit `.cache/references/silhouettes.sculta` après `mesurer_references`.

```
_aile = box(2, 1, 0.1, at=(2, 0, 0))
ailes = _aile | mirror(x) | mat("aile", color=(0.9,0.5,0.2))           # x de -3 à 3, deux ailes
_prof = extrude2d([(0,0),(4,0),(4,1),(0,1)], -0.5, 0.5) | rot(90,0,90)  # profil (y, z) épais en x
cote = _prof | intersect(box(0.6, 10, 10)) | mat("coque", color=(0.8,0.8,0.8))  # x ±0.3, y 0..4, z 0..1
```
