## Compare un modèle (.glb) à des images de référence (vues de face, de côté, de dessus…) et mesure ces références.
## Usage : godot --path <projet vide> --script comparer.gd -- --out=<dossier> --refs=<vue>=<image>[,<vue>=<image>…]
##         [--glb=<modèle.glb>] [--longueur=<m>]
## Vues : face, arriere, cote_droit, cote_gauche, dessus, dessous (repère Godot : Y en haut, avant en −Z).
## Pour chaque vue : silhouette de la référence (fond estimé sur les bords, rempli depuis les bords), rendu orthographique
## du modèle et de sa silhouette, alignement (échelle uniforme sur la plus grande dimension, centres des boîtes, essai en
## miroir), recouvrement IoU, écarts de profil chiffrés en mètres, planche référence | modèle | superposition.
## Sans --glb : seulement les mesures des références (profils en mètres pour une longueur donnée).
## Sortie : <out>/comparaison.png, <out>/<vue>_masque.png et une ligne « RESULTAT {json} » sur la sortie standard.
extends SceneTree

const WORK: int = 400          # côté de travail des silhouettes (pixels)
const STATIONS: int = 16       # nombre de tranches des profils
const PANEL: int = 300         # hauteur d'une vignette de la planche

var _glb: String = ""
var _out: String = ""
var _longueur: float = 0.0
var _refs: Array[Array] = []   # [vue, chemin]
var _largeur: float = 0.0      # envergure mesurée de dessus (m), pour l'échelle des vues de face
var _pending: Array[Array] = []  # vues de face en attente de cette envergure
var _crops: Array[Array] = []    # [vue, image d'origine, masque, rw, rh, cadre] pour la planche de projection
const ATLAS_W: int = 1024        # largeur d'une vue dans la planche de projection
const COLONNES: int = 128        # colonnes de la silhouette de référence données pour caler la projection
var _colonnes: Dictionary = {}   # vue → [haut0, bas0, haut1, bas1…] (fractions du cadre, −1 : colonne vide)


func _initialize() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--glb="):
			_glb = arg.substr(6)
		elif arg.begins_with("--out="):
			_out = arg.substr(6)
		elif arg.begins_with("--longueur="):
			_longueur = arg.substr(11).to_float()
		elif arg.begins_with("--refs="):
			for pair: String in arg.substr(7).split(",", false):
				var kv: PackedStringArray = pair.split("=", false, 1)
				if kv.size() == 2:
					_refs.append([kv[0], kv[1]])
	if _out.is_empty() or _refs.is_empty():
		printerr("COMPARER usage : -- --out=<dossier> --refs=<vue>=<image>[,…] [--glb=<modèle>] [--longueur=<m>]")
		quit(2)
		return
	DirAccess.make_dir_recursive_absolute(_out)
	_run.call_deferred()


