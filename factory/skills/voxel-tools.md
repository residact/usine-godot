---
titre: Voxel Tools (Zylann) — terrain voxel, planètes, creusage
description: Pour un terrain voxel (cubes façon Minecraft ou lisse/destructible), une planète sphérique en SDF, un générateur VoxelGeneratorGraph construit en code, ou pour creuser/ajouter de la matière avec VoxelTool.
fichiers: ["game/src/world/**"]
mots: [VoxelTerrain, VoxelLodTerrain, VoxelGeneratorGraph, VoxelGraphFunction, VoxelTool, VoxelViewer, VoxelMesherTransvoxel, VoxelMesherBlocky, VoxelBlockyLibrary, voxel, Transvoxel]
---
# Voxel Tools (GDExtension `game/addons/zylann.voxel`, v1.7x) — vérifié en headless

Référence : `.cache/godot-api/extensions/doc_classes/Voxel*.xml` (descriptions souvent vides : se fier aux signatures).

## Choisir le nœud
| Besoin | Nœud | Mesher | Canal de données |
|---|---|---|---|
| Cubes, édition bloc par bloc | `VoxelTerrain` | `VoxelMesherBlocky` + `VoxelBlockyLibrary` | `VoxelBuffer.CHANNEL_TYPE` (entiers) |
| Lisse, grande distance, LOD, planète | `VoxelLodTerrain` | `VoxelMesherTransvoxel` | `VoxelBuffer.CHANNEL_SDF` (flottants) |
Les deux héritent de `VoxelNode` : `generator`, `mesher`, `stream` (sauvegarde), `get_voxel_tool()`.
**Rien ne se charge sans un `VoxelViewer`** (Node3D, `view_distance`) placé près de la caméra / du joueur.

## Planète lisse — recette vérifiée (maillage + collisions + édition OK en headless)
```gdscript
class_name VoxelPlanet
extends Node3D

@export var radius: float = 200.0
@export var relief: float = 12.0

var terrain: VoxelLodTerrain


func _ready() -> void:
	terrain = VoxelLodTerrain.new()
	terrain.generator = make_planet_graph(radius, relief)
	terrain.mesher = VoxelMesherTransvoxel.new()
	terrain.lod_count = 5
	terrain.lod_distance = 48.0
	terrain.view_distance = 1024
	terrain.generate_collisions = true
	terrain.collision_lod_count = 2          # collisions seulement sur les 2 LOD les plus fins
	terrain.voxel_bounds = AABB(Vector3.ONE * -1024.0, Vector3.ONE * 2048.0)
	add_child(terrain)


static func make_planet_graph(r: float, amp: float) -> VoxelGeneratorGraph:
	var g: VoxelGeneratorGraph = VoxelGeneratorGraph.new()
	var f: VoxelGraphFunction = g.get_main_function()
	var in_x: int = f.create_node(VoxelGraphFunction.NODE_INPUT_X, Vector2(0, 0))
	var in_y: int = f.create_node(VoxelGraphFunction.NODE_INPUT_Y, Vector2(0, 50))
	var in_z: int = f.create_node(VoxelGraphFunction.NODE_INPUT_Z, Vector2(0, 100))
	var sphere: int = f.create_node(VoxelGraphFunction.NODE_SDF_SPHERE, Vector2(200, 0))
	var noise: int = f.create_node(VoxelGraphFunction.NODE_FAST_NOISE_3D, Vector2(200, 150))
	var mul: int = f.create_node(VoxelGraphFunction.NODE_MULTIPLY, Vector2(400, 150))
	var add: int = f.create_node(VoxelGraphFunction.NODE_ADD, Vector2(600, 0))
	var out: int = f.create_node(VoxelGraphFunction.NODE_OUTPUT_SDF, Vector2(800, 0))
	for n: int in [sphere, noise]:
		f.add_connection(in_x, 0, n, 0)
		f.add_connection(in_y, 0, n, 1)
		f.add_connection(in_z, 0, n, 2)
	f.set_node_default_input_by_name(sphere, "radius", r)
	var fn: ZN_FastNoiseLite = ZN_FastNoiseLite.new()
	fn.period = 80.0
	f.set_node_param_by_name(noise, "noise", fn)
	f.add_connection(noise, 0, mul, 0)
	f.set_node_default_input_by_name(mul, "b", amp)
	f.add_connection(sphere, 0, add, 0)
	f.add_connection(mul, 0, add, 1)
	f.add_connection(add, 0, out, 0)
	var res: Dictionary = g.compile()        # OBLIGATOIRE après construction ; {"success": true} si OK
	if not res.get("success", false):
		push_error("graphe voxel : %s" % str(res))
	return g
```
Constaté : SDF au centre = −200, raycast voxel vers le bas depuis y=230 touche y≈200, `intersect_ray` physique touche
le sol (collisions générées), `do_sphere` en MODE_REMOVE creuse.
Noms de ports/paramètres d'un nœud : `f.get_node_type_info(VoxelGraphFunction.NODE_…)` → `{inputs, outputs, params}`.
Vérifiés : `SdfSphere` (entrées x, y, z, radius), `FastNoise3D` (x, y, z ; param `noise`: ZN_FastNoiseLite),
`Noise3D` (param `noise`: Noise, ex. FastNoiseLite de Godot), `SdfPlane` (y, height), `Add`/`Multiply` (a, b),
`SdfSphereHeightmap` (x, y, z ; params image, radius, factor), `Expression` (param `expression`), `OutputSDF` (sdf).
SDF : négatif = plein, positif = vide. Pas de nœud « gravité » : la gravité de planète se fait côté physique
(skill `jolt-physics`, Area3D ponctuelle).

