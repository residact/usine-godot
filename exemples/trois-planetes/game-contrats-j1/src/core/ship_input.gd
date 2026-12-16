class_name ShipInput
extends RefCounted
## Entrées du pilote → ShipControls (S2 § 1, V-03). N'utilise PAS le singleton Input : tout arrive par feed_event,
## ce qui rend la classe testable avec des InputEvent synthétiques. Actions : InputSetup (src/core/input_setup.gd).
## STUB (contrat J1-01) : corps à écrire par le ticket J1-03. Ne change aucune signature.

## Manche virtuel de la souris, -1..1 par axe (y > 0 = vers le bas de l'écran). Lecture seule hors de cette classe.
var stick: Vector2 = Vector2.ZERO


## Reçoit un événement (appelé par _unhandled_input de la scène racine) : touches, boutons, mouvement de souris,
## InputEventAction (scénarios DebugHook).
func feed_event(_event: InputEvent) -> void:
	push_error("non implémenté : ticket J1-03")


## Calcule les commandes du pas (S2 § 1.3), purge les fronts montants, renvoie TOUJOURS le même objet.
func poll(_dt: float) -> ShipControls:
	push_error("non implémenté : ticket J1-03")
	return ShipControls.new()


## Vrai une seule fois par appui de l'action, jusqu'au prochain poll(). Lire les fronts AVANT poll().
func pressed(_action: StringName) -> bool:
	push_error("non implémenté : ticket J1-03")
	return false


## État courant (maintenu) de l'action.
func is_down(_action: StringName) -> bool:
	push_error("non implémenté : ticket J1-03")
	return false


## Souris capturée (MOUSE_MODE_CAPTURED) ou non. false → manche et deltas remis à zéro.
func set_captured(_captured: bool) -> void:
	push_error("non implémenté : ticket J1-03")


## Vrai si la souris est déclarée capturée.
func is_captured() -> bool:
	push_error("non implémenté : ticket J1-03")
	return false


## Perte du focus de la fenêtre : touches, boutons, fronts, manche et deltas remis à zéro.
func release_all() -> void:
	push_error("non implémenté : ticket J1-03")
