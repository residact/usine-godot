---
titre: LimboAI 1.9 (arbres de comportement, machines à états)
description: Pour toute IA d'ennemi ou de PNJ — arbre de comportement (BTPlayer, BehaviorTree, tâches BTAction/BTCondition en GDScript) ou machine à états hiérarchique (LimboHSM, LimboState).
fichiers: ["game/src/ai/**"]
mots: [LimboAI, BTPlayer, BehaviorTree, BTAction, BTCondition, Blackboard, LimboHSM, LimboState, BTState, "arbre de comportement", "machine à états"]
---
# LimboAI 1.9 — vérifié sur l'extension installée (Godot 4.8)

Extension GDExtension (`game/addons/limboai/bin/limboai.gdextension`) : les classes sont globales, rien à activer.
Référence complète : `.cache/godot-api/extensions/doc_classes/BT*.xml`, `Limbo*.xml`, `Blackboard*.xml`.

## Quand utiliser quoi
- **LimboHSM + LimboState** : peu d'états nets (patrouille / poursuite / fuite), transitions par événements.
- **BehaviorTree + BTPlayer** : décisions composées (séquences, sélecteurs, conditions, attentes).
- **BTState** : un état de la HSM qui exécute un arbre ; émet `success_event` / `failure_event` à la fin.
- Logique testable sans scène → garder les calculs dans `src/sim/`, les tâches ne font qu'appeler.

## Classes et membres essentiels (vérifiés)
- `BT.Status` : `FRESH`, `RUNNING`, `FAILURE`, `SUCCESS` (accessibles sans préfixe dans une tâche).
- `BTTask` (base de toutes les tâches) — virtuelles : `_setup()`, `_enter()`, `_exit()`, `_tick(delta: float) -> Status`,
  `_generate_name() -> String`. Propriétés : `agent: Node`, `blackboard: Blackboard`, `scene_root`, `elapsed_time`,
  `status`, `custom_name`. Méthodes : `add_child(task)`, `get_child(i)`, `get_child_count()`, `get_task_name()`, `abort()`.
- `BTAction`, `BTCondition` : bases pour tes tâches (aucune méthode en plus).
- Composites : `BTSequence`, `BTSelector`, `BTParallel`, `BTDynamicSequence`, `BTDynamicSelector`, `BTRandomSelector`.
- Décorateurs : `BTInvert`, `BTRepeat` (`times`, `forever`), `BTCooldown` (`duration`), `BTTimeLimit`, `BTAlwaysSucceed`.
- Actions prêtes : `BTWait` (`duration`), `BTSetVar` / `BTCheckVar` (`variable`, `value: BBVariant`), `BTCallMethod`, `BTSubtree`.
- `BehaviorTree` (Resource) : `set_root_task(task)`, `get_root_task()`, `blackboard_plan`, `instantiate(agent, bb, owner)`.
- `BTPlayer` (Node) : `behavior_tree`, `blackboard`, `agent_node` (défaut `".."` = le parent), `active`, `update_mode`
  (`BTPlayer.UpdateMode.IDLE | PHYSICS | MANUAL`, défaut PHYSICS), `update(delta)`, `restart()`,
  `set_scene_root_hint(node)`. Signaux : `behavior_tree_finished(status: int)`, `updated(status: int)`.
- `Blackboard` : `set_var(nom, valeur)`, `get_var(nom, défaut = null, complain = true)`, `has_var`, `erase_var`,
  `bind_var_to_property(nom, objet, propriété)`, `get_vars_as_dict()`.
- `LimboState` (Node) — virtuelles : `_setup()`, `_enter()`, `_exit()`, `_update(delta)`. Méthodes : `dispatch(événement,
  cargo = null) -> bool`, `add_event_handler(événement, callable)`, `get_cargo()`, `named(nom)`, `call_on_enter(c)`,
  `call_on_exit(c)`, `call_on_update(c)`, `is_active()`. Propriétés : `agent`, `blackboard`, `EVENT_FINISHED`.
  Signaux : `entered`, `exited`, `updated(delta)`.