func _run() -> void:
	var model: Node3D = null
	var vp: SubViewport = null
	var cam: Camera3D = null
	var env: Environment = null
	var box: AABB = AABB()
	if not _glb.is_empty():
		var doc: GLTFDocument = GLTFDocument.new()
		var state: GLTFState = GLTFState.new()
		var err: Error = doc.append_from_file(_glb, state)
		if err != OK:
			printerr("COMPARER glb illisible : %s (%s)" % [_glb, error_string(err)])
			quit(1)
			return
		model = doc.generate_scene(state) as Node3D
		vp = SubViewport.new()
		vp.size = Vector2i(WORK, WORK)
		vp.msaa_3d = Viewport.MSAA_4X
		vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		vp.own_world_3d = true
		root.add_child(vp)
		var we: WorldEnvironment = WorldEnvironment.new()
		env = Environment.new()
		env.background_mode = Environment.BG_COLOR
		env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		env.ambient_light_color = Color(0.55, 0.55, 0.58)
		env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
		we.environment = env
		vp.add_child(we)
		var sun: DirectionalLight3D = DirectionalLight3D.new()
		sun.light_energy = 1.3
		sun.rotation_degrees = Vector3(-55.0, 30.0, 0.0)
		vp.add_child(sun)
		vp.add_child(model)
		cam = Camera3D.new()
		cam.projection = Camera3D.PROJECTION_ORTHOGONAL
		vp.add_child(cam)
		box = _bounds(model)

	var results: Array = []
	var rows: Array[Image] = []
	for pair: Array in _refs:
		var vue: String = pair[0]
		var ref_img: Image = Image.load_from_file(pair[1])
		if ref_img == null or ref_img.is_empty():
			results.append({"vue": vue, "erreur": "image illisible : %s" % pair[1]})
			continue
		ref_img.convert(Image.FORMAT_RGB8)
		var rw: int = WORK
		var rh: int = maxi(1, roundi(float(WORK) * ref_img.get_height() / ref_img.get_width()))
		if ref_img.get_height() > ref_img.get_width():
			rh = WORK
			rw = maxi(1, roundi(float(WORK) * ref_img.get_width() / ref_img.get_height()))
		var small: Image = ref_img.duplicate() as Image
		small.resize(rw, rh, Image.INTERPOLATE_BILINEAR)
		var ref_mask: PackedByteArray = _segment(small)
		var rb: Rect2i = _mask_bounds(ref_mask, rw, rh)
		_save_mask(ref_mask, rw, rh, _out.path_join("%s_masque.png" % vue))
		var res: Dictionary = {"vue": vue, "reference_px": [rb.size.x, rb.size.y]}
		var axes: Array = _view_axes(vue)
		# Mesures de la référence seule, en mètres : la longueur réelle donne l'échelle des vues où elle se voit
		# (côté : horizontale, dessus/dessous : verticale) ; les vues de face prennent la largeur mesurée de dessus.
		if _longueur > 0.0 and rb.size.x > 0:
			var mpp_ref: float = 0.0
			if axes[4] == "h":
				mpp_ref = _longueur / float(rb.size.x)
			elif axes[4] == "v":
				mpp_ref = _longueur / float(rb.size.y)
				_largeur = rb.size.x * mpp_ref
			if mpp_ref > 0.0:
				res["mesures"] = _measure(ref_mask, rw, rb, mpp_ref, axes)
			else:
				_pending.append([res, ref_mask, rw, rb, axes])
		if model != null:
			var dir: Vector3 = axes[0]
			var up: Vector3 = axes[1]
			var right: Vector3 = (-dir).cross(up).normalized()
			# Taille orthographique : la boîte englobante projetée, avec une marge.
			var ext: float = 0.0
			for corner: int in 8:
				var p: Vector3 = box.get_endpoint(corner) - box.get_center()
				ext = maxf(ext, maxf(absf(p.dot(right)), absf(p.dot(up))))
			cam.size = ext * 2.2
			var dist: float = box.size.length() * 2.0 + 1.0
			cam.near = 0.01
			cam.far = dist * 2.0
			cam.look_at_from_position(box.get_center() + dir * dist, box.get_center(), up)
			env.background_color = Color(0.09, 0.075, 0.08)
			_override(model, null)
			var color: Image = await _grab(vp)
			env.background_color = Color.BLACK
			var white: StandardMaterial3D = StandardMaterial3D.new()
			white.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
			white.albedo_color = Color.WHITE
			_override(model, white)
			var mimg: Image = await _grab(vp)
			_override(model, null)
			var mmask: PackedByteArray = PackedByteArray()
			mmask.resize(WORK * WORK)
			for y: int in WORK:
				for x: int in WORK:
					mmask[y * WORK + x] = 1 if mimg.get_pixel(x, y).r > 0.5 else 0
			var mb: Rect2i = _mask_bounds(mmask, WORK, WORK)
			if mb.size.x == 0 or rb.size.x == 0:
				res["erreur"] = "silhouette vide (modèle ou référence)"
				results.append(res)
				continue
			# Pixel du modèle → mètres (caméra orthographique).
			var m_per_px: float = cam.size / float(WORK)
			# Centre du modèle à l'écran, en coordonnées du monde, le long des deux axes de l'image.
			var mcen: Vector2 = Vector2(mb.position) + Vector2(mb.size) * 0.5
			var world_c: Vector3 = box.get_center() + right * ((mcen.x - WORK * 0.5) * m_per_px) + up * ((WORK * 0.5 - mcen.y) * m_per_px)
			var cmp: Dictionary = _compare(ref_mask, rw, rh, rb, mmask, mb, m_per_px, axes, world_c, right, up)
			res.merge(cmp)
			res["modele_m"] = [snappedf(mb.size.x * m_per_px, 0.01), snappedf(mb.size.y * m_per_px, 0.01)]
			rows.append(_panel(small, rb, color, mb, cmp, ref_mask, rw, rh, mmask, vue))
		elif rb.size.x > 0:
			rows.append(_panel_ref(small, rb, ref_mask, rw, rh))
			_crops.append([vue, ref_img, ref_mask, rw, rh, rb, small])
		results.append(res)
	for p: Array in _pending:
		var prb: Rect2i = p[3]
		if _largeur > 0.0:
			(p[0] as Dictionary)["mesures"] = _measure(p[1], p[2], prb, _largeur / float(prb.size.x), p[4])
		else:
			(p[0] as Dictionary)["mesures_note"] = "échelle inconnue : ajoute une vue de dessus pour mesurer cette vue en mètres"
	if not rows.is_empty():
		var w: int = 0
		var hsum: int = 0
		for r: Image in rows:
			w = maxi(w, r.get_width())
			hsum += r.get_height()
		var sheet: Image = Image.create(w, hsum, false, Image.FORMAT_RGB8)
		sheet.fill(Color(0.09, 0.075, 0.08))
		var yy: int = 0
		for r: Image in rows:
			sheet.blit_rect(r, Rect2i(Vector2i.ZERO, r.get_size()), Vector2i(0, yy))
			yy += r.get_height()
		sheet.save_png(_out.path_join("comparaison.png"))
	var out: Dictionary = {"vues": results}
	if not _crops.is_empty():
		out["projection"] = _projection_atlas()
		out["colonnes"] = _colonnes
	print("RESULTAT " + JSON.stringify(out))
	quit(0)


