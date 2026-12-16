---
titre: Tests GUT 9.7.1 (unitaires et intégration)
description: À lire avant d'écrire ou de corriger un fichier game/tests/**/test_*.gd — structure, asserts existants, doubles et stubs, signaux, attentes (await), pièges.
fichiers: ["game/tests/**/*.gd"]
mots: [GUT, GutTest, assert_eq, watch_signals, double, stub, wait_physics_frames, wait_process_frames]
---
Vérifié avec GUT 9.7.1 (`game/addons/gut`) et Godot 4.8, avertissements = erreurs. Les fichiers de test sont chargés par
`tools/check.sh` comme le reste : **ils doivent être typés** (sinon : « Ignoring script … because it does not extend
GutTest », et ses tests ne comptent pas).

## Disposition
- `game/tests/unit/test_<module>.gd` : logique pure (`src/sim/`, `RefCounted`), sans scène.
- `game/tests/integration/test_<sujet>.gd` : nœuds, scènes, physique, autoloads.
- Fichier `extends GutTest`, préfixe `test_`, suffixe `.gd` (`.gutconfig.json`). Chaque test : `func test_<cas>() -> void:`.
- Crochets : `before_all`, `before_each`, `after_each`, `after_all` (tous `-> void`).
- Lancer : `tools/test.sh game/tests/unit/test_x.gd` (outil `godot_test`), tout : `tools/test.sh`. Code 0 seulement si
  au moins un test a tourné et tous passent.

## Ce qui fait échouer un test (constaté)
- Un assert faux. Un `push_error` NON attendu ou une erreur de script à l'exécution (« Unexpected Errors ») : le test
  échoue même si ses asserts passent.
- Un test sans assert est marqué **Risky** (non compté comme réussi). `pending("raison")` = en attente.
- Une erreur d'analyse (variable inutilisée, type manquant…) : le fichier entier est ignoré.

## Asserts disponibles (noms réels de test.gd)
`assert_eq(got, expected, text="")`, `assert_ne`, `assert_almost_eq(got, expected, error_interval)`, `assert_almost_ne`,
`assert_gt`, `assert_gte`, `assert_lt`, `assert_lte`, `assert_between(got, low, high)`, `assert_not_between`,
`assert_true`, `assert_false`, `assert_null`, `assert_not_null`, `assert_same`, `assert_not_same`,
`assert_has(obj, element)`, `assert_does_not_have`, `assert_is(obj, Classe)`, `assert_typeof(v, TYPE_INT)`,
`assert_not_typeof`, `assert_string_contains`, `assert_string_starts_with`, `assert_string_ends_with`,
`assert_eq_deep(v1, v2)`, `assert_ne_deep`, `assert_has_method`, `assert_has_signal`, `assert_connected`,
`assert_not_connected`, `assert_freed(obj, "nom")`, `assert_not_freed`, `assert_no_new_orphans`,
`assert_file_exists`, `assert_push_error(texte)`, `assert_push_error_count(n)`, `assert_engine_error(texte)`,
`assert_called`, `assert_not_called`, `assert_called_count(callable, n)`, `pass_test(texte)`, `fail_test(texte)`.
N'existent PAS : `assert_almost_equal`, `assert_raises`, `assert_vector_almost_eq`, `assert_contains`.
Vecteurs : `assert_almost_eq(v, Vector3(1, 2, 3), Vector3.ONE * 0.001)` ou comparer `v.distance_to(w) < 0.001` avec `assert_true`.
Tableau typé attendu : `assert_eq(f(), [2, 4] as Array[int])`.

## Recette : logique pure + signaux + double/stub
```gdscript
extends GutTest
## Tests de Health (logique pure).

var damage_cases: Array = [[1, 9], [4, 6], [99, 0]]

var _health: Health


func before_each() -> void:
	_health = Health.new(10)


func test_damage_reduces_hp() -> void:
	_health.damage(3)
	assert_eq(_health.hp, 7)


func test_ratio() -> void:
	_health.damage(5)
	assert_almost_eq(_health.ratio(), 0.5, 0.0001)


func test_died_emitted_once() -> void:
	watch_signals(_health)
	_health.damage(10)
	_health.damage(10)
	assert_signal_emitted(_health, "died")
	assert_signal_emit_count(_health, "died", 1)
	assert_signal_emitted_with_parameters(_health, "changed", [10, 0])


func test_signal_object_form() -> void:
	watch_signals(_health)
	_health.damage(1)
	assert_signal_emitted(_health.changed)
	assert_signal_not_emitted(_health.died)
	var params: Array = get_signal_parameters(_health, "changed")
	assert_eq(params, [10, 9])


func test_attack_with_stub() -> void:
	var dice: Dice = double(Dice).new()
	stub(dice, "roll").to_return(3)
	var attack := Attack.new(dice)
	attack.hit(_health)
	assert_eq(_health.hp, 4)
	assert_called(dice, "roll", [6])
	assert_called_count(dice.roll, 1)


func test_partial_double_keeps_real_code() -> void:
	var dice: Dice = partial_double(Dice).new()
	assert_eq(dice.roll(1), 1)
	assert_called(dice.roll)


func test_damage_table(p: Array = use_parameters(damage_cases)) -> void:
	_health.damage(int(p[0]))
	assert_eq(_health.hp, int(p[1]))


func test_push_error_is_expected() -> void:
	push_error("attendu")
	assert_push_error("attendu")
```
- `watch_signals(obj)` AVANT l'action. Forme objet + nom (`obj, "died"`) ou forme Signal (`obj.died`).
  Un autoload se surveille aussi : `watch_signals(Events)` puis `assert_signal_emitted(Events, "ship_destroyed")`.
