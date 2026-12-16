---
titre: Terrain3D 1.1 (terrain à carte de hauteur)
description: Pour un grand terrain extérieur à carte de hauteur (pas de grottes) — création en code, import d'une heightmap, textures et auto-shader, collisions, hauteur du sol à une position, sauvegarde des régions.
fichiers: ["game/src/world/**"]
mots: [Terrain3D, Terrain3DData, Terrain3DAssets, Terrain3DTextureAsset, Terrain3DMaterial, Terrain3DCollision, Terrain3DUtil, heightmap, "carte de hauteur"]
---
# Terrain3D 1.1.0 (GDExtension `game/addons/terrain_3d`) — vérifié en headless + rendu GL

Référence : `.cache/godot-api/extensions/doc_classes/Terrain3D*.xml` (descriptions vides, signatures fiables).
Terrain3D = hauteur seulement (pas de surplomb ni grotte, pas de sphère) ; pour ça : skill `voxel-tools`.
Monde découpé en **régions** carrées (`region_size` : `Terrain3D.SIZE_64` … `SIZE_2048`, défaut 256 px), 1 px =
`vertex_spacing` m. Données dans `terrain.data` (`Terrain3DData`), textures dans `terrain.assets`, shader dans
`terrain.material`, collisions dans `terrain.collision`.

## Recette complète (vérifiée : hauteur, normale, collision physique, rendu texturé)
```gdscript
class_name WorldTerrain
extends Node3D

## Caméra ou joueur : centre des LOD (clipmap) et des collisions dynamiques.
@export var focus: Node3D

var terrain: Terrain3D


func _ready() -> void:
	terrain = Terrain3D.new()
	terrain.region_size = Terrain3D.SIZE_256
	terrain.vertex_spacing = 1.0
	terrain.clipmap_target = focus
	terrain.collision_target = focus
	terrain.free_editor_textures = false   # sinon avertissement si les assets ne sont pas un fichier .tres
	terrain.assets = Terrain3DAssets.new()
	terrain.assets.set_texture_asset(0, _make_texture("herbe", Color(0.25, 0.5, 0.2)))
	terrain.assets.set_texture_asset(1, _make_texture("roche", Color(0.45, 0.42, 0.4)))
	terrain.material.world_background = Terrain3DMaterial.NONE
	terrain.material.auto_shader_enabled = true
	terrain.material.set_shader_param(&"auto_base_texture", 1)      # pentes
	terrain.material.set_shader_param(&"auto_overlay_texture", 0)   # surfaces plates
	add_child(terrain)   # terrain.data n'existe qu'une fois dans l'arbre
	terrain.collision_mode = Terrain3DCollision.FULL_GAME   # APRÈS add_child, sinon ignoré
	var size: int = 512
	var height_img: Image = Image.create_empty(size, size, false, Image.FORMAT_RF)
	var noise: FastNoiseLite = FastNoiseLite.new()
	noise.frequency = 0.005
	for y: int in size:
		for x: int in size:
			height_img.set_pixel(x, y, Color(noise.get_noise_2d(x, y) * 0.5 + 0.5, 0.0, 0.0, 1.0))
	# images = [hauteur, contrôle, couleur] ; null = carte par défaut. Coin (x min, z min) placé à global_position.
	var images: Array[Image] = [height_img, null, null]
	terrain.data.import_images(images, Vector3(-256, 0, -256), 0.0, 60.0)   # hauteur = valeur × 60 + 0


func _make_texture(nom: String, c: Color) -> Terrain3DTextureAsset:
	# Albédo RGB + hauteur en alpha ; toutes les textures : même taille, même format, avec mipmaps.
	var img: Image = Image.create_empty(256, 256, false, Image.FORMAT_RGBA8)
	img.fill(Color(c.r, c.g, c.b, 0.5))
	img.generate_mipmaps()
	var ta: Terrain3DTextureAsset = Terrain3DTextureAsset.new()
	ta.name = nom
	ta.albedo_texture = ImageTexture.create_from_image(img)
	ta.uv_scale = 0.1
	return ta
```
`import_images` crée les régions nécessaires (ici 512 px → 4 régions de 256). Textures réelles : `albedo_texture`
(RGB albédo + A hauteur) et `normal_texture` (RGB normale + A rugosité), à préparer avec
`Terrain3DUtil.pack_image(src_rgb, src_a, src_ao)` ; aussi `normal_depth`, `roughness`, `ao_strength`.
`assets.get_texture_count()` → nombre de textures (32 max).

