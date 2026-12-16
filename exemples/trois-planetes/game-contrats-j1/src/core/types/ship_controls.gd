class_name ShipControls
extends RefCounted
## Commandes de pilotage d'un vaisseau pour un pas (contrat, S2 § 0.3). Données seules.
## Axes dans [-1, 1] ; signes (S2 § 0.1) : thrust > 0 avant, strafe > 0 droite, lift > 0 haut,
## pitch > 0 nez qui monte, yaw > 0 nez vers la droite, roll > 0 aile droite qui descend.

## Poussée avant (+1) / frein ou marche arrière (-1).
var thrust: float = 0.0
## Translation latérale : +1 = vers la droite.
var strafe: float = 0.0
## Translation verticale : +1 = vers le haut du vaisseau.
var lift: float = 0.0
## Tangage : +1 = nez qui monte.
var pitch: float = 0.0
## Lacet : +1 = nez vers la droite.
var yaw: float = 0.0
## Roulis : +1 = aile droite qui descend.
var roll: float = 0.0
## Turbo maintenu.
var boost: bool = false
## Tir laser maintenu.
var fire: bool = false
## Front montant « missile » de ce pas.
var missile: bool = false
## Interaction (minage, extracteur) maintenue.
var interact: bool = false


## Copie champ par champ (aucune référence partagée).
func copy_from(other: ShipControls) -> void:
	thrust = other.thrust
	strafe = other.strafe
	lift = other.lift
	pitch = other.pitch
	yaw = other.yaw
	roll = other.roll
	boost = other.boost
	fire = other.fire
	missile = other.missile
	interact = other.interact


## Remet toutes les commandes au repos (menu ouvert, perte du focus).
func reset() -> void:
	thrust = 0.0
	strafe = 0.0
	lift = 0.0
	pitch = 0.0
	yaw = 0.0
	roll = 0.0
	boost = false
	fire = false
	missile = false
	interact = false
