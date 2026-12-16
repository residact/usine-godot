class_name PlanetMaterials
extends RefCounted
## Matériaux des planètes : ShaderMaterial du terrain (res://src/world/shaders/terrain.gdshader), un par planète,
## en cache. Les uniforms sont décrits dans le ticket J1-11.
## STUB (contrat J1-01) : corps à écrire par le ticket J1-11. Ne change aucune signature.


## Matériau du terrain de la planète (même objet à chaque appel pour une planète). Uniforms remplis depuis Cfg.
static func terrain_material(_planet: int) -> ShaderMaterial:
	push_error("non implémenté : ticket J1-11")
	return ShaderMaterial.new()


## Écrit la direction VERS le soleil (monde, normalisée) dans l'uniform sun_dir de tous les matériaux créés.
static func set_sun_direction(_dir: Vector3) -> void:
	push_error("non implémenté : ticket J1-11")
