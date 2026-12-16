class_name PlanetBody
extends Node3D
## Une planète : nœud placé au centre (Cfg.Planet.PLANETS[i]["position"]), sans rotation, enfants « Terrain »
## (VoxelLodTerrain, Transvoxel) et « Ocean » (sphère provisoire, remplacée au J3).
## Nom de classe « PlanetBody » : « Planet » est interdit (classe interne de Cfg, docs/02 § 3.2).
## STUB (contrat J1-01) : corps à écrire par le ticket J1-10. Ne change aucune signature.

## Planète (valeur de Ids.Planet), -1 avant setup().
var planet_id: int = -1


## Construit la planète : position, nom « Planet_A/B/C », enfants Terrain et Ocean.
## terrain_material null → matériau par défaut de Voxel Tools.
func setup(_planet: int, _terrain_material: Material) -> void:
	push_error("non implémenté : ticket J1-10")


## Le nœud VoxelLodTerrain enfant « Terrain » (null avant setup()).
func get_terrain() -> VoxelLodTerrain:
	push_error("non implémenté : ticket J1-10")
	return null


## Le MeshInstance3D enfant « Ocean » (null avant setup()).
func get_ocean() -> MeshInstance3D:
	push_error("non implémenté : ticket J1-10")
	return null


## Vrai si le terrain est maillé sous world_pos (commande « terrain_ready ») : boîte de demi-côté
## Cfg.Lod.READY_EXTENT autour du point du sol sous world_pos, au niveau de détail ready_lod_index(altitude).
func is_ground_meshed(_world_pos: Vector3) -> bool:
	push_error("non implémenté : ticket J1-10")
	return false


## Niveau de détail attendu sous un observateur à altitude m au-dessus du sol :
## clampi(floori(log2(max(altitude, 1) / Cfg.Lod.LOD_DISTANCE)) + 1, 0, Cfg.Lod.LOD_COUNT - 1).
static func ready_lod_index(_altitude: float) -> int:
	push_error("non implémenté : ticket J1-10")
	return 0
