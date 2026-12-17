## Aperçu d'un .glb rendu par Godot (chargé à l'exécution, sans import) : planche 2 × 2 (face, côté, dessus, 3/4).
## Usage : godot --path <projet vide> --script apercu.gd -- --glb=<fichier.glb> --out=<image.png> [--size=1024]
## L'avant du modèle est −Z (convention de l'usine) : « face » regarde le nez, « côté » le flanc droit (+X).
extends SceneTree

var _glb: String = ""
var _out: String = ""
var _size: int = 1024


func _initialize() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--glb="):
			_glb = arg.substr(6)
		elif arg.begins_with("--out="):
			_out = arg.substr(6)
		elif arg.begins_with("--size="):
			_size = clampi(arg.substr(7).to_int(), 256, 2048)
	if _glb.is_empty() or _out.is_empty():
		printerr("APERCU usage : -- --glb=<fichier.glb> --out=<image.png> [--size=1024]")
		quit(2)
		return
	_render.call_deferred()


func _render() -> void:
	var doc: GLTFDocument = GLTFDocument.new()
	var state: GLTFState = GLTFState.new()
	var err: Error = doc.append_from_file(_glb, state)
	if err != OK:
		printerr("APERCU glb illisible : %s (%s)" % [_glb, error_string(err)])
		quit(1)
		return
	var model: Node = doc.generate_scene(state)
	var half: int = _size / 2
	var vp: SubViewport = SubViewport.new()
	vp.size = Vector2i(half, half)
	vp.msaa_3d = Viewport.MSAA_4X
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	vp.own_world_3d = true
	root.add_child(vp)
	vp.add_child(_environment())
	var sun: DirectionalLight3D = DirectionalLight3D.new()
	sun.light_energy = 1.4
	sun.shadow_enabled = true
	sun.rotation_degrees = Vector3(-50.0, 35.0, 0.0)
	vp.add_child(sun)
	vp.add_child(model)
	var label: Label = Label.new()
	label.position = Vector2(10.0, 6.0)
	label.add_theme_color_override("font_color", Color(0.85, 0.8, 0.78))
	label.add_theme_font_size_override("font_size", maxi(14, half / 28))
	vp.add_child(label)
	var cam: Camera3D = Camera3D.new()
	cam.fov = 35.0
	vp.add_child(cam)

	var box: AABB = _bounds(model)
	var center: Vector3 = box.get_center()
	var radius: float = maxf(box.size.length() * 0.5, 0.01)
	var dist: float = radius / sin(deg_to_rad(cam.fov * 0.5)) * 0.8
	cam.near = dist / 200.0
	cam.far = dist * 20.0
	var views: Array[Array] = [
		["face", Vector3(0.0, 0.0, -1.0), Vector3.UP],
		["côté droit", Vector3(1.0, 0.0, 0.0), Vector3.UP],
		["dessus", Vector3(0.0, 1.0, 0.0), Vector3(0.0, 0.0, -1.0)],
		["3/4 avant", Vector3(1.0, 0.65, -1.15).normalized(), Vector3.UP],
	]
	var sheet: Image = Image.create(half * 2, half * 2, false, Image.FORMAT_RGBA8)
	for i: int in views.size():
		var dir: Vector3 = views[i][1]
		label.text = views[i][0]
		cam.look_at_from_position(center + dir * dist, center, views[i][2])
		for _f: int in 3:
			await RenderingServer.frame_post_draw
		var img: Image = vp.get_texture().get_image()
		img.convert(Image.FORMAT_RGBA8)
		sheet.blit_rect(img, Rect2i(0, 0, half, half), Vector2i((i % 2) * half, (i / 2) * half))
	err = sheet.save_png(_out)
	if err != OK:
		printerr("APERCU écriture impossible : %s" % _out)
		quit(1)
		return
	print("APERCU %s (%.2f × %.2f × %.2f m)" % [_out, box.size.x, box.size.y, box.size.z])
	quit(0)


func _environment() -> WorldEnvironment:
	var sky_mat: ProceduralSkyMaterial = ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.55, 0.6, 0.7)
	sky_mat.sky_horizon_color = Color(0.75, 0.72, 0.7)
	sky_mat.ground_bottom_color = Color(0.12, 0.1, 0.1)
	sky_mat.ground_horizon_color = Color(0.4, 0.37, 0.36)
	var sky: Sky = Sky.new()
	sky.sky_material = sky_mat
	var env: Environment = Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.09, 0.075, 0.08)
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	var we: WorldEnvironment = WorldEnvironment.new()
	we.environment = env
	return we


## Boîte englobante de tous les maillages, dans le repère du modèle.
func _bounds(model: Node) -> AABB:
	var out: AABB = AABB()
	var first: bool = true
	for n: Node in model.find_children("*", "MeshInstance3D", true, false):
		var mi: MeshInstance3D = n as MeshInstance3D
		var b: AABB = mi.global_transform * mi.get_aabb()
		out = b if first else out.merge(b)
		first = false
	return out
