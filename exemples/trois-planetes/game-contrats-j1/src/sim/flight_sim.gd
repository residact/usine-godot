class_name FlightSim
extends RefCounted
## Physique de vol d'un vaisseau, joueur et IA (S2 § 3, V-04 à V-06). Pure : RefCounted, aucun Node.
## Repère Godot : avant = -Z local, haut = +Y, droite = +X.
## STUB (contrat J1-01). Tickets : J1-05 (player_params, air_density, max_speed),
## J1-06 (step : posé + update_boost + update_rotation), J1-07 (update_translation). Ne change aucune signature.


## Paramètres du joueur au niveau moteur level (borné 0..3, arrondi). Multiplie par
## Cfg.Upgrades.TRACKS["engine"]["values"][level] : thrust_main, thrust_vertical, thrust_lateral,
## max_speed_atmo, max_speed_space. Autres champs : valeurs par défaut de FlightParams. Niveau 2 → thrust_main 84.
static func player_params(_level: int) -> FlightParams:
	push_error("non implémenté : ticket J1-05")
	return FlightParams.new()


## Densité de l'air à une altitude (m au-dessus de la mer) : < 0 → 1 ; > Cfg.Air.CEILING → 0 ;
## sinon exp(-altitude / Cfg.Air.SCALE_HEIGHT).
static func air_density(_altitude: float) -> float:
	push_error("non implémenté : ticket J1-05")
	return 0.0


## Vitesse max (m/s) : densité > 0 → lerp(max_speed_space, max_speed_atmo, min(1, density / Cfg.Ship.ATMO_FULL_DENSITY))
## (pas de turbo dans l'air) ; densité 0 → max_speed_space × (boost_multiplier si boosting, sinon 1).
static func max_speed(_params: FlightParams, _density: float, _boosting: bool) -> float:
	push_error("non implémenté : ticket J1-05")
	return 0.0


## Un pas de vol (S2 § 3.4, étapes a → i), modifie state sur place. Ne modifie pas controls.
## Ordre : commandes bornées à [-1, 1] (copie dans un temporaire statique) → a. posé → b. update_boost →
## c. update_rotation → d…i. update_translation.
static func step(
	_state: ShipState, _controls: ShipControls, _params: FlightParams, _env: FlightEnv, _dt: float
) -> void:
	push_error("non implémenté : ticket J1-06")


## Étape b (turbo) : met à jour la jauge, renvoie vrai si le turbo agit pendant ce pas.
## controls est déjà borné.
static func update_boost(
	_state: ShipState, _controls: ShipControls, _params: FlightParams, _env: FlightEnv, _dt: float
) -> bool:
	push_error("non implémenté : ticket J1-06")
	return false


## Étape c (rotation, repère local) : vitesse angulaire selon l'assistance, puis intégration du quaternion.
## controls est déjà borné.
static func update_rotation(_state: ShipState, _controls: ShipControls, _params: FlightParams, _dt: float) -> void:
	push_error("non implémenté : ticket J1-06")


## Étapes d → i (poussée, assistance dans l'air, redirection dans le vide, freinage intelligent, traînée,
## limiteurs, position). controls est déjà borné ; boosting vient de update_boost.
static func update_translation(
	_state: ShipState, _controls: ShipControls, _params: FlightParams, _env: FlightEnv, _boosting: bool, _dt: float
) -> void:
	push_error("non implémenté : ticket J1-07")