## Direction de la caméra (depuis le centre) et vecteur haut de l'image, pour chaque vue.
func _view_axes(vue: String) -> Array:
	match vue:
		"face":
			return [Vector3(0, 0, -1), Vector3.UP, "x", "y", ""]
		"arriere":
			return [Vector3(0, 0, 1), Vector3.UP, "x", "y", ""]
		"cote_droit":
			return [Vector3(1, 0, 0), Vector3.UP, "z", "y", "h"]
		"cote_gauche", "cote":
			return [Vector3(-1, 0, 0), Vector3.UP, "z", "y", "h"]
		"dessous":
			return [Vector3(0, -1, 0), Vector3(0, 0, -1), "x", "z", "v"]
		_:
			return [Vector3(0, 1, 0), Vector3(0, 0, -1), "x", "z", "v"]


func _grab(vp: SubViewport) -> Image:
	for _f: int in 3:
		await RenderingServer.frame_post_draw
	var img: Image = vp.get_texture().get_image()
	img.convert(Image.FORMAT_RGB8)
	return img


func _override(n: Node, mat: Material) -> void:
	for c: Node in n.find_children("*", "GeometryInstance3D", true, false):
		(c as GeometryInstance3D).material_override = mat


func _bounds(model: Node) -> AABB:
	var out: AABB = AABB()
	var first: bool = true
	for n: Node in model.find_children("*", "MeshInstance3D", true, false):
		var mi: MeshInstance3D = n as MeshInstance3D
		var b: AABB = mi.global_transform * mi.get_aabb()
		out = b if first else out.merge(b)
		first = false
	return out


## Détourage d'une vue de référence sur fond uni ou texturé (béton, studio) : le fond est la couleur du bord de
## l'image ; il est rempli depuis les bords, arrêté par les pixels de couleur différente ET par les contours nets
## (les panneaux clairs proches du fond restent dans l'objet s'ils sont cernés d'un trait).
func _segment(img: Image) -> PackedByteArray:
	var w: int = img.get_width()
	var h: int = img.get_height()
	# Image lissée (boîte 3 × 3) : le grain du fond ne compte plus.
	var col: PackedColorArray = PackedColorArray()
	col.resize(w * h)
	for y: int in h:
		for x: int in w:
			var acc: Color = Color(0, 0, 0, 0)
			var n: int = 0
			for dy: int in range(-1, 2):
				for dx: int in range(-1, 2):
					var xx: int = x + dx
					var yy: int = y + dy
					if xx >= 0 and yy >= 0 and xx < w and yy < h:
						acc += img.get_pixel(xx, yy)
						n += 1
			col[y * w + x] = acc / float(n)
	var lum: PackedFloat32Array = PackedFloat32Array()
	lum.resize(w * h)
	for i: int in w * h:
		lum[i] = col[i].get_luminance()
	# Gradient (Sobel) de la luminance lissée.
	var grad: PackedFloat32Array = PackedFloat32Array()
	grad.resize(w * h)
	for y: int in range(1, h - 1):
		for x: int in range(1, w - 1):
			var i: int = y * w + x
			var gx: float = (lum[i - w + 1] + 2.0 * lum[i + 1] + lum[i + w + 1]) - (lum[i - w - 1] + 2.0 * lum[i - 1] + lum[i + w - 1])
			var gy: float = (lum[i + w - 1] + 2.0 * lum[i + w] + lum[i + w + 1]) - (lum[i - w - 1] + 2.0 * lum[i - w] + lum[i - w + 1])
			grad[i] = sqrt(gx * gx + gy * gy)
	var band: int = maxi(3, w / 50)
	var mean: Color = Color(0, 0, 0, 0)
	var count: int = 0
	for y: int in h:
		for x: int in w:
			if x < band or y < band or x >= w - band or y >= h - band:
				mean += col[y * w + x]
				count += 1
	mean = mean / float(count)
	var dists: Array[float] = []
	var grads: Array[float] = []
	for y: int in h:
		for x: int in w:
			if (x < band or y < band or x >= w - band or y >= h - band) and x > 0 and y > 0 and x < w - 1 and y < h - 1:
				dists.append(_cdist(col[y * w + x], mean))
				grads.append(grad[y * w + x])
	dists.sort()
	grads.sort()
	var thr: float = dists[int(dists.size() * 0.98)] * 1.15 + 0.025
	var gthr: float = maxf(grads[int(grads.size() * 0.99)] * 1.6, 0.12)
	# Barrière : ce qui n'est pas du fond (couleur ou contour), épaissie d'un pixel pour boucher les fentes.
	var wall: PackedByteArray = PackedByteArray()
	wall.resize(w * h)
	for i: int in w * h:
		var c: Color = col[i]
		# Ombre portée au sol : plus sombre que le fond mais de même teinte (peu saturée), sans contour net.
		var shadow: bool = c.v < mean.v and c.v > mean.v * 0.35 and c.s < 0.16 and absf(c.s - mean.s) < 0.1 and grad[i] < gthr
		wall[i] = 0 if (_cdist(c, mean) < thr and grad[i] < gthr) or shadow else 1
	wall = _dilate(wall, w, h)
	var bg: PackedByteArray = PackedByteArray()
	bg.resize(w * h)
	var stack: PackedInt32Array = PackedInt32Array()
	for x: int in w:
		stack.append(x)
		stack.append((h - 1) * w + x)
	for y: int in h:
		stack.append(y * w)
		stack.append(y * w + w - 1)
	while not stack.is_empty():
		var i: int = stack[stack.size() - 1]
		stack.resize(stack.size() - 1)
		if bg[i] == 1 or wall[i] == 1:
			continue
		bg[i] = 1
		var x: int = i % w
		var y: int = i / w
		if x > 0:
			stack.append(i - 1)
		if x < w - 1:
			stack.append(i + 1)
		if y > 0:
			stack.append(i - w)
		if y < h - 1:
			stack.append(i + w)
	var obj: PackedByteArray = PackedByteArray()
	obj.resize(w * h)
	for i: int in w * h:
		obj[i] = 1 - bg[i]
	# Rend le pixel de la barrière, puis enlève les poussières.
	obj = _erode(obj, w, h)
	obj = _dilate(_erode(obj, w, h), w, h)
	return _keep_big(obj, w, h)


