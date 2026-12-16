---
titre: Effekseer (effets de particules .efkefc)
description: Pour jouer un effet visuel Effekseer (explosion, laser, impact) — conversion .efkproj → .efkefc, import des .efkefc, EffekseerEmitter3D, lecture/arrêt/autofree, effets d'exemple fournis, limites en headless.
fichiers: ["game/src/fx/**", "game/assets/fx/**"]
mots: [Effekseer, EffekseerEmitter3D, EffekseerEffect, EffekseerSystem, efkefc, "effet de particules"]
---
# Effekseer pour Godot 4 (1.80.5.1, `game/addons/effekseer`) — vérifié (headless + rendu lavapipe)

Classes (`.cache/godot-api/extensions/doc_classes/Effekseer*.xml`) :
- `EffekseerEffect` (Resource) : un effet importé. `calculate_duration() -> float` (s), `scale`.
- `EffekseerEmitter3D` (VisualInstance3D) : `effect`, `autoplay` (défaut true), `autofree` (défaut false), `paused`,
  `speed`, `color`, `target_position` ; `play()`, `stop()`, `stop_root()`, `is_playing()`, `send_trigger(i)`,
  `set_dynamic_input(i, v)` ; signal `finished`.
- `EffekseerSystem` (singleton global) : `spawn_effect_3d(effect, parent, xform) -> EffekseerEmitter3D`,
  `stop_all_effects()`, `set_paused_to_all_effects(bool)`, `get_total_instance_count()`.
Il n'existe pas de `EffekseerEmitter` (sans 3D), ni `play_effect()`, ni `EffekseerEffect.instantiate()`.

## Prérequis : le plugin doit être ACTIVÉ pour importer les .efkefc (constaté)
L'import `.efkefc` → `EffekseerEffect` est un EditorImportPlugin de `addons/effekseer/plugin.gd`. Sans
```
[editor_plugins]
enabled=PackedStringArray("res://addons/effekseer/plugin.cfg")
```
dans `game/project.godot`, aucun `.efkefc.import` n'est créé et `load("res://…efkefc")` → « No loader found ».
`project.godot` est réservé : si la ligne manque, le demander (ticket contrat/architecture), ne pas contourner.
Contournement testé et REFUSÉ : `EffekseerEffect.new()` + `import(chemin, true)` + `load()` charge les octets et les
textures mais l'émetteur ne joue jamais (`is_playing()` false, durée 0).

## Fichiers d'effet
- Format accepté : **`.efkefc` uniquement** (pas `.efkproj`, ancien format, ni `.efk`).
- Effets CC-0 prêts : `vendor/effekseer-samples/` — `.efkefc` dans `00_Basic/` (Laser01-03, Simple_Turbulence_Fireworks,
  Simple_Sprite_BillBoard, Simple_Ring_Shape1…), `00_MaterialBasic/`, `00_Version16/` (Aura01, Barrior01,
  ForceFieldTornado…), `02_Tktk03/` (Light, ToonHit, ToonWater), `03_Hanmado01/Effect/`. Les dossiers `01_*` ne
  contiennent que des `.efkproj` : à convertir d'abord (`.bin/effekseer-convert`, voir plus bas).
- Copier l'effet AVEC ses dossiers voisins (`Texture/`, `Model/`, `Material/`) : les chemins internes sont relatifs
  (ex. `Texture/LaserMain01.png` à côté du `.efkefc`). Ex. `cp -r vendor/effekseer-samples/00_Basic/{Laser01.efkefc,Texture}
  game/assets/fx/`. Crédit apprécié : « Effekseer » + auteur.
- Créer/modifier un effet demande l'éditeur graphique `.bin/effekseer/Effekseer` (humain). Mais un projet `.efkproj`
  (ex. `vendor/effekseer-samples/01_*/`) se CONVERTIT en ligne de commande, vérifié :
  `.bin/effekseer-convert vendor/effekseer-samples/01_NextSoft01/MagicCold.efkproj game/assets/fx/magic_cold.efkefc`
  (copie aussi ses textures à côté, mêmes chemins relatifs que dans le dossier d'origine), puis import Godot.
- Options d'import (`.efkefc.import` › `[params]`) : `scale=1.0` (les exemples sont petits : ~1-3 m), `data_type`, `compress`.

## Recette (vérifiée : rendu visible, `finished` émis, autofree libère le nœud)
```gdscript
class_name FxPlayer
extends Node3D
## Joue des effets Effekseer importés (.efkefc → EffekseerEffect).

const EXPLOSION: EffekseerEffect = preload("res://fx/Simple_Turbulence_Fireworks.efkefc")


func boom(at: Vector3) -> EffekseerEmitter3D:
	var em: EffekseerEmitter3D = EffekseerEmitter3D.new()
	em.effect = EXPLOSION
	em.autoplay = true       # joue à l'entrée dans l'arbre
	em.autofree = true       # se libère à la fin de l'effet
	add_child(em)
	em.global_position = at
	return em


func spawn(effect: EffekseerEffect, at: Vector3) -> EffekseerEmitter3D:
	# Variante en une ligne : l'émetteur est créé, ajouté sous `self` et lancé.
	return EffekseerSystem.spawn_effect_3d(effect, self, Transform3D(Basis.IDENTITY, at))
```
(adapter le chemin : `res://assets/fx/…` dans le jeu). Rejouer un émetteur existant : `em.stop()` puis `em.play()`.
Taille : `em.scale = Vector3.ONE * 5.0` (nœud) ou option d'import `scale`.
Constaté : Fireworks dure 5.65 s, Laser01 1.33 s ; `finished` est émis à la fin naturelle mais PAS après `stop()`.

## Headless (tests GUT, `tools/check.sh`) — constaté
- Le chargement, `play()`, `is_playing()` (→ true) et `stop()` fonctionnent.
- L'effet **n'avance pas** : `finished` n'est jamais émis, `autofree` ne libère rien, `get_total_instance_count()` = 0.
  → Un test ne doit jamais `await em.finished` ; tester seulement « un émetteur a été créé avec le bon effet ».
- Bruit connu à la sortie : `Attempt to disconnect a nonexistent connection … EffekseerSystem::_update_pre_draw` (sans effet).
- Le rendu réel se vérifie par une capture (`tools/screens.sh`) : vérifié sous Xvfb + lavapipe (Vulkan).

## Pièges
- `preload` d'un `.efkefc` non importé → erreur d'analyse du script entier : vérifier que `X.efkefc.import` existe.
- Beaucoup d'émetteurs simultanés : limites `effekseer/instance_max_count` (4000), `square_max_count`, `draw_max_count`
  (réglages projet ajoutés par le plugin).
- Particules Godot natives (`GPUParticles3D`) restent une alternative quand aucun effet d'exemple ne convient.
