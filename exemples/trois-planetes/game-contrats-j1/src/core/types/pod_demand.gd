class_name PodDemand
extends RefCounted
## Demande envoyée aux nacelles et au réacteur principal (contrat, S2 § 0.3).
## Calculée par la sim, jamais par les touches.

## Avant / arrière, -1..1 (négatif = freinage).
var forward: float = 0.0
## Haut / bas, -1..1.
var up: float = 0.0
## Roulis, -1..1.
var roll: float = 0.0
## Réacteur principal, 0..1.
var main: float = 0.0


## Remet la demande à zéro.
func reset() -> void:
	forward = 0.0
	up = 0.0
	roll = 0.0
	main = 0.0
