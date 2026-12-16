extends Node3D
## Racine du jeu. Reste ≤ 300 lignes : il n'appelle que des modules d'intégration (docs/03-architecture-godot.md § 1.2).
## Squelette J0 : caméra, lumière et une sphère témoin (« Placeholder », à retirer au J1) pour les captures.


func _ready() -> void:
	DebugHook.register_command("ping", _ping)


func _ping() -> String:
	return "pong"