func _cdist(a: Color, b: Color) -> float:
	return Vector3(a.r - b.r, a.g - b.g, a.b - b.b).length()


func _erode(m: PackedByteArray, w: int, h: int) -> PackedByteArray:
	var o: PackedByteArray = m.duplicate()
	for y: int in range(1, h - 1):
		for x: int in range(1, w - 1):
			var i: int = y * w + x
			if m[i] == 1 and (m[i - 1] == 0 or m[i + 1] == 0 or m[i - w] == 0 or m[i + w] == 0):
				o[i] = 0
	return o


func _dilate(m: PackedByteArray, w: int, h: int) -> PackedByteArray:
	var o: PackedByteArray = m.duplicate()
	for y: int in range(1, h - 1):
		for x: int in range(1, w - 1):
			var i: int = y * w + x
			if m[i] == 0 and (m[i - 1] == 1 or m[i + 1] == 1 or m[i - w] == 1 or m[i + w] == 1):
				o[i] = 1
	return o


## Garde les composantes d'au moins 1 % de la plus grande (antennes fines comprises si elles touchent).
func _keep_big(m: PackedByteArray, w: int, h: int) -> PackedByteArray:
	var label: PackedInt32Array = PackedInt32Array()
	label.resize(w * h)
	label.fill(-1)
	var sizes: Array[int] = []
	for start: int in w * h:
		if m[start] == 0 or label[start] >= 0:
			continue
		var id: int = sizes.size()
		var count: int = 0
		var stack: PackedInt32Array = PackedInt32Array([start])
		label[start] = id
		while not stack.is_empty():
			var i: int = stack[stack.size() - 1]
			stack.resize(stack.size() - 1)
			count += 1
			var x: int = i % w
			var y: int = i / w
			for n: int in [i - 1 if x > 0 else -1, i + 1 if x < w - 1 else -1, i - w if y > 0 else -1, i + w if y < h - 1 else -1]:
				if n >= 0 and m[n] == 1 and label[n] < 0:
					label[n] = id
					stack.append(n)
		sizes.append(count)
	var big: int = 0
	for s: int in sizes:
		big = maxi(big, s)
	var o: PackedByteArray = PackedByteArray()
	o.resize(w * h)
	for i: int in w * h:
		o[i] = 1 if label[i] >= 0 and sizes[label[i]] * 100 >= big else 0
	return o


func _mask_bounds(m: PackedByteArray, w: int, h: int) -> Rect2i:
	var x0: int = w
	var y0: int = h
	var x1: int = -1
	var y1: int = -1
	for y: int in h:
		for x: int in w:
			if m[y * w + x] == 1:
				x0 = mini(x0, x)
				x1 = maxi(x1, x)
				y0 = mini(y0, y)
				y1 = maxi(y1, y)
	if x1 < 0:
		return Rect2i()
	return Rect2i(x0, y0, x1 - x0 + 1, y1 - y0 + 1)


