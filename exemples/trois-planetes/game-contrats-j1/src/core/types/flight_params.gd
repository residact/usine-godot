class_name FlightParams
extends RefCounted
## Paramètres de vol d'un vaisseau (contrat, S2 § 0.3, 19 champs). Données seules.
## Valeurs par défaut = vaisseau du joueur au niveau moteur 0 (Cfg.Ship).
## FlightSim.player_params(level) multiplie les 5 premiers champs marqués (*) par le niveau du moteur.

## (*) Poussée avant (m/s²).
var thrust_main: float = Cfg.Ship.THRUST_MAIN
## (*) Poussée haut / bas (m/s²).
var thrust_vertical: float = Cfg.Ship.THRUST_VERTICAL
## (*) Poussée latérale (m/s²).
var thrust_lateral: float = Cfg.Ship.THRUST_LATERAL
## Multiplicateur du turbo (poussée, vitesse max dans le vide).
var boost_multiplier: float = Cfg.Ship.BOOST_MULTIPLIER
## Durée de la jauge de turbo (s).
var boost_duration: float = Cfg.Ship.BOOST_DURATION
## Durée d'une recharge complète du turbo (s).
var boost_recharge: float = Cfg.Ship.BOOST_RECHARGE
## (*) Vitesse max dans l'air (m/s).
var max_speed_atmo: float = Cfg.Ship.MAX_SPEED_ATMO
## (*) Vitesse max dans le vide (m/s).
var max_speed_space: float = Cfg.Ship.MAX_SPEED_SPACE
## Traînée linéaire à densité 1 (1/s).
var drag_atmo: float = Cfg.Ship.DRAG_ATMO
## Traînée dans le vide (1/s).
var drag_space: float = Cfg.Ship.DRAG_SPACE
## Vitesses angulaires visées par l'assistance (rad/s).
var pitch_rate: float = Cfg.Ship.PITCH_RATE
var yaw_rate: float = Cfg.Ship.YAW_RATE
var roll_rate: float = Cfg.Ship.ROLL_RATE
## Accélérations angulaires (rad/s²).
var pitch_accel: float = Cfg.Ship.PITCH_ACCEL
var yaw_accel: float = Cfg.Ship.YAW_ACCEL
var roll_accel: float = Cfg.Ship.ROLL_ACCEL
## Poussée arrière = thrust_main × reverse_factor (assistance coupée).
var reverse_factor: float = Cfg.Ship.REVERSE_FACTOR
## Plafond de vitesse dans le vide (m/s).
var safety_max_speed: float = Cfg.Ship.SAFETY_MAX_SPEED
## Constante de temps (s) de l'annulation de dérive dans l'air.
var assist_response: float = Cfg.Ship.ASSIST_RESPONSE


## Copie champ par champ.
func copy_from(other: FlightParams) -> void:
	thrust_main = other.thrust_main
	thrust_vertical = other.thrust_vertical
	thrust_lateral = other.thrust_lateral
	boost_multiplier = other.boost_multiplier
	boost_duration = other.boost_duration
	boost_recharge = other.boost_recharge
	max_speed_atmo = other.max_speed_atmo
	max_speed_space = other.max_speed_space
	drag_atmo = other.drag_atmo
	drag_space = other.drag_space
	pitch_rate = other.pitch_rate
	yaw_rate = other.yaw_rate
	roll_rate = other.roll_rate
	pitch_accel = other.pitch_accel
	yaw_accel = other.yaw_accel
	roll_accel = other.roll_accel
	reverse_factor = other.reverse_factor
	safety_max_speed = other.safety_max_speed
	assist_response = other.assist_response
