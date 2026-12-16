class_name Assets
extends RefCounted
## Modèles 3D du jeu (S5 § 1.1) : liste, préchargement, instanciation. Seul fichier autorisé à utiliser load().
## Un modèle = res://assets/models/<nom>.glb (produit par tools/asset.sh), nez vers -Z, aucune rotation au chargement.
## STUB (contrat J1-01) : corps à écrire par le ticket J1-08. Ne change aucune signature.

## Dossier des modèles.
const MODELS_DIR: String = "res://assets/models/"
## Modèles connus du jeu (les jalons suivants en ajoutent).
const MODELS: PackedStringArray = ["player_ship"]


## Charge en cache chaque modèle de MODELS dont le .glb existe. Renvoie le nombre de modèles chargés.
static func preload_all() -> int:
	push_error("non implémenté : ticket J1-08")
	return 0


## Vrai si model_name est dans MODELS ET que son .glb existe.
static func has_model(_model_name: String) -> bool:
	push_error("non implémenté : ticket J1-08")
	return false


## Nouvelle instance du modèle (Node3D, nom du nœud = model_name). Modèle absent ou inconnu : jamais null,
## renvoie un Node3D de remplacement contenant un MeshInstance3D nommé « Placeholder ».
static func instantiate_model(_model_name: String) -> Node3D:
	push_error("non implémenté : ticket J1-08")
	return Node3D.new()


## Vide le cache (tests).
static func clear_cache() -> void:
	push_error("non implémenté : ticket J1-08")
