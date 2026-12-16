extends SceneTree
## Charge chaque script et chaque scène du projet (hors addons) pour révéler les erreurs d'analyse et les
## avertissements réglés en erreur dans project.godot. Lancé par tools/check.sh : godot --headless --path game -s <ce fichier>.
## Sortie : « CHECK-KO <chemin> » par échec, puis « CHECK-FIN <ok> <ko> ». Code de sortie 1 si un échec.

const ROOTS: Array[String] = ["res://src", "res://tests", "res://scenarios"]


var _done: bool = false


func _process(_delta: float) -> bool:
	# Au premier pas : les autoloads (Events, DebugHook) sont alors enregistrés.
	if not _done:
		_done = true
		_check()
	return false


func _check() -> void:
	var files: Array[String] = []
	for top: String in ROOTS:
		_collect(top, files)
	var ko: int = 0
	for path: String in files:
		var res: Resource = ResourceLoader.load(path, "", ResourceLoader.CACHE_MODE_IGNORE)
		var bad: bool = res == null
		if not bad and res is GDScript:
			bad = not (res as GDScript).can_instantiate() and not _is_abstract_ok(res as GDScript)
		if bad:
			ko += 1
			print("CHECK-KO ", path)
	print("CHECK-FIN ", files.size() - ko, " ", ko)
	quit(1 if ko > 0 else 0)


func _is_abstract_ok(script: GDScript) -> bool:
	# Un script qui hérite d'un type non instanciable (ex. une classe statique pure) n'est pas une erreur.
	return script.get_instance_base_type() == &"" or script.source_code.contains("@abstract")


func _collect(dir_path: String, out: Array[String]) -> void:
	var dir: DirAccess = DirAccess.open(dir_path)
	if dir == null:
		return
	for sub: String in dir.get_directories():
		if not sub.begins_with("."):
			_collect(dir_path.path_join(sub), out)
	for file: String in dir.get_files():
		if file.ends_with(".gd") or file.ends_with(".tscn") or file.ends_with(".tres"):
			out.append(dir_path.path_join(file))