func _save_mask(m: PackedByteArray, w: int, h: int, path: String) -> void:
	var img: Image = Image.create(w, h, false, Image.FORMAT_L8)
	for y: int in h:
		for x: int in w:
			img.set_pixel(x, y, Color.WHITE if m[y * w + x] == 1 else Color.BLACK)
	img.save_png(path)


## Mesures de la référence en mètres : boîte, et profil (étendue perpendiculaire) en tranches le long des deux axes.
func _measure(m: PackedByteArray, w: int, rb: Rect2i, mpp: float, axes: Array) -> Dictionary:
	var cols: Array = []
	var rows: Array = []
	for k: int in STATIONS:
		var x: int = rb.position.x + int((k + 0.5) * rb.size.x / float(STATIONS))
		var ext: Vector2i = _col_extent(m, w, x, rb)
		cols.append([snappedf((x - rb.get_center().x) * mpp, 0.01), snappedf((rb.get_center().y - ext.x) * mpp, 0.01), snappedf((rb.get_center().y - ext.y) * mpp, 0.01)] if ext.y >= ext.x else [snappedf((x - rb.get_center().x) * mpp, 0.01), null, null])
		var y: int = rb.position.y + int((k + 0.5) * rb.size.y / float(STATIONS))
		var ey: Vector2i = _row_extent(m, w, y, rb)
		rows.append([snappedf((rb.get_center().y - y) * mpp, 0.01), snappedf((ey.x - rb.get_center().x) * mpp, 0.01), snappedf((ey.y - rb.get_center().x) * mpp, 0.01)] if ey.y >= ey.x else [snappedf((rb.get_center().y - y) * mpp, 0.01), null, null])
	return {
		"taille_m": [snappedf(rb.size.x * mpp, 0.01), snappedf(rb.size.y * mpp, 0.01)],
		"axes_image": [axes[2], axes[3]],
		"note": "colonnes : [position le long de l'axe horizontal, haut, bas] ; rangées : [position le long de l'axe vertical, gauche, droite] ; mètres depuis le centre de la silhouette",
		"colonnes": cols,
		"rangees": rows,
		"plan_sculta": _plan_sculta(axes),
		"contours_sculta": _contours(m, w, rb, mpp, axes),
	}


## Plan des contours en coordonnées sculta (Z en haut, avant en +Y) : côté (y, z), dessus/dessous (x, y), face (x, z).
func _plan_sculta(axes: Array) -> String:
	var d: Vector3 = axes[0]
	if absf(d.x) > 0.5:
		return "yz"
	if absf(d.y) > 0.5:
		return "xy"
	return "xz"


## Contours de la silhouette (marching squares + simplification), en mètres, dans le plan sculta de la vue, centrés sur
## la boîte de la silhouette. Les petites taches (< 2 % de la plus grande) sont ignorées.
func _contours(m: PackedByteArray, w: int, rb: Rect2i, mpp: float, axes: Array) -> Array:
	var h: int = m.size() / w
	var bm: BitMap = BitMap.new()
	bm.create(Vector2i(w, h))
	for y: int in range(rb.position.y, rb.end.y):
		for x: int in range(rb.position.x, rb.end.x):
			if m[y * w + x] == 1:
				bm.set_bit(x, y, true)
	var polys: Array[PackedVector2Array] = bm.opaque_to_polygons(Rect2i(0, 0, w, h), 3.0)
	var dir: Vector3 = axes[0]
	var up: Vector3 = axes[1]
	var right: Vector3 = (-dir).cross(up).normalized()
	var plan: String = _plan_sculta(axes)
	var c: Vector2 = Vector2(rb.position) + Vector2(rb.size) * 0.5
	var biggest: float = 0.0
	for poly: PackedVector2Array in polys:
		biggest = maxf(biggest, absf(_area(poly)))
	var out: Array = []
	for poly: PackedVector2Array in polys:
		if absf(_area(poly)) < 0.02 * biggest:
			continue
		var pts: Array = []
		for p: Vector2 in poly:
			var g: Vector3 = right * ((p.x - c.x) * mpp) + up * ((c.y - p.y) * mpp)
			var sc: Vector3 = Vector3(g.x, -g.z, g.y)  # Godot (x, y, z) → sculta (x, -z, y)
			var a: float = sc.y if plan == "yz" else sc.x
			var b: float = sc.y if plan == "xy" else sc.z
			pts.append([snappedf(a, 0.01), snappedf(b, 0.01)])
		out.append(pts)
	return out


func _area(poly: PackedVector2Array) -> float:
	var s: float = 0.0
	for i: int in poly.size():
		var a: Vector2 = poly[i]
		var b: Vector2 = poly[(i + 1) % poly.size()]
		s += a.x * b.y - b.x * a.y
	return s * 0.5


func _col_extent(m: PackedByteArray, w: int, x: int, rb: Rect2i) -> Vector2i:
	var a: int = -1
	var b: int = -2
	for y: int in range(rb.position.y, rb.end.y):
		if m[y * w + x] == 1:
			if a < 0:
				a = y
			b = y
	return Vector2i(a, b)


