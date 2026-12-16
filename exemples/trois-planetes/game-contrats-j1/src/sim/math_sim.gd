class_name MathSim
extends RefCounted
## Outils mathématiques purs partagés par la sim (S2 § 0.2, V-01). Aucune allocation, aucun Node.
## STUB (contrat J1-01) : chaque corps est à écrire par le ticket J1-02. Ne change aucune signature.


## Borne value entre a et b ; si a > b, les bornes sont échangées. clamp_range(5, 10, 0) = 5 ; (12, 10, 0) = 10.
static func clamp_range(_value: float, _a: float, _b: float) -> float:
	push_error("non implémenté : ticket J1-02")
	return 0.0


## Interpolation linéaire NON bornée : a + (b - a) × t. lerp_unclamped(0, 10, 1.5) = 15.
static func lerp_unclamped(_a: float, _b: float, _t: float) -> float:
	push_error("non implémenté : ticket J1-02")
	return 0.0


## t = clamp((x - edge0) / (edge1 - edge0), 0, 1) ; renvoie t² (3 - 2t).
## Cas dégénéré edge0 == edge1 : 0 si x < edge0, sinon 1.
static func smooth_step(_edge0: float, _edge1: float, _x: float) -> float:
	push_error("non implémenté : ticket J1-02")
	return 0.0


## Rapproche current de target d'au plus max_delta (≥ 0), sans dépasser. approach(0, 5, 2) = 2 ; (4, 5, 2) = 5.
static func approach(_current: float, _target: float, _max_delta: float) -> float:
	push_error("non implémenté : ticket J1-02")
	return 0.0


## Angle (rad) entre a et b, dans [0, PI] ; 0 si l'un des deux est (presque) nul (longueur² ≤ 1e-12).
static func angle_between(_a: Vector3, _b: Vector3) -> float:
	push_error("non implémenté : ticket J1-02")
	return 0.0


## Un vecteur UNITAIRE perpendiculaire à v (v non nul). Ex. : v = (0, 0, 1) → (1, 0, 0) ou tout autre unitaire ⟂.
## Règle : v × (1, 0, 0) normalisé, sauf si |v.x| > 0,9 × |v| : alors v × (0, 1, 0) normalisé.
static func any_perpendicular(_v: Vector3) -> Vector3:
	push_error("non implémenté : ticket J1-02")
	return Vector3.ZERO


## Tourne v vers la direction target_dir d'un angle d'au plus max_angle (rad), en CONSERVANT la norme de v.
## v nul ou target_dir nul → v inchangé. Déjà aligné (angle ≤ max_angle) → |v| × target_dir normalisé.
## Antiparallèle (angle ≈ PI) : rotation autour de any_perpendicular(v).
static func rotate_towards(_v: Vector3, _target_dir: Vector3, _max_angle: float) -> Vector3:
	push_error("non implémenté : ticket J1-02")
	return Vector3.ZERO


## Intègre une vitesse angulaire LOCALE : renvoie (q · Δq).normalized(), Δq = rotation d'axe ω/|ω|, d'angle |ω| × dt.
## |ω| × dt ≤ 1e-12 → q inchangé (normalisé).
static func integrate_rotation(_q: Quaternion, _omega_local: Vector3, _dt: float) -> Quaternion:
	push_error("non implémenté : ticket J1-02")
	return Quaternion.IDENTITY
