extends Node3D
## Racine du jeu. Reste ≤ 300 lignes : il n'appelle que des modules d'intégration.
## Squelette initial : caméra, lumière et une sphère témoin (« Placeholder ») pour vérifier rendu et captures.
## L'architecture du projet remplace ce contenu.


func _ready() -> void:
	DebugHook.register_command("ping", _ping)


func _ping() -> String:
	return "pong"