func _row_extent(m: PackedByteArray, w: int, y: int, rb: Rect2i) -> Vector2i:
	var a: int = -1
	var b: int = -2
	for x: int in range(rb.position.x, rb.end.x):
		if m[y * w + x] == 1:
			if a < 0:
				a = x
			b = x
	return Vector2i(a, b)


## Alignement : le modèle est mis à l'échelle de la référence (plus grande dimension de la référence), centres des
## boîtes confondus ; essai en miroir horizontal. Renvoie IoU, miroir, rapports d'aspect et écarts de profil (m).
func _compare(rm: PackedByteArray, rw: int, rh: int, rb: Rect2i, mm: PackedByteArray, mb: Rect2i, mpp: float, axes: Array, wc: Vector3, right: Vector3, up: Vector3) -> Dictionary:
	var s: float = float(rb.size.x) / mb.size.x if rb.size.x >= rb.size.y else float(rb.size.y) / mb.size.y
	var best: Dictionary = {}
	for flip: bool in [false, true]:
		var warped: PackedByteArray = _warp(mm, mb, rw, rh, rb, s, flip)
		var inter: int = 0
		var uni: int = 0
		for i: int in rw * rh:
			var a: int = rm[i]
			var b: int = warped[i]
			if a == 1 and b == 1:
				inter += 1
			if a == 1 or b == 1:
				uni += 1
		var iou: float = float(inter) / maxf(1.0, float(uni))
		if best.is_empty() or iou > best["iou"]:
			best = {"iou": iou, "miroir": flip, "masque": warped}
	var warped_best: PackedByteArray = best["masque"]
	var wb: Rect2i = _mask_bounds(warped_best, rw, rh)
	# Mètres par pixel de la référence : ceux du modèle divisés par l'échelle appliquée.
	var rmpp: float = mpp / s
	var ecarts: Array = []
	for k: int in STATIONS:
		var x: int = rb.position.x + int((k + 0.5) * rb.size.x / float(STATIONS))
		var er: Vector2i = _col_extent(rm, rw, x, Rect2i(0, 0, rw, rh))
		var em: Vector2i = _col_extent(warped_best, rw, x, Rect2i(0, 0, rw, rh))
		var hr: float = maxf(0.0, er.y - er.x + 1) * rmpp
		var hm: float = maxf(0.0, em.y - em.x + 1) * rmpp
		var off: float = (x + 0.5 - (rb.position.x + rb.size.x * 0.5)) * rmpp * (-1.0 if best["miroir"] else 1.0)
		var pos: float = _coord(wc + right * off, axes[2])
		if absf(hr - hm) > 0.06 * rb.size.y * rmpp:
			ecarts.append({"le_long_de": axes[2], "a": snappedf(pos, 0.01), "mesure": axes[3], "reference": snappedf(hr, 0.01), "modele": snappedf(hm, 0.01)})
		var y: int = rb.position.y + int((k + 0.5) * rb.size.y / float(STATIONS))
		var fr: Vector2i = _row_extent(rm, rw, y, Rect2i(0, 0, rw, rh))
		var fm: Vector2i = _row_extent(warped_best, rw, y, Rect2i(0, 0, rw, rh))
		var lr: float = maxf(0.0, fr.y - fr.x + 1) * rmpp
		var lm: float = maxf(0.0, fm.y - fm.x + 1) * rmpp
		var offy: float = ((rb.position.y + rb.size.y * 0.5) - (y + 0.5)) * rmpp
		var posy: float = _coord(wc + up * offy, axes[3])
		if absf(lr - lm) > 0.06 * rb.size.x * rmpp:
			ecarts.append({"le_long_de": axes[3], "a": snappedf(posy, 0.01), "mesure": axes[2], "reference": snappedf(lr, 0.01), "modele": snappedf(lm, 0.01)})
	return {
		"iou": snappedf(best["iou"], 0.001),
		"miroir": best["miroir"],
		"aspect_reference": snappedf(float(rb.size.y) / rb.size.x, 0.01),
		"aspect_modele": snappedf(float(mb.size.y) / mb.size.x, 0.01),
		"reference_m": [snappedf(rb.size.x * rmpp, 0.01), snappedf(rb.size.y * rmpp, 0.01)],
		"modele_aligne_px": [wb.size.x, wb.size.y],
		"ecarts": ecarts,
		"_s": s,
	}


func _coord(p: Vector3, axe: String) -> float:
	return p.x if axe == "x" else (p.y if axe == "y" else p.z)


