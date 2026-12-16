class_name PlanetGenerator
extends RefCounted
## Construit en code le VoxelGeneratorGraph d'une planète : SDF = distance au centre - (RADIUS + relief),
## relief = MÊME formule et MÊMES objets FastNoiseLite que ReliefRawSim (concordance ≤ 0,5 m).
## Coordonnées du graphe = repère local de la planète (centre à l'origine), 1 voxel = 1 m.
## STUB (contrat J1-01) : corps à écrire par le ticket J1-09. Ne change aucune signature.


## Graphe compilé (compile() réussi) de la planète. Planète inconnue → push_error et null.
static func build(_planet: int) -> VoxelGeneratorGraph:
	push_error("non implémenté : ticket J1-09")
	return null


## Valeur SDF du générateur au voxel entier le plus proche de local_pos (VoxelBuffer 1×1×1, canal SDF en 32 bits).
## Négatif = sous la surface. Sert aux tests de concordance.
static func sample_sdf(_generator: VoxelGeneratorGraph, _local_pos: Vector3) -> float:
	push_error("non implémenté : ticket J1-09")
	return 0.0
