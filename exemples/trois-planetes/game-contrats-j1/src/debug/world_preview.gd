extends Node3D
## Scène d'aperçu du monde (outil de l'architecte, J1-01) : planète A, soleil, étoiles, caméra libre.
## Sert aux captures des tickets visuels du J1 (J1-10, J1-11, J1-12) AVANT l'intégration de main.gd.
## Scénarios : game/scenarios/j1_preview_planet.json, game/scenarios/j1_preview_sky.json.
## Commandes DebugHook : preview_view(altitude, lat_deg, lon_deg, pitch_deg), preview_ready() -> bool.
## pitch_deg > 0 : la caméra regarde au-dessus de l'horizon ; -90 : droit vers le sol.

var _camera: Camera3D
var _sun: SunLight
var _stars: Stars
var _planet: PlanetBody


func _ready() -> void:
	var env: WorldEnv = WorldEnv.new()
	env.name = "WorldEnv"
	add_child(env)
	env.setup()
	_sun = SunLight.new()
	_sun.name = "SunLight"
	add_child(_sun)
	_sun.set_phase(Cfg.Base.START_SUN_PHASE)
	_stars = Stars.new()
	_stars.name = "Stars"
	add_child(_stars)
	_stars.build(Cfg.StarField.COUNT, Cfg.StarField.SEED)
	_planet = PlanetBody.new()
	add_child(_planet)
	var material: ShaderMaterial = PlanetMaterials.terrain_material(Cfg.Spawn.PLANET)
	# Tant que J1-11 n'est pas fait, le matériau n'a pas de shader : matériau par défaut de Voxel Tools.
	_planet.setup(Cfg.Spawn.PLANET, material if material.shader != null else null)
	PlanetMaterials.set_sun_direction(_sun.direction)
	_camera = Camera3D.new()
	_camera.name = "PreviewCamera"
	_camera.fov = Cfg.Render.FOV
	_camera.near = Cfg.Render.NEAR
	_camera.far = Cfg.Render.FAR
	add_child(_camera)
	_camera.make_current()
	var viewer: VoxelViewer = VoxelViewer.new()
	viewer.view_distance = Cfg.Lod.VIEW_DISTANCE
	_camera.add_child(viewer)
	DebugHook.register_command("preview_view", _preview_view)
	DebugHook.register_command("preview_ready", _preview_ready)
	_preview_view(Cfg.Spawn.ALTITUDE, Cfg.Spawn.LAT_DEG, Cfg.Spawn.LON_DEG, 0.0)


## Place la caméra à altitude m au-dessus de max(relief, 0), regard vers le nord local, incliné de pitch_deg.
func _preview_view(altitude: float, lat_deg: float, lon_deg: float, pitch_deg: float) -> void:
	var lat: float = deg_to_rad(lat_deg)
	var lon: float = deg_to_rad(lon_deg)
	var up: Vector3 = Vector3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon))
	var ground: float = maxf(ReliefRawSim.height_at(Cfg.Spawn.PLANET, up), 0.0)
	var center: Vector3 = _planet_center()
	var north: Vector3 = Vector3.UP - up * up.dot(Vector3.UP)
	if absf(up.y) > 0.99:
		north = Vector3.FORWARD
	north = north.normalized()
	var right: Vector3 = north.cross(up).normalized()
	var cam_basis: Basis = Basis(right, up, -north) * Basis(Vector3.RIGHT, deg_to_rad(pitch_deg))
	_camera.global_transform = Transform3D(cam_basis, center + up * (Cfg.Planet.RADIUS + ground + altitude))
	_stars.follow(_camera.global_position)


func _preview_ready() -> bool:
	return _planet.is_ground_meshed(_camera.global_position)


func _planet_center() -> Vector3:
	var data: Dictionary = Cfg.Planet.PLANETS[Cfg.Spawn.PLANET]
	var center: Vector3 = data["position"]
	return center