## Terrain en cubes — recette vérifiée
```gdscript
	var lib: VoxelBlockyLibrary = VoxelBlockyLibrary.new()
	lib.add_model(VoxelBlockyModelEmpty.new())       # id 0 = air, toujours en premier
	var stone: VoxelBlockyModelCube = VoxelBlockyModelCube.new()
	stone.color = Color(0.5, 0.5, 0.5)
	var id_stone: int = lib.add_model(stone)         # id 1
	lib.bake()
	var mesher: VoxelMesherBlocky = VoxelMesherBlocky.new()
	mesher.library = lib
	var gen: VoxelGeneratorFlat = VoxelGeneratorFlat.new()
	gen.channel = VoxelBuffer.CHANNEL_TYPE
	gen.voxel_type = id_stone
	gen.height = 4.0
	var terrain: VoxelTerrain = VoxelTerrain.new()
	terrain.mesher = mesher
	terrain.generator = gen
	terrain.max_view_distance = 64
	var mat: StandardMaterial3D = StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true            # sinon `color` du modèle invisible
	terrain.material_override = mat
	add_child(terrain)
	var viewer: VoxelViewer = VoxelViewer.new()
	viewer.view_distance = 64
	add_child(viewer)
```
Autres générateurs prêts : `VoxelGeneratorNoise` (`noise`, `height_start`, `height_range`, `channel`),
`VoxelGeneratorNoise2D`, `VoxelGeneratorHeightmap`, `VoxelGeneratorImage`, `VoxelGeneratorWaves`.
Générateur en GDScript : `extends VoxelGeneratorScript`, surcharger `_generate_block(out_buffer: VoxelBuffer,
origin_in_voxels: Vector3i, lod: int)` et `_get_used_channels_mask()` — appelé depuis des THREADS, lent : préférer le graphe.

