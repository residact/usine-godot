---
titre: Matériaux et textures (Material Maker, StandardMaterial3D/ORMMaterial3D en code)
description: Pour donner un aspect à un objet — matériau PBR construit en code, textures procédurales Godot (NoiseTexture2D), import de textures Material Maker, réglages d'import, et comment demander une texture qu'on ne peut pas produire.
fichiers: ["game/assets/materials/**", "game/src/fx/**", "*.tres"]
mots: [Material Maker, ptex, StandardMaterial3D, ORMMaterial3D, NoiseTexture2D, albedo_texture, orm_texture, normal_texture, matériau]
---
# Matériaux et textures — ce qui marche vraiment dans l'usine

## Material Maker 1.8 (`.bin/material_maker/`) : état constaté
- Ligne de commande documentée (`doc/command_line.html`) :
  `material_maker.x86_64 --export-material --target "<cible>" -o <dossier> <fichiers.ptex>`
  Cibles réelles (noeud `material`) : `"Godot/Godot 4 Standard"`, `"Godot/Godot 4 ORM"`, `"Godot/Godot 3 Spatial"`,
  `"GLTF/Plane"`, `"Blender"`, `"Unity/3D"`… Fichiers produits pour Godot 4 : `<nom>_albedo.png`, `_orm.png`,
  `_emission.png`, `_normal.png`, `_heightmap.png`, `_sss.png` et `<nom>.tres`.
- **L'export en ligne de commande (`--export-material`) plante (segfault) dans Material Maker 1.8, même sur le vrai
  GPU de l'humain (vérifié).** Sous Xvfb, même l'interface plante. Seule l'interface graphique, sur le bureau de
  l'humain, fonctionne (menu File › Export).
  → Un agent NE PEUT PAS produire de texture Material Maker : il livre un matériau procédural et la demande à
  l'humain (voir plus bas). N'essaie pas de lancer `material_maker.x86_64`.
- Exemples `.ptex` fournis (`.bin/material_maker/examples/`) : rock, marble, bricks, medieval_wall, rusted_metal,
  lava, dry_earth, grass_with_flowers, stone_wall, paper, planet… Un humain peut les ouvrir et les exporter.
- **Demander une texture** : ticket `test_humain` (ou note dans le rapport) qui précise : exemple `.ptex` de départ ou
  description, cible `"Godot/Godot 4 ORM"`, résolution, dossier `game/assets/materials/<nom>/`. En attendant, livrer
  le matériau procédural ci-dessous (même API), remplaçable sans toucher au reste.

## Recettes vérifiées (headless + rendu lavapipe)
```gdscript
class_name Materials
extends RefCounted


## Métal/peinture simple : couleur + métal + rugosité.
static func solid(color: Color, metallic: float, roughness: float) -> StandardMaterial3D:
	var m: StandardMaterial3D = StandardMaterial3D.new()
	m.albedo_color = color
	m.metallic = metallic
	m.roughness = roughness
	return m


## Roche procédurale : albédo + relief générés par bruit, plaqués en triplanaire (pas besoin d'UV).
static func rock(base: Color, seed_value: int) -> StandardMaterial3D:
	var noise: FastNoiseLite = FastNoiseLite.new()
	noise.seed = seed_value
	noise.frequency = 0.02
	noise.fractal_octaves = 5
	var ramp: Gradient = Gradient.new()
	ramp.set_color(0, base.darkened(0.5))
	ramp.set_color(1, base.lightened(0.2))
	var albedo: NoiseTexture2D = NoiseTexture2D.new()
	albedo.noise = noise
	albedo.seamless = true
	albedo.color_ramp = ramp
	var normal: NoiseTexture2D = NoiseTexture2D.new()
	normal.noise = noise
	normal.seamless = true
	normal.as_normal_map = true
	normal.bump_strength = 4.0
	var m: StandardMaterial3D = StandardMaterial3D.new()
	m.albedo_texture = albedo
	m.normal_enabled = true
	m.normal_texture = normal
	m.roughness = 0.9
	m.uv1_triplanar = true
	m.uv1_scale = Vector3.ONE * 0.25
	return m


## Matériau PBR à partir de textures importées (sortie Material Maker « Godot 4 ORM »).
static func from_files(prefix: String) -> ORMMaterial3D:
	var m: ORMMaterial3D = ORMMaterial3D.new()
	m.albedo_texture = load(prefix + "_albedo.png") as Texture2D
	m.orm_texture = load(prefix + "_orm.png") as Texture2D      # R = occlusion, G = rugosité, B = métal
	m.normal_enabled = true
	m.normal_texture = load(prefix + "_normal.png") as Texture2D
	return m
```
Appliquer : `mesh_instance.material_override = Materials.rock(Color(0.5, 0.45, 0.4), 7)` ou
`mesh_instance.set_surface_override_material(0, mat)` (une surface d'un .glb) ; sur un `PrimitiveMesh` : `mesh.material = mat`.
`ORMMaterial3D` = `StandardMaterial3D` avec une seule texture `orm_texture` au lieu de trois (`ao_texture`,
`roughness_texture`, `metallic_texture` + `*_texture_channel`).

## Textures procédurales Godot (sans outil externe)
- `NoiseTexture2D` (`noise`, `width`/`height` 512, `seamless`, `color_ramp`, `as_normal_map`, `bump_strength`) est
  générée dans un thread : en code, `await tex.changed` avant `tex.get_image()`. Vérifié en headless.
- Figer une texture en fichier (outil ponctuel, pas en jeu) : `img.save_png("res://assets/materials/x_albedo.png")`.
- Autres : `GradientTexture2D`, `Image.create_empty(w, h, false, Image.FORMAT_RGBA8)` + `set_pixel`, puis
  `ImageTexture.create_from_image(img)`.
- Pas d'UV correctes (formes sculta sans `unwrap()`) → `uv1_triplanar = true` (+ `uv1_world_triplanar` pour des objets
  qui se répètent sans couture en coordonnées monde).

## Réglages d'import des PNG (fichier `<image>.png.import`, section `[params]`)
- Défaut constaté : `compress/mode=0` (sans perte), `mipmaps/generate=false`, `detect_3d/compress_to=1` : Godot
  passe la texture en compression VRAM + mipmaps dès qu'il la voit utilisée en 3D.
- Carte normale : `compress/normal_map=1`. Godot attend des normales au format OpenGL (Y+) ; une carte DirectX (Y−)
  se corrige avec `process/normal_map_invert_y=true`.
- Grosse texture : `process/size_limit=1024`. Pixel-art : `texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST`
  sur le matériau.

## Pièges
- `metallic = 1.0` sans `WorldEnvironment` (ciel/réflexions) → objet presque noir (constaté en rendu). Prévoir un
  environnement ou baisser `metallic`.
- `normal_texture` ignorée tant que `normal_enabled` est false ; idem `emission_enabled`, `ao_enabled`, `heightmap_enabled`.
- Godot 3 : `SpatialMaterial` n'existe plus → `StandardMaterial3D`. Il n'existe pas de `PBRMaterial` ni de `Material.albedo`.
- Un `ShaderMaterial` est un autre sujet : skill `shaders-godot`.