## Heightmap depuis un fichier
```gdscript
	var img: Image = Terrain3DUtil.load_image("res://assets/terrain/ile.png", ResourceLoader.CACHE_MODE_IGNORE)
	terrain.data.import_images([img, null, null], Vector3.ZERO, 0.0, 100.0)
```
Vérifié avec un PNG 8 bits en niveaux de gris : pixel 0 → 0 m, pixel 255 → 100 m. `load_image` lit aussi `.exr`,
`.r16` (`r16_height_range`, `r16_size`). `Terrain3DUtil.get_min_max(img)` → Vector2(min, max).

## Lire / modifier le sol
```gdscript
	var h: float = terrain.data.get_height(Vector3(x, 0.0, z))   # NaN hors région (PAS dans un trou : get_control_hole)
	if is_nan(h):
		h = 0.0
	var n: Vector3 = terrain.data.get_normal(Vector3(x, 0.0, z))
	var p: Vector3 = terrain.get_intersection(origine, Vector3.DOWN)   # sans physique
	terrain.data.set_height(Vector3(0, 0, 0), 99.0)
	terrain.data.update_maps(Terrain3DRegion.TYPE_HEIGHT)   # pousse la modification vers le rendu
	terrain.collision.update()                              # et vers la collision (sinon ancienne hauteur)
```
Autres : `data.get_height_range()`, `has_regionp(pos)`, `get_region_location(pos)`, `get_control_hole(pos)`,
`set_control_hole(pos, true)` (trou), `set_color(pos, c)`, `set_control_base_id(pos, id_texture)`, `get_texture_id(pos)`.
`terrain.get_raycast_result(origine, direction_avec_longueur)` → même Dictionary qu'`intersect_ray`.

## Collisions
`terrain.collision_mode` : `Terrain3DCollision.DYNAMIC_GAME` (défaut : seulement `collision_radius` = 64 m autour de
`collision_target`, ou de l'origine sans cible), `FULL_GAME` (tout le terrain), `DISABLED`.
Constaté : en DYNAMIC sans cible, un rayon à 110 m de l'origine ne touche rien. Le collider rendu par
`intersect_ray` est le nœud `Terrain3D` lui-même. Couches : `collision_layer`, `collision_mask`.

## Sauvegarde / chargement
`terrain.data.save_directory("res://terrain_data")` écrit `terrain3d_XX_YY.res` par région (dossier existant requis) ;
`terrain.data_directory = "res://terrain_data"` (avant `add_child`) les recharge. Données générées à chaque lancement :
ne rien sauver.

## Pièges (constatés)
- **Rendu Vulkan (Forward+ et Mobile) sous Xvfb/lavapipe, comme `tools/screens.sh` : plantage (signal 11,
  « caller thread can't call propagate_notification ») dès qu'un Terrain3D est rendu.** OK en headless, OK en
  `--rendering-method gl_compatibility`. Non testé sur vrai GPU. Une capture d'un niveau Terrain3D peut donc échouer :
  le signaler dans le rapport au lieu de chercher un bug dans son code.
- Sans `clipmap_target` ni caméra active : `ERROR … Cannot find clipmap target or active camera` (LOD figés).
- `collision_mode` réglé avant `add_child` : ignoré (reste DYNAMIC_GAME).
- `terrain.data` vaut null avant l'entrée dans l'arbre.
- Pas de grotte, pas de planète : le terrain est un plan déformé en Y.
- Navigation : `terrain.generate_nav_mesh_source_geometry(aabb_global, false)` → PackedVector3Array de triangles
  (`false` = tout le terrain ; `true`, le défaut, ne garde que les zones peintes « navigation »), à passer à
  `NavigationMeshSourceGeometryData3D.add_faces(faces, Transform3D.IDENTITY)` (skill `recast-navigation`). Vérifié.
- Rechargement vérifié : `data_directory` réglé avant `add_child` → régions relues.
