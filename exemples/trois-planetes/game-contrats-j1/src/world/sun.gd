class_name SunLight
extends DirectionalLight3D
## Soleil (S1 § 10) : DirectionalLight3D orientée selon la phase. J1 : phase fixe ; le cycle arrive au J3.
## Nom de classe « SunLight » : « Sun » est interdit (classe interne de Cfg).
## STUB (contrat J1-01) : corps à écrire par le ticket J1-12. Ne change aucune signature.

## Direction monde unitaire VERS le soleil.
var direction: Vector3 = Vector3.UP
## Phase courante (0..1).
var phase: float = 0.0


## Direction vers le soleil pour une phase : θ = TAU × phase ; i = Cfg.Sun.INCLINATION ;
## (cos θ, sin θ × sin i, sin θ × cos i). Phase 0 → (1, 0, 0).
static func direction_for_phase(_sun_phase: float) -> Vector3:
	push_error("non implémenté : ticket J1-12")
	return Vector3.UP


## Règle phase = _value modulo 1 (fposmod), met à jour direction et oriente la lumière
## (son -Z local pointe vers -direction).
func set_phase(_value: float) -> void:
	push_error("non implémenté : ticket J1-12")
