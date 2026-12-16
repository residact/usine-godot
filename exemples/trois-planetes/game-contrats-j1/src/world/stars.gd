class_name Stars
extends MeshInstance3D
## Fond d'étoiles (S1 § 11.2) : points sur une sphère de rayon Cfg.Stars.RADIUS qui suit la caméra.
## STUB (contrat J1-01) : corps à écrire par le ticket J1-12. Ne change aucune signature.


## Construit le maillage de points (déterministe pour un même seed_value). Étoiles absentes autour du trou noir.
func build(_count: int, _seed_value: int) -> void:
	push_error("non implémenté : ticket J1-12")


## Nombre d'étoiles réellement gardées (après le trou noir).
func star_count() -> int:
	push_error("non implémenté : ticket J1-12")
	return 0


## Place le centre de la sphère sur la caméra.
func follow(_camera_pos: Vector3) -> void:
	push_error("non implémenté : ticket J1-12")


## Opacité 0..1 ; invisible (visible = false) si opacity ≤ 0,01.
func set_opacity(_opacity: float) -> void:
	push_error("non implémenté : ticket J1-12")
