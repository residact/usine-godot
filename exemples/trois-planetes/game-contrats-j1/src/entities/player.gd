class_name Player
extends RigidBody3D
## Vaisseau du joueur (S2 § 8, V-12 partiel) : RigidBody3D en custom_integrator. La sim (FlightSim) calcule la vitesse
## et l'orientation ; _integrate_forces les applique ; Jolt intègre la position (docs/03 § 4.3).
## J1 : vol seul. J2 ajoute PV, contact sol, train, signaux.
## STUB (contrat J1-01) : corps à écrire par le ticket J1-14. Ne change aucune signature.

## État physique (créé dans _init, jamais remplacé).
var state: ShipState = ShipState.new()
## Paramètres de vol (FlightSim.player_params(0) au démarrage).
var params: FlightParams = FlightParams.new()
## Commandes du pas courant (copie, jamais l'objet de ShipInput).
var controls: ShipControls = ShipControls.new()


## Copie les commandes champ par champ.
func set_controls(_c: ShipControls) -> void:
	push_error("non implémenté : ticket J1-14")


## Place le vaisseau EN VOL au-dessus du sol (S2 § 8.3 placeAt) : altitude m au-dessus de max(relief, 0),
## vitesse nulle, haut = verticale locale, nez = nord local ; téléportation sans interpolation.
func place_at(_planet: int, _altitude: float, _lat_deg: float, _lon_deg: float) -> void:
	push_error("non implémenté : ticket J1-14")


## Place le vaisseau à une position et une orientation monde (banc d'essai, debug), vitesse nulle, en vol.
func place_at_transform(_xform: Transform3D) -> void:
	push_error("non implémenté : ticket J1-14")


## Vitesse speed (m/s) le long du nez, posé = faux.
func set_speed(_speed: float) -> void:
	push_error("non implémenté : ticket J1-14")


## Norme de la vitesse (m/s).
func speed() -> float:
	push_error("non implémenté : ticket J1-14")
	return 0.0


## Un pas physique : relire la position de Jolt, puis FlightSim.step(state, controls, params, env, dt).
func step(_dt: float, _env: FlightEnv) -> void:
	push_error("non implémenté : ticket J1-14")


## Base « haut = up, nez (-Z) = nord local » (S2 § 8.3) : nord = projection de (0, 1, 0) sur le plan tangent,
## repli sur (0, 0, -1) si |up.y| > 0,99. Colonnes : x = droite, y = up, z = -nord. Orthonormée, sans NaN.
static func tangent_basis(_up: Vector3) -> Basis:
	push_error("non implémenté : ticket J1-14")
	return Basis.IDENTITY