## Silhouette du modèle ramenée dans le cadre de la référence (échelle s, centres confondus, miroir éventuel).
func _warp(mm: PackedByteArray, mb: Rect2i, rw: int, rh: int, rb: Rect2i, s: float, flip: bool) -> PackedByteArray:
	var o: PackedByteArray = PackedByteArray()
	o.resize(rw * rh)
	var rc: Vector2 = Vector2(rb.position) + Vector2(rb.size) * 0.5
	var mc: Vector2 = Vector2(mb.position) + Vector2(mb.size) * 0.5
	for y: int in rh:
		for x: int in rw:
			var dx: float = (x + 0.5 - rc.x) / s
			if flip:
				dx = -dx
			var sx: int = int(floor(mc.x + dx))
			var sy: int = int(floor(mc.y + (y + 0.5 - rc.y) / s))
			if sx >= 0 and sy >= 0 and sx < WORK and sy < WORK:
				o[y * rw + x] = mm[sy * WORK + sx]
	return o


## Une rangée de la planche : référence | modèle (même cadrage) | superposition (rouge : manque, cyan : en trop).
func _panel(ref: Image, rb: Rect2i, color: Image, mb: Rect2i, cmp: Dictionary, rm: PackedByteArray, rw: int, rh: int, mm: PackedByteArray, vue: String) -> Image:
	var pad: int = 8
	var crop: Rect2i = rb.grow(pad).intersection(Rect2i(0, 0, rw, rh))
	var refc: Image = ref.get_region(crop)
	# Rendu couleur du modèle dans le cadre de la référence.
	var s: float = cmp["_s"]
	var flip: bool = cmp["miroir"]
	var modc: Image = Image.create(crop.size.x, crop.size.y, false, Image.FORMAT_RGB8)
	var over: Image = Image.create(crop.size.x, crop.size.y, false, Image.FORMAT_RGB8)
	var warped: PackedByteArray = _warp(mm, mb, rw, rh, rb, s, flip)
	var rc: Vector2 = Vector2(rb.position) + Vector2(rb.size) * 0.5
	var mc: Vector2 = Vector2(mb.position) + Vector2(mb.size) * 0.5
	for y: int in crop.size.y:
		for x: int in crop.size.x:
			var gx: int = x + crop.position.x
			var gy: int = y + crop.position.y
			var dx: float = (gx + 0.5 - rc.x) / s
			if flip:
				dx = -dx
			var sx: int = clampi(int(floor(mc.x + dx)), 0, WORK - 1)
			var sy: int = clampi(int(floor(mc.y + (gy + 0.5 - rc.y) / s)), 0, WORK - 1)
			modc.set_pixel(x, y, color.get_pixel(sx, sy))
			var a: int = rm[gy * rw + gx]
			var b: int = warped[gy * rw + gx]
			var c: Color = Color(0.09, 0.075, 0.08)
			if a == 1 and b == 1:
				c = Color(0.78, 0.78, 0.78)
			elif a == 1:
				c = Color(0.95, 0.2, 0.25)
			elif b == 1:
				c = Color(0.2, 0.85, 0.95)
			over.set_pixel(x, y, c)
	var k: float = float(PANEL) / crop.size.y
	var pw: int = maxi(1, roundi(crop.size.x * k))
	for img: Image in [refc, modc, over]:
		img.resize(pw, PANEL, Image.INTERPOLATE_BILINEAR)
	var row: Image = Image.create(pw * 3 + 16, PANEL + 26, false, Image.FORMAT_RGB8)
	row.fill(Color(0.09, 0.075, 0.08))
	row.blit_rect(refc, Rect2i(0, 0, pw, PANEL), Vector2i(0, 26))
	row.blit_rect(modc, Rect2i(0, 0, pw, PANEL), Vector2i(pw + 8, 26))
	row.blit_rect(over, Rect2i(0, 0, pw, PANEL), Vector2i(pw * 2 + 16, 26))
	_bar(row, cmp["iou"], vue)
	return row