- `LimboHSM` (hérite de LimboState) : `add_transition(de, vers, événement, garde = Callable())`, `initial_state`,
  `ANYSTATE` (propriété, source « depuis n'importe quel état »), `initialize(agent)`, `set_active(true)`,
  `get_active_state()`, `change_active_state(état)`. Signal `active_state_changed(current, previous)`.
- `LimboUtility.get_status_name(status)` → "SUCCESS"… ; `LimboUtility.decorate_var(nom)` → "$nom".

## Recette 1 — tâche personnalisée (fichier à part, `@tool` pour l'éditeur)
```gdscript
@tool
class_name BTMoveToTarget
extends BTAction
## Avance l'agent (Node3D) vers la position lue dans le blackboard.

@export var speed: float = 5.0
@export var tolerance: float = 0.5
@export var target_var: StringName = &"target_pos"


func _generate_name() -> String:
	return "Aller vers %s" % LimboUtility.decorate_var(target_var)


func _enter() -> void:
	blackboard.set_var(&"arrived", false)


func _tick(delta: float) -> Status:
	var body: Node3D = agent as Node3D
	var target: Vector3 = blackboard.get_var(target_var, Vector3.ZERO)
	var to_target: Vector3 = target - body.global_position
	if to_target.length() <= tolerance:
		blackboard.set_var(&"arrived", true)
		return SUCCESS
	body.global_position += to_target.normalized() * minf(speed * delta, to_target.length())
	return RUNNING
```
Condition : même forme, `extends BTCondition`, `_tick` rend `SUCCESS` ou `FAILURE` (jamais RUNNING).
`func _tick(_delta: float) -> Status:` — préfixer `_` un paramètre inutilisé (avertissement unused_parameter).

## Recette 2 — arbre construit en code et joué par un BTPlayer
```gdscript
func _build_ai(agent: Node3D) -> BTPlayer:
	var seq: BTSequence = BTSequence.new()
	var move: BTMoveToTarget = BTMoveToTarget.new()
	move.speed = 10.0
	var wait: BTWait = BTWait.new()
	wait.duration = 0.5
	seq.add_child(move)
	seq.add_child(wait)
	var bt: BehaviorTree = BehaviorTree.new()
	bt.set_root_task(seq)
	bt.blackboard_plan = BlackboardPlan.new()
	var player: BTPlayer = BTPlayer.new()
	player.behavior_tree = bt
	player.update_mode = BTPlayer.UpdateMode.PHYSICS
	player.set_scene_root_hint(agent)   # OBLIGATOIRE si le BTPlayer n'a pas d'owner (créé en code)
	agent.add_child(player)             # agent_node vaut ".." : l'agent est le parent
	player.blackboard.set_var(&"target_pos", Vector3(3, 0, 0))
	player.behavior_tree_finished.connect(func(status: int) -> void:
		print(LimboUtility.get_status_name(status)))
	return player
```

## Recette 3 — machine à états en code
```gdscript
func _build_hsm(agent: Node3D) -> LimboHSM:
	var hsm: LimboHSM = LimboHSM.new()
	var idle: LimboState = LimboState.new().named("Idle")
	var chase: LimboState = LimboState.new().named("Chase")
	chase.call_on_enter(func() -> void: print("cible : ", chase.get_cargo()))
	hsm.add_child(idle)
	hsm.add_child(chase)
	hsm.add_transition(idle, chase, &"see_enemy")
	hsm.add_transition(hsm.ANYSTATE, idle, &"lost")
	hsm.initial_state = idle
	agent.add_child(hsm)
	hsm.initialize(agent)     # APRÈS add_child de tous les états
	hsm.set_active(true)
	return hsm
# Ailleurs : hsm.dispatch(&"see_enemy", ennemi)  → true si une transition a eu lieu.
```
État en classe (`class_name PatrolState extends LimboState`) : surcharger `_setup`, `_enter`, `_update(_delta: float)`,
finir par `dispatch(EVENT_FINISHED)` ; gestionnaire d'événement : `add_event_handler(&"ping", _on_ping)` dans `_setup`,
avec `func _on_ping(cargo: Variant = null) -> bool` (rendre true = événement consommé).
`BTState` dans une HSM : `bt_state.behavior_tree = bt`, `bt_state.set_scene_root_hint(agent)` (même piège), puis
`hsm.add_transition(bt_state, autre, bt_state.success_event)`.

## Pièges (constatés)
- **BTPlayer / BTState créé en code sans owner** → « Failed to detect scene root » et l'arbre ne tourne pas :
  appeler `set_scene_root_hint(noeud)` avant `add_child`. Dans une scène `.tscn`, l'owner suffit.
- L'arbre **recommence** automatiquement après SUCCESS/FAILURE : `behavior_tree_finished` est émis à chaque fin.
  Pour l'arrêter : `player.active = false`.
- `player.blackboard` existe dès `BTPlayer.new()` ; une variable lue sans exister → erreur affichée (sauf
  `get_var(nom, défaut, false)`).
- Un nouveau `class_name` n'est visible qu'après un import (`tools/check.sh` le fait).
- Pas de `Status.SUCCESS` dans une classe qui n'hérite pas de BTTask : utiliser `BT.SUCCESS`.
- Il n'existe pas de `BTPlayer.tick()`, `Blackboard.get()`/`set()` pour les variables, ni de `LimboHSM.transition_to()`.
- Le BTPlayer s'initialise en entrant dans l'arbre de scène : un `update()` avant → « doesn't have a behavior tree ».
- Tests GUT : faire avancer avec `player.update_mode = BTPlayer.UpdateMode.MANUAL` puis `player.update(delta)`.
