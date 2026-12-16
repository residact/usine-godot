class_name ShipState
extends RefCounted
## État physique d'un vaisseau (contrat, S2 § 0.3). Données seules ; la sim (FlightSim) le modifie sur place.
## Repère Godot : avant = -Z local, haut = +Y local, droite = +X local.

## Position monde (m).
var position: Vector3 = Vector3.ZERO
## Vitesse monde (m/s).
var velocity: Vector3 = Vector3.ZERO
## Orientation (repère local → monde). Toujours normalisé.
var quaternion: Quaternion = Quaternion.IDENTITY
## Vitesse angulaire en repère LOCAL (rad/s) : x = tangage, y = lacet, z = roulis.
var angular_velocity: Vector3 = Vector3.ZERO
## Jauge de turbo restante (s), de 0 à Cfg.Ship.BOOST_DURATION.
var boost_remaining: float = Cfg.Ship.BOOST_DURATION
## Vrai après épuisement du turbo, jusqu'à la recharge complète.
var boost_depleted: bool = false
## Train d'atterrissage sorti.
var gear_down: bool = false
## Posé au sol (immobile).
var landed: bool = false
## Assistance de vol (FA) active. Vraie par défaut.
var flight_assist: bool = true


## Copie champ par champ.
func copy_from(other: ShipState) -> void:
	position = other.position
	velocity = other.velocity
	quaternion = other.quaternion
	angular_velocity = other.angular_velocity
	boost_remaining = other.boost_remaining
	boost_depleted = other.boost_depleted
	gear_down = other.gear_down
	landed = other.landed
	flight_assist = other.flight_assist
