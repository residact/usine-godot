class_name FlightEnv
extends RefCounted
## Environnement local d'un vaisseau pour un pas (contrat, ex « Environment » de S2 § 0.3). Données seules.
## Rempli par l'appelant (J1 : Universe.fill_env ; J2 : GravitySim). Réutilisé d'un pas à l'autre (aucune allocation).

## Planète la plus proche (valeur de Ids.Planet), -1 si aucune (hors sphère d'influence).
var planet: int = -1
## Gravité monde (m/s²). Jamais supposée nulle hors planète (gravité sommée).
var gravity: Vector3 = Vector3.ZERO
## Densité de l'air, 0 (vide) à 1 (niveau de la mer).
var air_density: float = 0.0
## Altitude au-dessus du niveau de la MER (m) ; INF si planet = -1.
var altitude: float = INF
## Densité de la géante gazeuse, 0 hors de ses nuages.
var gas_density: float = 0.0


## Copie champ par champ.
func copy_from(other: FlightEnv) -> void:
	planet = other.planet
	gravity = other.gravity
	air_density = other.air_density
	altitude = other.altitude
	gas_density = other.gas_density