## Planche de projection : chaque vue recadrée sur sa silhouette (pleine résolution), empilées ; hors silhouette, la
## couleur de l'objet est étalée (pas de fond gris qui baverait sur les arêtes). Renvoie {vue: [u0, v0, w, h]} (0..1).
func _projection_atlas() -> Dictionary:
	var tiles: Array[Image] = []
	for c: Array in _crops:
		var img: Image = c[1]
		var m: PackedByteArray = c[2]
		var rw: int = c[3]
		var rh: int = c[4]
		var rb: Rect2i = c[5]
		var small: Image = c[6]
		var bleed: Image = _bleed(small, m, rw, rh)
		# Étendue verticale de la silhouette, colonne par colonne (repère de l'image recadrée, v vers le bas).
		var cols: Array[float] = []
		for ci: int in COLONNES:
			var mx0: int = clampi(rb.position.x + int((ci + 0.5) / COLONNES * rb.size.x), 0, rw - 1)
			var first: int = -1
			var last: int = -1
			for my0: int in range(rb.position.y, rb.position.y + rb.size.y):
				if m[my0 * rw + mx0] != 0:
					if first < 0:
						first = my0
					last = my0
			if first < 0:
				cols.append_array([-1.0, -1.0])
			else:
				cols.append_array([float(first - rb.position.y) / rb.size.y, float(last + 1 - rb.position.y) / rb.size.y])
		_colonnes[c[0]] = cols
		var k: float = float(img.get_width()) / rw
		var src: Rect2i = Rect2i(Vector2i(roundi(rb.position.x * k), roundi(rb.position.y * k)), Vector2i(maxi(1, roundi(rb.size.x * k)), maxi(1, roundi(rb.size.y * k)))).intersection(Rect2i(Vector2i.ZERO, img.get_size()))
		var tile: Image = img.get_region(src)
		var th: int = maxi(1, roundi(float(ATLAS_W) * src.size.y / src.size.x))
		tile.resize(ATLAS_W, th, Image.INTERPOLATE_CUBIC)
		for y: int in th:
			for x: int in ATLAS_W:
				var mx: int = clampi(rb.position.x + int(float(x) / ATLAS_W * rb.size.x), 0, rw - 1)
				var my: int = clampi(rb.position.y + int(float(y) / th * rb.size.y), 0, rh - 1)
				if m[my * rw + mx] == 0:
					tile.set_pixel(x, y, bleed.get_pixel(mx, my))
		tiles.append(tile)
	var total: int = 0
	for t: Image in tiles:
		total += t.get_height() + 4
	var atlas: Image = Image.create(ATLAS_W, total, false, Image.FORMAT_RGB8)
	var rects: Dictionary = {}
	var y0: int = 0
	for i: int in tiles.size():
		var t: Image = tiles[i]
		atlas.blit_rect(t, Rect2i(Vector2i.ZERO, t.get_size()), Vector2i(0, y0))
		rects[_crops[i][0]] = [0.0, float(y0) / total, 1.0, float(t.get_height()) / total]
		y0 += t.get_height() + 4
	atlas.save_jpg(_out.path_join("projection.jpg"), 0.9)
	return rects


## Couleurs de l'objet étalées hors de sa silhouette (quelques passes de voisinage).
func _bleed(small: Image, m: PackedByteArray, w: int, h: int) -> Image:
	var img: Image = small.duplicate() as Image
	var filled: PackedByteArray = m.duplicate()
	for _pass: int in 24:
		var next: PackedByteArray = filled.duplicate()
		for y: int in h:
			for x: int in w:
				if filled[y * w + x] == 1:
					continue
				var acc: Color = Color(0, 0, 0, 0)
				var n: int = 0
				for d: Vector2i in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
					var xx: int = x + d.x
					var yy: int = y + d.y
					if xx >= 0 and yy >= 0 and xx < w and yy < h and filled[yy * w + xx] == 1:
						acc += img.get_pixel(xx, yy)
						n += 1
				if n > 0:
					img.set_pixel(x, y, acc / float(n))
					next[y * w + x] = 1
		filled = next
	return img


## Rangée de mesure seule : référence | silhouette détectée (pour vérifier le détourage).
func _panel_ref(ref: Image, rb: Rect2i, rm: PackedByteArray, rw: int, rh: int) -> Image:
	var crop: Rect2i = rb.grow(8).intersection(Rect2i(0, 0, rw, rh))
	var refc: Image = ref.get_region(crop)
	var sil: Image = Image.create(crop.size.x, crop.size.y, false, Image.FORMAT_RGB8)
	for y: int in crop.size.y:
		for x: int in crop.size.x:
			var on: bool = rm[(y + crop.position.y) * rw + x + crop.position.x] == 1
			sil.set_pixel(x, y, Color(0.78, 0.78, 0.78) if on else Color(0.09, 0.075, 0.08))
	var k: float = float(PANEL) / crop.size.y
	var pw: int = maxi(1, roundi(crop.size.x * k))
	refc.resize(pw, PANEL, Image.INTERPOLATE_BILINEAR)
	sil.resize(pw, PANEL, Image.INTERPOLATE_BILINEAR)
	var row: Image = Image.create(pw * 2 + 8, PANEL + 8, false, Image.FORMAT_RGB8)
	row.fill(Color(0.09, 0.075, 0.08))
	row.blit_rect(refc, Rect2i(0, 0, pw, PANEL), Vector2i(0, 8))
	row.blit_rect(sil, Rect2i(0, 0, pw, PANEL), Vector2i(pw + 8, 8))
	return row


## Bandeau d'en-tête : barre de recouvrement (vert si ≥ 0,85) en haut de la rangée.
func _bar(row: Image, iou: float, _vue: String) -> void:
	var w: int = row.get_width()
	var c: Color = Color(0.3, 0.85, 0.4) if iou >= 0.85 else (Color(0.95, 0.75, 0.2) if iou >= 0.7 else Color(0.95, 0.3, 0.3))
	row.fill_rect(Rect2i(0, 6, int(w * iou), 12), c)
	row.fill_rect(Rect2i(int(w * iou), 6, w - int(w * iou), 12), Color(0.2, 0.17, 0.18))
