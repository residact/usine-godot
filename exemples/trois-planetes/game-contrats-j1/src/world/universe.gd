class_name Universe
extends Node3D
## Module d'intégration du monde (docs/03 § 1.2) : étoiles, planètes, environnement de vol.
## J1 : planète A seulement, gravité nulle (GravitySim arrive au J2).
## STUB (contrat J1-01) : corps à écrire par le ticket J1-17a. Ne change aucune signature.


## Crée les enfants « Stars » et « Planet_A » (PlanetBody + PlanetMaterials). Nœud nommé « Universe ».
func build(_sun: SunLight) -> void:
	push_error("non implémenté : ticket J1-17a")


## Pas physique (J1 : rien ; J3 : cycle du soleil).
func step(_dt: float) -> void:
	push_error("non implémenté : ticket J1-17a")


## Par image : étoiles sur la caméra, direction du soleil dans les matériaux.
func update_view(_cam_pos: Vector3, _time: float) -> void:
	push_error("non implémenté : ticket J1-17a")


## Nombre de planètes construites (J1 : 1).
func ready_count() -> int:
	push_error("non implémenté : ticket J1-17a")
	return 0


## Planète construite (PlanetBody), null si absente.
func get_planet(_planet: int) -> PlanetBody:
	push_error("non implémenté : ticket J1-17a")
	return null


## Remplit out pour un vaisseau en pos (J1 : planète A si à moins de Cfg.Planet.SOI_RADIUS de son centre).
func fill_env(_pos: Vector3, _out: FlightEnv) -> void:
	push_error("non implémenté : ticket J1-17a")


## Vrai si le terrain de la planète la plus proche est maillé sous world_pos ; vrai si aucune planète proche.
func is_ground_meshed(_world_pos: Vector3) -> bool:
	push_error("non implémenté : ticket J1-17a")
	return false
