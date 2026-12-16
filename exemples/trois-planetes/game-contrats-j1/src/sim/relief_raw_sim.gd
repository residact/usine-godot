class_name ReliefRawSim
extends RefCounted
## Relief brut des planètes (S1 § 3, S1-01), sans aplanissement des bases. Pur et déterministe.
## Bruit : FastNoiseLite (D-21). Les DEUX objets de bruit par planète sont partagés avec le graphe voxel
## (PlanetGenerator).
## STUB (contrat J1-01) : corps à écrire par le ticket J1-04. Ne change aucune signature.


## Hauteur (m, par rapport à la mer) du relief brut dans la direction dir (unitaire, repère local de la planète),
## bornée [Cfg.Planet.MIN_HEIGHT, Cfg.Planet.MAX_HEIGHT]. Planète inconnue → push_error et 0.
static func height_at(_planet: int, _dir: Vector3) -> float:
	push_error("non implémenté : ticket J1-04")
	return 0.0


## Bruit des continents de la planète (créé au premier appel, puis toujours le MÊME objet).
static func continent_noise(_planet: int) -> FastNoiseLite:
	push_error("non implémenté : ticket J1-04")
	return null


## Bruit des crêtes de la planète (créé au premier appel, puis toujours le MÊME objet).
static func ridge_noise(_planet: int) -> FastNoiseLite:
	push_error("non implémenté : ticket J1-04")
	return null


## Normale unitaire sortante du relief brut (différences finies, S1 § 4 normalAt). dir n'a pas besoin d'être unitaire.
static func normal_at(_planet: int, _dir: Vector3) -> Vector3:
	push_error("non implémenté : ticket J1-04")
	return Vector3.UP


## Biome d'un point (S1 § 4 biomeAt) : pente et latitude en radians.
static func biome_at(_height: float, _slope: float, _latitude: float) -> Ids.Biome:
	push_error("non implémenté : ticket J1-04")
	return Ids.Biome.SEABED


## Fractions (0..1) de chaque biome sur samples directions uniformes tirées avec seed_value ; index = Ids.Biome.
static func biome_fractions(_planet: int, _samples: int, _seed_value: int) -> PackedFloat32Array:
	push_error("non implémenté : ticket J1-04")
	return PackedFloat32Array()
