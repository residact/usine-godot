class_name InputSetup
extends RefCounted
## Construit les actions de l'InputMap depuis Cfg.Keys (contrat J1-01, docs/02-stack-godot.md § 2.1).
## Appelé UNE fois au démarrage par chaque scène racine (main.gd, testbed.gd) et par les tests GUT (before_all).
## Idempotent : une action déjà présente est vidée puis reconstruite. Touches PHYSIQUES (AZERTY = QWERTY).
##
## Actions (nom exact → touche physique QWERTY, AZERTY entre parenthèses) :
##   thrust_forward  W (Z)          thrust_back   S          roll_left  A (Q)     roll_right  D
##   yaw_left        Q (A)          yaw_right     E          strafe_left / strafe_right : flèches gauche / droite
##   lift_up         Espace         lift_down     Ctrl GAUCHE (location = KEY_LOCATION_LEFT)
##   boost           Maj GAUCHE (location = KEY_LOCATION_LEFT)   interact  F
##   gear G   flight_assist V   base_menu B   minimap M (« , » en AZERTY)   pause Échap
##   missile         R  ET clic droit (Cfg.Keys.MISSILE_BUTTON)
##   fire            clic gauche (Cfg.Keys.FIRE_BUTTON)
## Piège : un InputEventKey de test pour Ctrl ou Maj doit porter location = KEY_LOCATION_LEFT,
## sinon il ne correspond pas à l'action.

const THRUST_FORWARD: StringName = &"thrust_forward"
const THRUST_BACK: StringName = &"thrust_back"
const ROLL_LEFT: StringName = &"roll_left"
const ROLL_RIGHT: StringName = &"roll_right"
const YAW_LEFT: StringName = &"yaw_left"
const YAW_RIGHT: StringName = &"yaw_right"
const STRAFE_LEFT: StringName = &"strafe_left"
const STRAFE_RIGHT: StringName = &"strafe_right"
const LIFT_UP: StringName = &"lift_up"
const LIFT_DOWN: StringName = &"lift_down"
const BOOST: StringName = &"boost"
const INTERACT: StringName = &"interact"
const GEAR: StringName = &"gear"
const FLIGHT_ASSIST: StringName = &"flight_assist"
const BASE_MENU: StringName = &"base_menu"
const MISSILE: StringName = &"missile"
const MINIMAP: StringName = &"minimap"
const PAUSE: StringName = &"pause"
const FIRE: StringName = &"fire"
## Toutes les actions, dans l'ordre ci-dessus.
const ALL: Array[StringName] = [
	THRUST_FORWARD, THRUST_BACK, ROLL_LEFT, ROLL_RIGHT, YAW_LEFT, YAW_RIGHT, STRAFE_LEFT, STRAFE_RIGHT,
	LIFT_UP, LIFT_DOWN, BOOST, INTERACT, GEAR, FLIGHT_ASSIST, BASE_MENU, MISSILE, MINIMAP, PAUSE, FIRE,
]


## Crée (ou recrée) toutes les actions de ALL avec leurs touches de Cfg.Keys.
static func ensure_actions() -> void:
	_bind_key(THRUST_FORWARD, Cfg.Keys.THRUST_FORWARD)
	_bind_key(THRUST_BACK, Cfg.Keys.THRUST_BACK)
	_bind_key(ROLL_LEFT, Cfg.Keys.ROLL_LEFT)
	_bind_key(ROLL_RIGHT, Cfg.Keys.ROLL_RIGHT)
	_bind_key(YAW_LEFT, Cfg.Keys.YAW_LEFT)
	_bind_key(YAW_RIGHT, Cfg.Keys.YAW_RIGHT)
	_bind_key(STRAFE_LEFT, Cfg.Keys.STRAFE_LEFT)
	_bind_key(STRAFE_RIGHT, Cfg.Keys.STRAFE_RIGHT)
	_bind_key(LIFT_UP, Cfg.Keys.UP)
	_bind_key(LIFT_DOWN, Cfg.Keys.DOWN, KEY_LOCATION_LEFT)
	_bind_key(BOOST, Cfg.Keys.BOOST, KEY_LOCATION_LEFT)
	_bind_key(INTERACT, Cfg.Keys.INTERACT)
	_bind_key(GEAR, Cfg.Keys.GEAR)
	_bind_key(FLIGHT_ASSIST, Cfg.Keys.FLIGHT_ASSIST)
	_bind_key(BASE_MENU, Cfg.Keys.BASE_MENU)
	_bind_key(MISSILE, Cfg.Keys.MISSILE)
	_add_mouse_button(MISSILE, Cfg.Keys.MISSILE_BUTTON)
	_bind_key(MINIMAP, Cfg.Keys.MINIMAP)
	_bind_key(PAUSE, Cfg.Keys.PAUSE)
	_reset_action(FIRE)
	_add_mouse_button(FIRE, Cfg.Keys.FIRE_BUTTON)


## Événement clavier physique (utile aussi aux tests pour simuler une touche).
static func key_event(key: Key, pressed: bool, location: KeyLocation = KEY_LOCATION_UNSPECIFIED) -> InputEventKey:
	var event: InputEventKey = InputEventKey.new()
	event.physical_keycode = key
	event.location = location
	event.pressed = pressed
	return event


static func _bind_key(action: StringName, key: Key, location: KeyLocation = KEY_LOCATION_UNSPECIFIED) -> void:
	_reset_action(action)
	InputMap.action_add_event(action, key_event(key, false, location))


static func _add_mouse_button(action: StringName, button: MouseButton) -> void:
	var event: InputEventMouseButton = InputEventMouseButton.new()
	event.button_index = button
	InputMap.action_add_event(action, event)


static func _reset_action(action: StringName) -> void:
	if InputMap.has_action(action):
		InputMap.action_erase_events(action)
	else:
		InputMap.add_action(action)
