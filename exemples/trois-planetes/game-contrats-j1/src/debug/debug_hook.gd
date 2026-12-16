extends Node
## Autoload « DebugHook » : joue un scénario JSON passé en ligne de commande, prend des captures, puis quitte.
##
## Inactif en jeu normal. Activé par les arguments utilisateur (après « -- ») :
##   --scenario=res://scenarios/<nom>.json   scénario à jouer
##   --shots=/chemin/absolu                   dossier des captures (défaut : user://shots)
##   --max-seconds=120                        délai maximum, puis sortie en code 2
##
## Format du scénario :
##   { "scene": "res://...tscn" (facultatif),
##     "steps": [ {"wait_frames": 30}, {"wait_seconds": 1.5},
##                {"call": "teleport", "args": [0, 1200, 0]},
##                {"press": "thrust", "seconds": 0.5},
##                {"screenshot": "vue-espace"}, {"expect": "player_alive", "equals": true},
##                {"expect": "player_speed", "min": 10, "max": 82},
##                {"wait_until": "terrain_ready", "equals": true, "timeout": 30} ] }
## Les commandes « call », « expect » et « wait_until » sont enregistrées par le jeu avec register_command().
## « expect » accepte « equals », « min », « max » (bornes incluses). « wait_until » attend qu'elles soient vraies.
## Commande intégrée : « hold » [action, secondes] appuie sur une action SANS bloquer le scénario.
## « press » et « hold » envoient des InputEventAction (Input.parse_input_event) : le jeu les reçoit dans
## _unhandled_input comme une vraie touche (ShipInput.feed_event), et Input.is_action_pressed suit aussi.
## Les nombres JSON sont convertis en int quand le paramètre de la commande est un int.
## Une étape inconnue, une commande absente ou une attente fausse termine en code 1.

const DEFAULT_MAX_SECONDS := 120.0

var _commands: Dictionary[String, Callable] = {}
var _active := false
var _shots_dir := "user://shots"
var _failures: PackedStringArray = []


## Enregistre une commande de debug utilisable par les scénarios (« call » et « expect »).
func register_command(command_name: String, callable: Callable) -> void:
	_commands[command_name] = callable


## Vrai si un scénario est en cours (le jeu peut alors couper les menus, la souris capturée, etc.).
func is_active() -> bool:
	return _active


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	register_command("hold", _hold)
	var args := _parse_args(OS.get_cmdline_user_args())
	if not args.has("scenario"):
		return
	_active = true
	_shots_dir = args.get("shots", _shots_dir)
	var max_seconds := float(args.get("max-seconds", DEFAULT_MAX_SECONDS))
	get_tree().create_timer(max_seconds, true, false, true).timeout.connect(_on_timeout)
	_run.call_deferred(String(args["scenario"]))


func _parse_args(raw: PackedStringArray) -> Dictionary:
	var out := {}
	for arg in raw:
		if arg.begins_with("--") and arg.contains("="):
			var parts := arg.substr(2).split("=", true, 1)
			out[parts[0]] = parts[1]
	return out


func _run(path: String) -> void:
	var text := FileAccess.get_file_as_string(path)
	var data: Variant = JSON.parse_string(text)
	if typeof(data) != TYPE_DICTIONARY:
		_fail("scénario illisible : %s" % path)
		_finish()
		return
	var scenario: Dictionary = data
	if scenario.has("scene"):
		get_tree().change_scene_to_file(String(scenario["scene"]))
		await get_tree().process_frame
		await get_tree().process_frame
	DirAccess.make_dir_recursive_absolute(_shots_dir)
	for step: Dictionary in scenario.get("steps", []):
		await _step(step)
		if not _failures.is_empty():
			break
	_finish()


