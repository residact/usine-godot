class_name ChaseCamera
extends Camera3D
## Caméra de poursuite (S2 § 10, V-14) : retard de ROTATION seulement, aucune dérive de position.
## Repère Godot : la caméra est DERRIÈRE le vaisseau = +Z local du vaisseau.
## STUB (contrat J1-01) : corps à écrire par le ticket J1-13. Ne change aucune signature.

## Élan lissé, -1 (freinage) .. 1 (turbo). Lecture seule hors de cette classe.
var surge: float = 0.0


## Suit la cible (position et orientation du vaisseau, interpolées). snap = true : aucun retard (téléportation).
func update_view(_target_pos: Vector3, _target_quat: Quaternion, _dt: float, _snap: bool) -> void:
	push_error("non implémenté : ticket J1-13")


## Retour visuel : speed_ratio = |v| / Cfg.Ship.MAX_SPEED_SPACE, boosting, braking (0..1). Non fini → 0 ; borné 0..1.
func set_feedback(_speed_ratio: float, _boosting: bool, _braking: float) -> void:
	push_error("non implémenté : ticket J1-13")


## Fige la caméra (update_view ne fait plus rien).
func freeze() -> void:
	push_error("non implémenté : ticket J1-13")


## Reprend le suivi.
func unfreeze() -> void:
	push_error("non implémenté : ticket J1-13")


## Vrai si figée.
func is_frozen() -> bool:
	push_error("non implémenté : ticket J1-13")
	return false
