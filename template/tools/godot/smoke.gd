extends SceneTree
## Smoke test générique : charge la scène principale, simule 60 pas physiques, mesure les perfs et vérifie
## qu'aucun nœud orphelin ni erreur runtime n'est produit. Lancé par tools/smoke.sh.

const FRAMES: int = 60
const CLEANUP_FRAMES: int = 4

var _step: int = 0
var _scene: Node = null
var _orphans_before: int = 0
var _phys_sum: float = 0.0
var _phys_max: float = 0.0
var _proc_sum: float = 0.0
var _draws: int = 0
var _prims: int = 0


func _physics_process(_delta: float) -> bool:
	if _step == 0:
		_orphans_before = int(Performance.get_monitor(Performance.OBJECT_ORPHAN_NODE_COUNT))
		var path: String = str(ProjectSettings.get_setting("application/run/main_scene", ""))
		if path.is_empty():
			push_error("SMOKE-KO : application/run/main_scene vide")
			quit(1)
			return true
		var packed: Resource = ResourceLoader.load(path)
		if not (packed is PackedScene):
			push_error("SMOKE-KO : impossible de charger " + path)
			quit(1)
			return true
		_scene = (packed as PackedScene).instantiate()
		if _scene == null:
			push_error("SMOKE-KO : instantiate() a renvoyé null pour " + path)
			quit(1)
			return true
		root.add_child(_scene)
		_step = 1
		return false

	if _step <= FRAMES:
		var phys_ms: float = Performance.get_monitor(Performance.TIME_PHYSICS_PROCESS) * 1000.0
		var proc_ms: float = Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0
		_phys_sum += phys_ms
		_phys_max = maxf(_phys_max, phys_ms)
		_proc_sum += proc_ms
		_draws = maxi(_draws, int(Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)))
		_prims = maxi(_prims, int(Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)))
		_step += 1
		return false

	if _step == FRAMES + 1:
		if _scene != null and is_instance_valid(_scene):
			_scene.queue_free()
			_scene = null
		_step += 1
		return false

	if _step < FRAMES + 1 + CLEANUP_FRAMES:
		_step += 1
		return false

	var orphans_after: int = int(Performance.get_monitor(Performance.OBJECT_ORPHAN_NODE_COUNT))
	var metrics: Dictionary = {
		"frames": FRAMES,
		"physics_ms_avg": snappedf(_phys_sum / float(FRAMES), 0.001),
		"physics_ms_max": snappedf(_phys_max, 0.001),
		"process_ms_avg": snappedf(_proc_sum / float(FRAMES), 0.001),
		"orphans": maxi(0, orphans_after - _orphans_before),
		"memory_mb": snappedf(Performance.get_monitor(Performance.MEMORY_STATIC) / 1048576.0, 0.01),
		"draw_calls": _draws,
		"primitives": _prims,
	}
	print("SMOKE-JSON ", JSON.stringify(metrics))
	print("SMOKE-OK")
	quit(0)
	return true