func _step(step: Dictionary) -> void:
	if step.has("wait_frames"):
		for i in int(step["wait_frames"]):
			await get_tree().process_frame
	elif step.has("wait_seconds"):
		await get_tree().create_timer(float(step["wait_seconds"]), true, false, true).timeout
	elif step.has("call"):
		var command := String(step["call"])
		if not _commands.has(command):
			_fail("commande de debug inconnue : %s" % command)
			return
		_invoke(command, step)
	elif step.has("expect"):
		var command := String(step["expect"])
		if not _commands.has(command):
			_fail("commande de debug inconnue : %s" % command)
			return
		var got: Variant = _invoke(command, step)
		var problem := _check(got, step)
		if problem != "":
			_fail("attente %s : obtenu %s, %s" % [command, got, problem])
		print("[debug] %s = %s" % [command, got])
	elif step.has("wait_until"):
		var command := String(step["wait_until"])
		if not _commands.has(command):
			_fail("commande de debug inconnue : %s" % command)
			return
		var deadline := Time.get_ticks_msec() + int(float(step.get("timeout", 30.0)) * 1000.0)
		var got: Variant = _invoke(command, step)
		while _check(got, step) != "":
			if Time.get_ticks_msec() > deadline:
				_fail("wait_until %s : toujours %s après %s s (%s)" % [command, got, step.get("timeout", 30.0), _check(got, step)])
				return
			await get_tree().process_frame
			got = _invoke(command, step)
		print("[debug] %s = %s" % [command, got])
	elif step.has("press"):
		var action := String(step["press"])
		_send_action(action, true)
		await get_tree().create_timer(float(step.get("seconds", 0.2)), true, false, true).timeout
		_send_action(action, false)
	elif step.has("screenshot"):
		await RenderingServer.frame_post_draw
		var image := get_viewport().get_texture().get_image()
		var file := "%s/%s.png" % [_shots_dir, String(step["screenshot"])]
		var err := image.save_png(file)
		if err != OK:
			_fail("capture impossible : %s (%s)" % [file, error_string(err)])
		else:
			print("[debug] capture %s" % ProjectSettings.globalize_path(file))
	else:
		_fail("étape inconnue : %s" % JSON.stringify(step))


## Appelle une commande en convertissant les nombres JSON (toujours float) en int quand le paramètre est un int.
func _invoke(command: String, step: Dictionary) -> Variant:
	var callable: Callable = _commands[command]
	var args: Array = step.get("args", []).duplicate()
	var target := callable.get_object()
	if target != null:
		for method: Dictionary in target.get_method_list():
			if method["name"] == callable.get_method():
				var params: Array = method["args"]
				for i in mini(args.size(), params.size()):
					if int(params[i]["type"]) == TYPE_INT and typeof(args[i]) == TYPE_FLOAT:
						args[i] = int(args[i])
				break
	return callable.callv(args)


## Chaîne vide si la valeur respecte « equals », « min » et « max » de l'étape ; sinon ce qui ne va pas.
func _check(got: Variant, step: Dictionary) -> String:
	if step.has("equals") and got != step["equals"]:
		if not (typeof(got) in [TYPE_INT, TYPE_FLOAT] and is_equal_approx(float(got), float(step["equals"]))):
			return "attendu %s" % step["equals"]
	if step.has("min") and float(got) < float(step["min"]):
		return "attendu ≥ %s" % step["min"]
	if step.has("max") and float(got) > float(step["max"]):
		return "attendu ≤ %s" % step["max"]
	return ""


func _hold(action: String, seconds: float) -> void:
	_send_action(action, true)
	get_tree().create_timer(seconds, true, false, true).timeout.connect(_send_action.bind(action, false))


## Simule l'appui (pressed = true) ou le relâchement d'une action de l'InputMap, comme une vraie touche.
func _send_action(action: String, pressed: bool) -> void:
	var event := InputEventAction.new()
	event.action = StringName(action)
	event.pressed = pressed
	event.strength = 1.0 if pressed else 0.0
	Input.parse_input_event(event)


func _fail(message: String) -> void:
	_failures.append(message)
	push_error("[debug] " + message)


func _on_timeout() -> void:
	push_error("[debug] délai maximum dépassé")
	get_tree().quit(2)


func _finish() -> void:
	get_tree().quit(1 if not _failures.is_empty() else 0)