## Éditer : VoxelTool
```gdscript
	var vt: VoxelTool = terrain.get_voxel_tool()     # VoxelToolLodTerrain ou VoxelToolTerrain
	vt.channel = VoxelBuffer.CHANNEL_SDF             # CHANNEL_TYPE pour les cubes
	if vt.is_area_editable(AABB(centre - Vector3.ONE * 8.0, Vector3.ONE * 16.0)):
		vt.mode = VoxelTool.MODE_REMOVE              # MODE_ADD, MODE_REMOVE, MODE_SET, MODE_TEXTURE_PAINT
		vt.do_sphere(centre, 6.0)
	var d: float = vt.get_voxel_f(Vector3i(0, 200, 0))   # SDF ; get_voxel(pos) pour un type entier
	var hit: VoxelRaycastResult = vt.raycast(origine, direction, 100.0)   # null si rien
	if hit:
		print(hit.position, hit.previous_position, hit.distance)   # position : Vector3i du voxel touché
```
Cubes : `vt.value = id; vt.mode = VoxelTool.MODE_SET; vt.do_box(debut, fin)` (bornes incluses, Vector3i) ou
`vt.set_voxel(Vector3i, id)`. `previous_position` = la case vide devant le bloc touché (pour poser un bloc).
Spécifique LOD (`VoxelToolLodTerrain`) : `do_sphere_async`, `do_hemisphere`, `smooth_sphere`, `grow_sphere`, `stamp_sdf`,
`separate_floating_chunks(box, parent)`.

## Pièges
- Sans `VoxelViewer` : terrain vide, `is_area_meshed` reste false. Le viewer suit le joueur (enfant de la caméra).
- `g.compile()` oublié → générateur muet. Vérifier `res["success"]`.
- `VoxelLodTerrain` : on n'édite qu'au LOD 0, c.-à-d. à moins de ~`lod_distance` (48 m) d'un `VoxelViewer`.
  Constaté : zone à 124 m du viewer → `is_area_editable` reste false, `do_sphere` sans effet. Tester avant d'éditer.
- `do_box`, `set_voxel`, `get_voxel` prennent des `Vector3i` ; `do_sphere` un `Vector3`.
- Coordonnées voxels = coordonnées LOCALES du terrain (1 voxel = 1 m à l'échelle 1) : convertir avec
  `terrain.to_local(p)` si le terrain est déplacé ou tourné.
- Le chargement est asynchrone (threads) : attendre `is_area_meshed(aabb, 0)` (LodTerrain) / `is_area_meshed(aabb)`
  (Terrain) avant de poser un joueur, sinon il tombe à travers. Vérifié : prêt en < 60 images pour la zone du viewer.
- Matériau de `VoxelLodTerrain` en `ShaderMaterial` : les transitions de LOD Transvoxel demandent ce code dans le shader
  (extrait du binaire de l'extension ; elle remplit `u_transition_mask`). Vérifié en rendu lavapipe (Xvfb) :
  compile et s'affiche, trou creusé visible. Ajouter ensuite son propre `fragment()`.
```glsl
uniform int u_transition_mask;
float get_transvoxel_secondary_factor(int idata) {
	int transition_mask = u_transition_mask & 0xff;
	int cell_border_mask = idata & 63;
	int vertex_border_mask = (idata >> 8) & 63;
	int m = transition_mask & cell_border_mask;
	float t = float(m != 0);
	t *= float((vertex_border_mask & ~transition_mask) == 0);
	return t;
}
vec3 get_transvoxel_position(vec3 vertex_pos, vec4 fdata) {
	int idata = floatBitsToInt(fdata.a);
	float secondary_factor = get_transvoxel_secondary_factor(idata);
	vec3 pos = mix(vertex_pos, fdata.xyz, secondary_factor);
	int itransition = (idata >> 16) & 0xff;
	pos *= float(itransition == 0 || (itransition & u_transition_mask) != 0);
	return pos;
}
void vertex() { VERTEX = get_transvoxel_position(VERTEX, CUSTOM0); }
```
- Sauvegarde des modifications : `terrain.stream = VoxelStreamSQLite.new()` (+ `database_path`) puis
  `terrain.save_modified_blocks()`. Sans stream, les modifications sont perdues au déchargement.
- Planète de plusieurs km : précision float → garder la planète près de l'origine ou utiliser une origine flottante.