- `double(Classe)` : toutes les méthodes ne font rien et rendent `null` sauf `stub(...).to_return(v)`.
  `partial_double(Classe)` : vrai code, mais espionnable. Autres stubs : `.to_do_nothing()`, `.to_call_super()`,
  `.to_call(callable)`, `.when_passed(1, 2)`. `double()` accepte une classe `class_name`, un script chargé ou une scène.
- Test paramétré : la variable du tableau de cas est un membre déclaré EN HAUT (ordre gdlint), le paramètre a pour
  défaut `use_parameters(tableau)`.

## Recette : nœuds, frames, temps, scène
```gdscript
extends GutTest

const SHIP_SCENE: PackedScene = preload("res://src/entities/ship.tscn")


func test_finished_after_duration() -> void:
	var cd := Countdown.new()
	cd.duration = 0.05
	add_child_autofree(cd)
	watch_signals(cd)
	var emitted: bool = await wait_for_signal(cd.finished, 2.0)
	assert_true(emitted, "finished émis avant 2 s")


func test_wait_until() -> void:
	var cd: Countdown = add_child_autofree(Countdown.new())
	cd.duration = 10.0
	await wait_process_frames(3)
	var stopped: bool = await wait_until(func() -> bool: return not cd.is_processing(), 0.2)
	assert_false(stopped, "toujours en cours après 0,2 s")


func test_flies_to_waypoint() -> void:
	var ship: ShipBody = SHIP_SCENE.instantiate()
	add_child_autofree(ship)  # _ready s'exécute ici ; les @onready sont prêts après
	ship.waypoints = [Vector3(0, 0, -10)]
	ship.state = ShipBody.State.FLYING
	await wait_physics_frames(30)
	assert_lt(ship.global_position.z, -0.1)


func test_freed_after_death() -> void:
	var ship: ShipBody = SHIP_SCENE.instantiate()
	add_child_autoqfree(ship)
	ship.take_hit("laser", 1000)
	await wait_seconds(0.6)
	assert_freed(ship, "vaisseau")
```
- Attentes : `await wait_physics_frames(n)` (compte `_physics_process`), `await wait_process_frames(n)` (compte `_process` ;
  alias `wait_idle_frames`), `await wait_seconds(s)`, `await wait_for_signal(sig, max_s)` et `await wait_until(callable, max_s)`
  rendent `true` si atteint avant le délai, `wait_while(callable, max_s)`. **`wait_frames` est obsolète** (message
  « deprecated ») : ne pas l'utiliser. Godot 3 / GUT 7 : `yield(yield_for(1), YIELD)` → `await wait_seconds(1)`.
- Mémoire : `add_child_autofree(n)` (libéré par `free()` en fin de test), `add_child_autoqfree(n)` (`queue_free()`, à
  préférer si le nœud a des `await`/timers), `autofree(obj)` / `autoqfree(obj)` pour un objet hors arbre. Un `Node`
  créé et jamais libéré = « orphan » signalé.
- Le test est une coroutine dès qu'il contient `await` : rien d'autre à déclarer.
- Physique : `await wait_physics_frames(n)` plutôt que des appels manuels à `_physics_process`.
- Entrées : `Input.parse_input_event(ev)` avec un `InputEventAction` (`action`, `pressed`, `strength`), puis attendre une frame.

## Pièges
- Valeurs attendues = celles du ticket (exemples chiffrés), jamais recopiées du code testé.
- `assert_eq(1, 1.0)` passe mais affiche « Float/Int comparison » : même type des deux côtés, `assert_almost_eq` pour les float.
- Dictionnaire/Array : `assert_eq` compare le contenu ; `assert_same` l'identité.
- Une variable affectée mais jamais lue (`var x: int = 1` puis `x += 1`) casse le chargement du fichier de test.
- `class_name` nouvelle : connue seulement après import ; `tools/test.sh` importe d'abord.
- Ne pas `await` sans borne sur un signal qui peut ne jamais venir : `wait_for_signal(sig, délai)`.
