# gdlint: disable=max-file-lines
class_name Cfg
extends RefCounted
## Source unique de vérité de toutes les constantes du jeu (traduit de src/config.ts).
## Réservé à l'architecte : les agents lisent, ne modifient jamais.
## Unités : mètres, secondes, radians (sauf mention « deg »). Couleurs RGB 0..1.
## Accès : Cfg.Ship.MAX_SPEED_SPACE, Cfg.Ship.Engines.FLAME_MAX, etc.


class Sim:
	## Pas fixe de la simulation (s).
	const DT: float = 1.0 / 60.0
	## Nombre max de pas de rattrapage par frame (évite la spirale de la mort).
	const MAX_STEPS_PER_FRAME: int = 5


class Render:
	const NEAR: float = 0.5
	const FAR: float = 60000.0
	## Champ de vision vertical (deg).
	const FOV: float = 70.0
	## Budget de draw calls.
	const MAX_DRAW_CALLS: int = 300


class Planet:
	## Rayon au niveau de la mer.
	const RADIUS: float = 1000.0
	const SEA_LEVEL: float = 1000.0
	const MIN_HEIGHT: float = -120.0
	const MAX_HEIGHT: float = 180.0
	const ATMOSPHERE_RADIUS: float = 1600.0
	## Rayon de la sphère d'influence gravitationnelle (depuis le centre).
	const SOI_RADIUS: float = 3000.0
	## Planètes du système. palette : couleurs de biomes ; rayleigh = coefficients de diffusion
	## (par mètre, échelle du jeu, par canal R, G, B) — teinte du ciel ; mie = coefficient Mie.
	const PLANETS: Array[Dictionary] = [
		{
			"id": "A",
			"name": "Terra",
			"position": Vector3(0.0, 0.0, 0.0),
			"g0": 9.0,
			"seed": 1337,
			"palette": {
				"seabed": Color(0.32, 0.3, 0.22),
				"sand": Color(0.82, 0.76, 0.55),
				"grass": Color(0.28, 0.5, 0.2),
				"rock": Color(0.42, 0.4, 0.38),
				"snow": Color(0.95, 0.96, 0.98),
				"ocean_shallow": Color(0.12, 0.55, 0.65),
				"ocean_deep": Color(0.02, 0.12, 0.3),
				"rayleigh": Vector3(0.83e-3, 1.95e-3, 3.36e-3),
				"mie": 1e-3,
			},
		},
		{
			"id": "B",
			"name": "Kharon",
			"position": Vector3(16000.0, 0.0, 0.0),
			"g0": 11.0,
			"seed": 6661,
			"palette": {
				"seabed": Color(0.12, 0.1, 0.08),
				"sand": Color(0.3, 0.22, 0.18),
				"grass": Color(0.22, 0.16, 0.13),
				"rock": Color(0.14, 0.12, 0.12),
				"snow": Color(0.55, 0.5, 0.45),
				"ocean_shallow": Color(0.45, 0.85, 0.15),
				"ocean_deep": Color(0.1, 0.3, 0.05),
				"rayleigh": Vector3(3.3e-3, 1.65e-3, 0.6e-3),
				"mie": 2e-3,
			},
		},
		{
			"id": "C",
			"name": "Mineria",
			"position": Vector3(9000.0, 0.0, 6000.0),
			"g0": 7.0,
			"seed": 4242,
			"palette": {
				"seabed": Color(0.4, 0.35, 0.3),
				"sand": Color(0.85, 0.7, 0.45),
				"grass": Color(0.72, 0.5, 0.25),
				"rock": Color(0.55, 0.38, 0.22),
				"snow": Color(0.9, 0.85, 0.8),
				"ocean_shallow": Color(0.2, 0.85, 0.8),
				"ocean_deep": Color(0.05, 0.35, 0.45),
				"rayleigh": Vector3(2.1e-3, 1.35e-3, 3e-3),
				"mie": 1e-3,
			},
		},
	]


class Terrain:
	## fBm des continents : octaves, fréquence de base (sur la sphère unité), lacunarité, persistance.
	const OCTAVES: int = 5
	const BASE_FREQUENCY: float = 0.9
	const LACUNARITY: float = 2.0
	const PERSISTENCE: float = 0.45
	## Amplitude (m) du relief continental : h = c × CONTINENT_AMPLITUDE, c ∈ [-1, 1].
	const CONTINENT_AMPLITUDE: float = 60.0
	## Décalage ajouté à c avant mise à l'échelle (> 0 : plus de terres).
	const CONTINENT_BIAS: float = 0.08
	## Montagnes : fBm « ridged », pondérée par smoothstep(0, MOUNTAIN_ONSET, c).
	const RIDGE_OCTAVES: int = 3
	const RIDGE_FREQUENCY: float = 2.0
	const MOUNTAIN_AMPLITUDE: float = 150.0
	const MOUNTAIN_ONSET: float = 0.45
	## Pas angulaire (m sur la surface) des différences finies pour la normale.
	const NORMAL_EPSILON: float = 1.0
	## Biomes : seuils en mètres par rapport au niveau de la mer.
	const SAND_MAX_HEIGHT: float = 6.0
	const SNOW_MIN_HEIGHT: float = 140.0
	## Pente (rad, angle avec la verticale) au-dessus de laquelle on affiche de la roche.
	const ROCK_SLOPE: float = deg_to_rad(40.0)
	## La neige descend vers les pôles : abaissement max (m) à latitude 90°.
	const SNOW_POLAR_DROP: float = 50.0
	## Crêtes (FastNoiseLite, fractale RIDGED) : lacunarité et gain par octave (J1-01).
	const RIDGE_LACUNARITY: float = 2.0
	const RIDGE_GAIN: float = 0.5


class Lod:
	const MAX_DEPTH: int = 6
	## Sommets par côté d'un chunk.
	const CHUNK_RESOLUTION: int = 33
	const SPLIT_FACTOR: float = 2.0
	const MERGE_FACTOR: float = 2.6
	## Profondeur des jupes, en fraction de la taille du chunk.
	const SKIRT_DEPTH_FACTOR: float = 0.05
	const STARTUP_DEPTH: int = 2
	## Chunks dont le maillage est envoyé au GPU par frame, au plus.
	const MAX_UPLOADS_PER_FRAME: int = 6
	## --- Voxel Tools (J1-01) : réglages de VoxelLodTerrain. Les clés du quadtree ci-dessus ne servent plus. ---
	## Niveaux de détail (le niveau k a des voxels de 2^k m) et distance (m) où finit le niveau 0.
	const LOD_COUNT: int = 8
	const LOD_DISTANCE: float = 128.0
	## Taille (voxels) d'un bloc de maillage : 32 garde le nombre de blocs (draw calls) bas.
	const MESH_BLOCK_SIZE: int = 32
	## Distance de vue (m) du terrain et du VoxelViewer : planète entière vue de 8 km, planètes voisines.
	const VIEW_DISTANCE: int = 20000
	## Niveaux de détail qui portent des collisions Jolt (filet de sécurité près du joueur).
	const COLLISION_LOD_COUNT: int = 1
	## Demi-côté (m) de la boîte des voxels autour du centre d'une planète (RADIUS + MAX_HEIGHT + marge).
	const VOXEL_BOUNDS_HALF: float = 1280.0
	## Commande « terrain_ready » : demi-côté (m) de la boîte testée autour du sol sous le joueur.
	const READY_EXTENT: float = 16.0


## Ciel lointain (inaccessible) : nébuleuse et trou noir supermassif peints sur un dôme qui suit la caméra.
class DeepSky:
	const RADIUS: float = 45000.0
	## Direction (à normaliser au chargement) et taille angulaire de la nébuleuse (rad).
	const NEBULA_DIR: Vector3 = Vector3(-0.55, 0.35, 0.76)
	const NEBULA_SIZE: float = 0.75
	const NEBULA_INTENSITY: float = 1.1
	## Trou noir : direction, rayon angulaire (rad) de l'ombre, du disque d'accrétion, et du vide d'étoiles autour.
	const HOLE_DIR: Vector3 = Vector3(0.62, 0.22, -0.75)
	const HOLE_SHADOW: float = 0.045
	const HOLE_DISK: float = 0.21
	const HOLE_VOID: float = 0.4
	## Inclinaison du disque d'accrétion (rad) autour de la ligne de visée.
	const HOLE_TILT: float = 0.45


## Géante gazeuse explorable (pas de sol) : gravité forte qui attire de loin, couches de nuages, pression qui
## abîme la coque progressivement avec la profondeur (jamais instantané).
class GasGiant:
	const NAME: String = "Tempestas"
	const POSITION: Vector3 = Vector3(-17000.0, 2500.0, 13000.0)
	## Sommet des nuages (m) et épaisseur de la brume au-dessus (m).
	const RADIUS: float = 4000.0
	const HAZE: float = 900.0
	## Gravité au sommet des nuages (m/s²), en g0 × (R / r)², bornée sous le sommet.
	const G0: float = 14.0
	## Portée de la gravité (m du centre) : pleine jusqu'à INFLUENCE, nulle à INFLUENCE + FADE (épargne Terra).
	const INFLUENCE: float = 12000.0
	const FADE: float = 3000.0
	## Traînée (1/s) à densité 1 : l'atmosphère freine sans plafonner la vitesse (la gravité accélère).
	const DRAG: float = 0.12
	## Profondeur (m sous le sommet des nuages) pour une densité 1.
	const DENSITY_DEPTH: float = 1500.0
	## Dégâts de pression (PV/s) = CRUSH_RATE × (profondeur / CRUSH_DEPTH)², à partir de SAFE_DEPTH.
	const SAFE_DEPTH: float = 300.0
	const CRUSH_DEPTH: float = 1000.0
	const CRUSH_RATE: float = 6.0
	## Profondeurs d'alerte (m).
	const WARN_DEPTH: float = 600.0
	const CRITICAL_DEPTH: float = 1400.0
	## Couleurs des bandes.
	const BAND_A: Color = Color(0.86, 0.66, 0.42)
	const BAND_B: Color = Color(0.62, 0.38, 0.22)
	const BAND_C: Color = Color(0.95, 0.88, 0.74)
	const STORM: Color = Color(0.78, 0.28, 0.16)


## Gravité : somme de toutes les planètes, g0 × (R / r)² ; × SPACE_MUL au-delà de l'atmosphère (fronde).
class Gravity:
	const SPACE_MUL: float = 3.0
	## Largeur (m) du raccord 1 → SPACE_MUL au-dessus de Planet.ATMOSPHERE_RADIUS.
	const BLEND: float = 400.0


## Astéroïdes : ceinture autour de Mineria + champ épars dans le système.
class Asteroids:
	const SEED: int = 9001
	## Dégâts de collision : PV de coque par m/s de vitesse d'impact (au-delà de 8 m/s).
	const COLLISION_DAMAGE: float = 0.5

	class Belt:
		const PLANET: String = "C"
		const INNER_RADIUS: float = 2100.0
		const OUTER_RADIUS: float = 2700.0
		## Épaisseur totale (m) perpendiculaire au plan de la ceinture.
		const THICKNESS: float = 140.0
		## Inclinaison du plan de la ceinture autour de l'axe X monde.
		const TILT: float = deg_to_rad(18.0)
		const COUNT: int = 320
		const MIN_SIZE: float = 4.0
		const MAX_SIZE: float = 34.0

	class Field:
		const COUNT: int = 110
		const MIN_SIZE: float = 8.0
		const MAX_SIZE: float = 60.0
		## Distance minimale au centre d'une planète (m).
		const MIN_PLANET_DISTANCE: float = 1800.0
		## Boîte de placement (monde) : coins min / max.
		const MIN: Vector3 = Vector3(-3000.0, -2500.0, -6000.0)
		const MAX: Vector3 = Vector3(19000.0, 2500.0, 10000.0)

	class Mining:
		## Distance max (m) entre le vaisseau et la SURFACE de l'astéroïde.
		const RANGE: float = 40.0
		## Durée d'un cycle d'extraction (s).
		const INTERVAL: float = 1.2
		## Chance qu'un cycle d'extraction donne 1 unité.
		const YIELD_CHANCE: float = 0.55
		## Tirage de la ressource obtenue (poids).
		const WEIGHTS: Dictionary = {"iron": 0.6, "crystal": 0.3, "plasma": 0.1}
		## Unités extractibles par astéroïde (x = min, y = max), selon sa taille.
		const UNITS: Vector2i = Vector2i(3, 12)
		const RESPAWN_TIME: float = 240.0
		## Vitesse relative max (m/s) pour miner.
		const MAX_SPEED: float = 25.0


class Sun:
	## Distance du soleil au centre du système (rendu).
	const DISTANCE: float = 50000.0
	## Durée d'un tour complet (s).
	const CYCLE_PERIOD: float = 1200.0
	## Inclinaison de l'orbite du soleil.
	const INCLINATION: float = deg_to_rad(20.0)
	const INTENSITY: float = 3.0
	const AMBIENT: float = 0.15
	## Énergie de la DirectionalLight3D de Godot (objets en StandardMaterial3D : vaisseau). Réglée à l'œil (J1-01).
	const LIGHT_ENERGY: float = 1.0


## Fond d'étoiles (S1 § 11.2) : points sur une sphère qui suit la caméra.
class StarField:
	const COUNT: int = 5000
	const SEED: int = 1
	const RADIUS: float = 40000.0
	## Taille d'un point (px).
	const POINT_SIZE: float = 1.5
	## Teintes de base tirées au hasard (blanc, bleuté, jaune) et variation aléatoire par canal (± VARIATION, borné 0..1).
	const TINTS: Array[Color] = [Color(1.0, 1.0, 1.0), Color(0.8, 0.86, 1.0), Color(1.0, 0.93, 0.78)]
	const VARIATION: float = 0.12


## Océan provisoire du J1 (sphère au niveau de la mer ; le vrai shader d'océan arrive au J3).
class Ocean:
	const RADIAL_SEGMENTS: int = 128
	const RINGS: int = 64
	const ALPHA: float = 0.85
	const ROUGHNESS: float = 0.2


class Atmosphere:
	const VIEW_SAMPLES: int = 10
	const LIGHT_SAMPLES: int = 6
	## Hauteur d'échelle Rayleigh / Mie (m).
	const RAYLEIGH_SCALE_HEIGHT: float = 160.0
	const MIE_SCALE_HEIGHT: float = 60.0
	## Multiplie les coefficients de diffusion de la palette : coque épaissie (300 → 600 m), même opacité.
	const OPTICAL_SCALE: float = 0.5
	const MIE_G: float = 0.76
	const SUN_INTENSITY: float = 13.0


## Rentrée atmosphérique : charge thermique 0..1 (1 = désintégration). Taux = GAIN × profondeur ×
## (excès / SPEED_REF)² × (SHALLOW + STEEP × sin²(pente)), pente = angle de descente sous l'horizontale.
class Reentry:
	## Vitesse sans échauffement (m/s) : au-dessous, aucune charge.
	const SAFE_SPEED: float = 260.0
	const SPEED_REF: float = 400.0
	const GAIN: float = 0.3
	## Facteur d'angle : rasant (≈ 0°) → SHALLOW ; vertical → SHALLOW + STEEP.
	const SHALLOW: float = 0.35
	const STEEP: float = 2.6
	## Profondeur (m sous le plafond de l'air) pour la pleine densité de chauffe.
	const DEPTH: float = 240.0
	## Refroidissement (1/s) quand la charge ne monte plus.
	const COOL: float = 0.15
	## Seuils d'alerte.
	const WARN: float = 0.3
	const CRITICAL: float = 0.7


class Air:
	## Densité = exp(-altitude / SCALE_HEIGHT) entre le niveau de la mer et CEILING (m).
	const SCALE_HEIGHT: float = 160.0
	const CEILING: float = 600.0


class Camera:
	## Caméra 3e personne : distance derrière et hauteur au-dessus du vaisseau (m).
	const FOLLOW_DISTANCE: float = 24.0
	const FOLLOW_HEIGHT: float = 6.0
	## Style NMS : l'orientation de la caméra rattrape celle du vaisseau avec un léger retard (1/s).
	const ROTATION_STIFFNESS: float = 7.0
	## Point visé : devant le vaisseau, un peu au-dessus (le vaisseau apparaît sous le centre de l'écran).
	const LOOK_AHEAD: float = 30.0
	const LOOK_HEIGHT: float = 2.5
	## Champ de vision (deg) : + FOV_SPEED_BONUS à la vitesse max, + FOV_BOOST_BONUS en boost, lissage (1/s).
	const FOV_SPEED_BONUS: float = 10.0
	const FOV_BOOST_BONUS: float = 16.0
	const FOV_SMOOTHING: float = 4.0
	## Tremblement en boost (m).
	const BOOST_SHAKE: float = 0.1
	## Élan de la caméra : en boost elle recule de SURGE_BACK m (le vaisseau s'éloigne), au freinage elle
	## avance de SURGE_BRAKE m vers le vaisseau (emportée par l'élan), FOV − BRAKE_FOV (deg),
	## tremblement BRAKE_SHAKE (m). Lissage SURGE_SMOOTHING (1/s).
	const SURGE_BACK: float = 5.0
	const SURGE_BRAKE: float = 9.0
	const SURGE_SMOOTHING: float = 3.0
	const BRAKE_FOV: float = 8.0
	const BRAKE_SHAKE: float = 0.12
	## Pulsations (rad/s) du tremblement : décalage (shake·sin(X·t), shake·sin(Y·t + SHAKE_PHASE_Y), 0).
	const SHAKE_FREQUENCY: Vector2 = Vector2(37.0, 53.0)
	const SHAKE_PHASE_Y: float = 1.0
	## Retour visuel du freinage (S2 § 9.2, J1-01) : S maintenu et vitesse > BRAKE_FEEDBACK_MIN_SPEED (m/s) →
	## braking = 1 avec turbo disponible, sinon BRAKE_FEEDBACK.
	const BRAKE_FEEDBACK: float = 0.6
	const BRAKE_FEEDBACK_MIN_SPEED: float = 2.0


class Ship:
	const HULL: float = 100.0
	const SHIELD: float = 0.0
	## Poussées (m/s²).
	const THRUST_MAIN: float = 60.0
	const THRUST_VERTICAL: float = 25.0
	const THRUST_LATERAL: float = 20.0
	## Boost : vitesse max et poussée avant × BOOST_MULTIPLIER (atmo 600 m/s, espace 1000 m/s).
	## Durée (s) et recharge (s).
	const BOOST_MULTIPLIER: float = 4.0
	const BOOST_DURATION: float = 5.0
	const BOOST_RECHARGE: float = 8.0
	## Limiteur de vitesse de l'assistance de vol (FA ON) : atmosphère / espace (m/s).
	## FA OFF : seulement SAFETY_MAX_SPEED.
	const MAX_SPEED_ATMO: float = 80.0
	const MAX_SPEED_SPACE: float = 350.0
	## Air : vitesse de survol MAX_SPEED_ATMO atteinte dès cette densité (≈ 220 m d'altitude).
	## Turbo coupé dans l'air.
	const ATMO_FULL_DENSITY: float = 0.25
	const SAFETY_MAX_SPEED: float = 1500.0
	## Atmosphère (FA ON ou OFF : c'est l'air), au-dessus de la vitesse max : frottement progressif (1/s),
	## × (0.35 + 0.65 × √densité) : faible en haute atmosphère, plein près du sol.
	const ATMO_BRAKE: float = 0.6
	## Vide, FA ON, poussée avant : la vitesse tourne vers le nez à ce taux (rad/s), norme conservée.
	const SPACE_STEER_RATE: float = 1.5
	## Coefficient de traînée à densité 1 (1/s).
	const DRAG_ATMO: float = 0.4
	## Vide : aucune traînée (newtonien).
	const DRAG_SPACE: float = 0.0
	## Freinage intelligent (FA ON, S) : décélération (m/s²) opposée à la vitesse, jusqu'à l'arrêt (× boost).
	const BRAKE_ACCEL: float = 90.0
	## Freinage vaisseau retourné (nez opposé à la vitesse) : le réacteur principal s'ajoute aux nacelles,
	## décélération × (1 + RETRO_BRAKE_BONUS × alignement).
	const RETRO_BRAKE_BONUS: float = 0.8
	## Poussée arrière (S) = THRUST_MAIN × REVERSE_FACTOR.
	const REVERSE_FACTOR: float = 0.9
	## Vitesses angulaires max visées par l'assistance (rad/s).
	const PITCH_RATE: float = 1.8
	const YAW_RATE: float = 1.5
	const ROLL_RATE: float = 2.6
	## Accélérations angulaires des propulseurs de manœuvre (rad/s²).
	const PITCH_ACCEL: float = 4.0
	const YAW_ACCEL: float = 3.5
	const ROLL_ACCEL: float = 6.0
	## Constante de temps (s) de l'assistance pour annuler la dérive latérale/verticale.
	const ASSIST_RESPONSE: float = 0.6
	## Sensibilité souris : radians de commande par pixel (saturé à 1).
	const MOUSE_SENSITIVITY: float = 0.004
	## Retour au centre du manche virtuel de la souris (1/s, décroissance exponentielle).
	const MOUSE_RECENTER: float = 0.8
	## Rayon de collision (m).
	const RADIUS: float = 5.0
	## Boîte de collision Jolt de la coque (m, centrée sur l'origine du vaisseau ; filet de sécurité, J1-01).
	## Hauteur 1,0 : le ventre (-0,5) reste au-dessus du sol quand le vaisseau est posé sur son train (1,75 m).
	const COLLISION_BOX: Vector3 = Vector3(12.0, 1.0, 8.4)
	## Capacité de soute (unités).
	const CARGO: int = 10

	## Tuyères (repère du vaisseau) et flammes animées des réacteurs.
	## repère source : avant +Z
	class Engines:
		const NOZZLES: Array[Dictionary] = [
			{"position": Vector3(0.48, 0.0, -4.3), "radius": 0.32},
			{"position": Vector3(-0.48, 0.0, -4.3), "radius": 0.32},
		]
		## Longueur de flamme (m) au ralenti / à pleine poussée ; × BOOST_LENGTH_MUL en boost.
		const FLAME_IDLE: float = 0.8
		const FLAME_MAX: float = 9.0
		const BOOST_LENGTH_MUL: float = 2.2
		## Réponse de la poussée affichée (1/s).
		const RESPONSE: float = 8.0
		const CORE_COLOR: Color = Color(0.75, 0.9, 1.0)
		const OUTER_COLOR: Color = Color(0.2, 0.5, 1.0)
		const LIGHT_INTENSITY: float = 6.0
		const LIGHT_RANGE: float = 25.0

	## Propulseurs sous les ailes (modèle player_wing_pod, origine = pivot), montés en MOUNTS.
	## Tuyère du pod en repère pod.
	## repère source : avant +Z
	class WingPods:
		## Mi-envergure, dans une baie découpée dans l'aile : axe de rotation = X local au centre de la nacelle.
		const MOUNTS := [
			Vector3(3.4, -0.03, -0.08),
			Vector3(-3.4, -0.03, -0.08),
		]
		## Vitesse de rotation max des nacelles (rad/s), réponse (1/s).
		const ROTATE_SPEED: float = 12.0
		const ROTATE_RESPONSE: float = 16.0
		## Angle de repos (nacelle rangée à l'horizontale, éteinte). Rotation libre sur 360° (T-192).
		const REST_ANGLE: float = deg_to_rad(0.0)
		## Roulis : demande verticale ± roll × ROLL_GAIN par nacelle (gauche +, droite −) ; une en haut, une en bas.
		const ROLL_GAIN: float = 0.8
		## Délai sans demande avant de ranger et d'éteindre les nacelles (s).
		const IDLE_DELAY: float = 0.4
		## Sous cette norme de demande, l'angle ne change pas.
		const IDLE_DEMAND: float = 0.05
		## Le boost n'allonge la flamme que si l'angle est sous cette valeur.
		const BOOST_MAX_ANGLE: float = deg_to_rad(30.0)
		const NOZZLE: Dictionary = {"position": Vector3(0.0, 0.0, -1.05), "radius": 0.22}

	## Train d'atterrissage (repère du vaisseau : +Y haut, +Z avant, −X droite). Pivots des jambes ;
	## une jambe déployée pend vers −Y ; repliée = rotation de stow_angle autour de stow_axis
	## (axe local du vaisseau ; source : "x" → Vector3(1, 0, 0), "z" → Vector3(0, 0, 1)).
	## repère source : avant +Z
	class Gear:
		## Durée de sortie / rentrée du train (s) et longueur d'une jambe (m).
		const DEPLOY_TIME: float = 1.5
		const LEG_LENGTH: float = 1.2
		const NOSE: Dictionary = {
			"mount": Vector3(0.0, -0.55, 2.4), "stow_axis": Vector3(1, 0, 0), "stow_angle": deg_to_rad(-90.0),
		}
		const MAINS: Array[Dictionary] = [
			{"mount": Vector3(1.3, -0.55, -0.9), "stow_axis": Vector3(0, 0, 1), "stow_angle": deg_to_rad(-90.0)},
			{"mount": Vector3(-1.3, -0.55, -0.9), "stow_axis": Vector3(0, 0, 1), "stow_angle": deg_to_rad(90.0)},
		]

	class Laser:
		const DAMAGE: float = 10.0
		## Tirs par seconde.
		const FIRE_RATE: float = 6.0
		const PROJECTILE_SPEED: float = 900.0
		const RANGE: float = 800.0
		## Assistance de visée : le tir s'aligne sur le point d'interception s'il est à moins de cet angle du nez.
		const GIMBAL_ANGLE: float = deg_to_rad(4.0)


class Landing:
	## Distance centre du vaisseau → sol quand il est posé (hauteur du train) / au contact du ventre (m).
	const GEAR_HEIGHT: float = 1.75
	const BELLY_HEIGHT: float = 0.6
	## Vitesse (m/s) et inclinaison max d'un atterrissage réussi.
	const MAX_SPEED: float = 6.0
	const MAX_TILT: float = deg_to_rad(25.0)
	## Dégâts d'atterrissage dur : PV par m/s d'excès, minimum.
	const DAMAGE_PER_MS: float = 5.0
	const MIN_DAMAGE: float = 5.0
	const BOUNCE: float = 0.3
	## Contact sol (hors atterrissage réussi) au-delà de cette vitesse : vaisseau détruit (explosion).
	const DESTROY_SPEED: float = 10.0
	## Dégâts dans l'eau (PV/s).
	const WATER_DPS: float = 20.0
	## Traînée dans l'eau (1/s).
	const WATER_DRAG: float = 3.0
	## Profondeur sous la surface (m, centre du vaisseau) à partir de laquelle c'est fatal.
	const WATER_KILL_DEPTH: float = 0.0
	## Rayon du pad (m) et réparation sur le pad (PV/s).
	const PAD_RADIUS: float = 25.0
	const PAD_REPAIR_RATE: float = 2.0
	const GEAR_AUTO_RETRACT_ALTITUDE: float = 40.0
	## Garde au sol (assistance ON, poussée avant sans descente) : hauteur mini (m), montée max (m/s),
	## anticipation du relief (s), temps de réponse (s).
	const GROUND_CLEARANCE: float = 6.0
	const GROUND_CLIMB_SPEED: float = 60.0
	const GROUND_LOOK_AHEAD: float = 1.0
	const GROUND_RESPONSE: float = 0.4
	## Décollage assisté : poussée avant × TAKEOFF_THRUST_SCALE tant que le vaisseau n'a pas atteint GROUND_CLEARANCE.
	const TAKEOFF_THRUST_SCALE: float = 0.15
	## Limiteur de descente (assistance ON) : |v/s| ≤ max(DESCENT_MIN_SPEED, (alt − GEAR_HEIGHT) × DESCENT_RATE).
	const DESCENT_MIN_SPEED: float = 4.0
	const DESCENT_RATE: float = 1.5


class Resources:
	## Par type de ressource : prix (crédits/unité), nombre de gisements, quantité par gisement (min, max).
	const TYPES: Dictionary = {
		"iron": {"price": 10, "deposits": 60, "min_qty": 10, "max_qty": 25},
		"crystal": {"price": 25, "deposits": 32, "min_qty": 8, "max_qty": 18},
		"plasma": {"price": 60, "deposits": 14, "min_qty": 5, "max_qty": 10},
	}


class Mining:
	const RANGE: float = 20.0
	## Minage en vol stationnaire (F maintenu) : distance max au gisement (m) et vitesse max (m/s).
	const HOVER_RANGE: float = 50.0
	const HOVER_MAX_SPEED: float = 8.0
	## Durée d'un cycle (s), × DRILL_FACTOR_PER_LEVEL par niveau de foreuse.
	const INTERVAL: float = 1.5
	const DRILL_FACTOR_PER_LEVEL: float = 0.75
	const RESPAWN_TIME: float = 180.0
	const MAX_SLOPE: float = deg_to_rad(15.0)
	const DEPOSIT_SEED: int = 777
	const LOOT_PICKUP_RANGE: float = 10.0
	## Planète des gisements, espacement minimal (m), altitude min (m / mer), altitude min du plasma (zones exposées).
	const DEPOSIT_PLANET: String = "C"
	const MIN_SPACING: float = 60.0
	const MIN_ALTITUDE: float = 3.0
	const PLASMA_MIN_ALTITUDE: float = 60.0


class Upgrades:
	## Par amélioration : valeurs par niveau (0..3) et prix des niveaux 1..3.
	const TRACKS: Dictionary = {
		"hull": {"values": [100, 150, 220, 300], "prices": [200, 500, 1200]},
		"engine": {"values": [1.0, 1.2, 1.4, 1.6], "prices": [150, 400, 1000]},
		"cargo": {"values": [10, 20, 35, 50], "prices": [150, 450, 1100]},
		"weapon": {"values": [10, 14, 20, 28], "fire_rate_bonus": 0.1, "prices": [250, 600, 1500]},
		"shield": {"values": [0, 50, 100, 160], "prices": [300, 700, 1600]},
		"drill": {"values": [1.0, 0.75, 0.5625, 0.421875], "prices": [100, 300, 800]},
	}


class Shield:
	## Régénération (PV/s) après REGEN_DELAY (s) sans dégâts.
	const REGEN_RATE: float = 5.0
	const REGEN_DELAY: float = 4.0


class Base:
	## Seed du placement de la base joueur (terrain plat côté jour).
	const PLACEMENT_SEED: int = 99
	const MAX_PLACEMENT_SLOPE: float = deg_to_rad(5.0)
	const MIN_PLACEMENT_ALTITUDE: float = 10.0
	const HQ_HP: float = 1500.0
	const PAD_HP: float = 600.0
	const HANGAR_HP: float = 800.0
	const REPAIR_CREDITS_PER_HP: float = 0.5
	## Emplacements fixes en m dans le repère tangent local : x = est, y = nord.
	const SLOTS: Dictionary = {
		"hq": Vector2(0, 40),
		"pad": Vector2(0, 0),
		"hangar": Vector2(-45, 30),
		"turrets": [
			Vector2(60, 0),
			Vector2(-60, 0),
			Vector2(40, 60),
			Vector2(-40, 60),
			Vector2(40, -50),
			Vector2(-40, -50),
		],
		"missile_battery": Vector2(70, 45),
		"shield_generator": Vector2(-25, 55),
		"radar": Vector2(30, 75),
		"refinery": Vector2(-70, -10),
		"drone_bay": Vector2(-55, -45),
	}
	const STARTING_TURRETS: int = 2
	const STARTING_CREDITS: int = 0
	## Terrain aplani autour du centre d'une base : rayon plein (m) puis raccord progressif (m).
	const FLATTEN_RADIUS: float = 100.0
	const FLATTEN_BLEND: float = 40.0
	## Recherche du site : candidats testés, phase du soleil au démarrage (matinée),
	## élévation du soleil visée (x = min, y = max, rad).
	const SITE_CANDIDATES: int = 4000
	const START_SUN_PHASE: float = 0.62
	const START_SUN_ELEVATION: Vector2 = Vector2(deg_to_rad(15.0), deg_to_rad(50.0))


## Base ennemie (QG sur Kharon) : seed de placement et emplacements (x = est, y = nord) en m.
class EnemyBase:
	const PLANET: String = "B"
	const PLACEMENT_SEED: int = 7
	const HQ_HP: float = 3000.0
	const SLOTS: Dictionary = {
		"hq": Vector2(0, 0),
		"pad": Vector2(0, -60),
		"turrets": [
			Vector2(80, 0),
			Vector2(-80, 0),
			Vector2(0, 80),
			Vector2(0, -80),
			Vector2(57, 57),
			Vector2(-57, 57),
			Vector2(57, -57),
			Vector2(-57, -57),
		],
	}


## Défenses achetables de la base. Les tableaux sont indexés par niveau (prices[i] = prix du niveau i + 1).
class Defenses:
	class Turret:
		const PRICE: int = 400
		const MAX_SLOTS: int = 6

	class TurretLevel:
		const BONUS_PER_LEVEL: float = 0.25
		const PRICES := [500, 1200, 2500]

	class MissileBattery:
		const PRICES := [900, 1800]
		const RANGE: float = 1500.0
		const DAMAGE: float = 60.0
		## Intervalle entre salves (s), missiles par salve selon le niveau.
		const SALVO_INTERVAL: float = 6.0
		const MISSILES_PER_SALVO := [1, 2]
		const MISSILE_SPEED: float = 220.0
		## Virage max (rad/s).
		const MISSILE_TURN_RATE: float = 2.5
		const MISSILE_LIFETIME: float = 10.0
		const HP: float = 300.0

	class BaseShield:
		const PRICES := [1000, 2200, 4000]
		## Capacité (PV) selon le niveau.
		const CAPACITY := [500, 1000, 2000]
		## Régénération (PV/s) après REGEN_DELAY (s) sans dégâts.
		const REGEN_RATE: float = 20.0
		const REGEN_DELAY: float = 8.0
		const RADIUS: float = 120.0
		const HP: float = 300.0

	class Radar:
		const PRICES := [600, 1400]
		## Préavis des raids (s) et portée de détection (m) selon le niveau.
		const WARNING_TIME: float = 45.0
		const ENEMY_RANGE := [2000, 5000]
		const HP: float = 250.0

	class RepairDrones:
		const PRICES := [700, 1500]
		## Réparation (PV/s) selon le niveau, active après OUT_OF_COMBAT_DELAY (s) hors combat.
		const RATE := [10, 25]
		const OUT_OF_COMBAT_DELAY: float = 5.0

	class Refinery:
		const PRICES := [800, 2000]
		## Bonus de revenu (fraction) selon le niveau.
		const BONUS := [0.15, 0.3]
		const HP: float = 400.0


## Tourelles (alliées et ennemies).
class Turret:
	const HP: float = 200.0
	const RANGE: float = 1200.0
	## Vitesse de rotation (rad/s).
	const TURN_RATE: float = deg_to_rad(90.0)
	const DAMAGE: float = 12.0
	## Tirs par seconde.
	const FIRE_RATE: float = 1.5
	const PROJECTILE_SPEED: float = 500.0
	const RESPAWN_TIME: float = 90.0
	## Tourelles de la base ennemie, rayon de l'anneau (m).
	const ENEMY_COUNT: int = 8
	const ENEMY_RING_RADIUS: float = 90.0
	## Pas d'échantillonnage (m) du test de ligne de vue.
	const LOS_SAMPLE_STEP: float = 20.0


class Enemy:
	## Niveaux de menace : atteints quand le joueur a livré `delivered` crédits (cumul).
	## raid_interval (s) = 0 : pas de raid.
	const THREAT: Array[Dictionary] = [
		{
			"level": 1, "delivered": 0, "max_fighters": 3, "hp_mul": 1.0, "turret_dmg_mul": 1.0,
			"raid_interval": 0.0, "raid_size": 0,
		},
		{
			"level": 2, "delivered": 400, "max_fighters": 4, "hp_mul": 1.1, "turret_dmg_mul": 1.1,
			"raid_interval": 360.0, "raid_size": 3,
		},
		{
			"level": 3, "delivered": 1000, "max_fighters": 5, "hp_mul": 1.2, "turret_dmg_mul": 1.2,
			"raid_interval": 300.0, "raid_size": 4,
		},
		{
			"level": 4, "delivered": 2000, "max_fighters": 6, "hp_mul": 1.3, "turret_dmg_mul": 1.3,
			"raid_interval": 240.0, "raid_size": 5,
		},
		{
			"level": 5, "delivered": 3500, "max_fighters": 8, "hp_mul": 1.4, "turret_dmg_mul": 1.4,
			"raid_interval": 180.0, "raid_size": 6,
		},
	]

	class Harvester:
		const HP: float = 120.0
		const MAX_SPEED_ATMO: float = 80.0
		const MAX_SPEED_SPACE: float = 155.0
		const CARGO: int = 20
		## Durée d'un cycle de minage (s).
		const MINE_INTERVAL: float = 4.0
		const BASE_COUNT: int = 2
		const MAX_COUNT: int = 4
		const RADIUS: float = 6.0

	class Fighter:
		const HP: float = 40.0
		const MAX_SPEED_ATMO: float = 140.0
		const MAX_SPEED_SPACE: float = 350.0
		## Poussée (m/s²) et virage max (rad/s).
		const THRUST: float = 70.0
		const TURN_RATE: float = 1.8
		const RADIUS: float = 3.0
		const ESCORT_DISTANCE: float = 60.0
		const ESCORT_THREAT_RADIUS: float = 800.0
		const DETECT_RANGE: float = 1500.0
		const ATTACK_RANGE: float = 600.0
		const FIRE_CONE: float = deg_to_rad(8.0)
		## Durée d'une manœuvre d'évitement (s) : min, max.
		const EVADE_MIN: float = 2.0
		const EVADE_MAX: float = 4.0
		const FLEE_HP_FRACTION: float = 0.25
		const LOSE_TARGET_TIME: float = 10.0
		const MIN_TERRAIN_CLEARANCE: float = 30.0
		const LOOT_CREDITS_MIN: int = 30
		const LOOT_CREDITS_MAX: int = 60
		const LOOT_CRYSTAL_CHANCE: float = 0.3
		const LOOT_CRYSTAL_MIN: int = 1
		const LOOT_CRYSTAL_MAX: int = 2

		class Laser:
			const DAMAGE: float = 6.0
			const FIRE_RATE: float = 3.0
			const RANGE: float = 500.0
			## Dispersion (rad).
			const SPREAD: float = deg_to_rad(2.0)
			const PROJECTILE_SPEED: float = 800.0

	## Convois de plasma : cargos lourds escortés, de Mineria (C) vers la base ennemie (B).
	class Convoy:
		## Premier départ (s de partie) puis intervalle entre deux convois (s).
		const FIRST_DELAY: float = 150.0
		const INTERVAL: float = 300.0
		const CARGO_COUNT: int = 2
		const ESCORTS: int = 2
		const HP: float = 360.0
		const RADIUS: float = 9.0
		## Échelle du modèle provisoire (récolteur agrandi, en attendant le modèle dédié).
		const MODEL_SCALE: float = 1.8
		const MAX_SPEED_ATMO: float = 60.0
		const MAX_SPEED_SPACE: float = 120.0
		const THRUST: float = 35.0
		const TURN_RATE: float = 0.8
		const MIN_TERRAIN_CLEARANCE: float = 40.0
		## Distance au centre de la planète pendant la croisière (> Planet.ATMOSPHERE_RADIUS).
		const CRUISE_RADIUS: float = 2000.0
		## Pas angulaire max entre deux points de passage d'un arc autour d'une planète.
		const ARC_STEP: float = deg_to_rad(40.0)
		## Hauteur (m) au-dessus du pad pour le dernier point de passage.
		const APPROACH_HEIGHT: float = 60.0
		## Rayon (m) « point de passage atteint ».
		const ARRIVE_RADIUS: float = 80.0
		## Distance (m) sous laquelle le cargo ralentit à l'approche du dernier point.
		const SLOW_RADIUS: float = 400.0
		## Écart (m) entre deux cargos au départ (en file).
		const SPACING: float = 60.0
		## Plasma transporté par cargo : livré (× prix) à l'arrivée, lâché (en conteneurs) si détruit.
		const PLASMA: int = 15
		const LOOT_CONTAINERS: int = 3
		const LOOT_CREDITS: int = 120


class Death:
	const RESPAWN_DELAY: float = 3.0


class Combat:
	const MAX_PROJECTILES: int = 512
	## Durée de vie d'un projectile = portée / vitesse × PROJECTILE_LIFETIME_MARGIN.
	const PROJECTILE_LIFETIME_MARGIN: float = 1.1


## Couche nuageuse : coque sphérique, bruit fbm 3D animé.
class Clouds:
	## Altitude de la couche au-dessus du niveau de la mer (m).
	const HEIGHT: float = 220.0
	## Rotation de la couche autour de l'axe Y de la planète (rad/s).
	const DRIFT_SPEED: float = 0.003
	## Fréquence de base du bruit (cycles par rayon unitaire).
	const NOISE_SCALE: float = 3.5
	## Opacité max d'un nuage plein.
	const OPACITY: float = 0.7
	## Fondu quand la caméra approche de la couche (m, de part et d'autre).
	const FADE_DISTANCE: float = 60.0
	## Couverture 0..1 et teinte par planète (clé = id).
	const PLANETS: Dictionary = {
		"A": {"coverage": 0.38, "color": Color(1.0, 1.0, 1.0)},
		"B": {"coverage": 0.5, "color": Color(0.55, 0.47, 0.4)},
		"C": {"coverage": 0.25, "color": Color(0.98, 0.88, 0.75)},
	}


## Minicarte : vue de dessus du système (plan XZ, +X à droite, +Z en bas).
class Minimap:
	## Côté du contrôle (px d'interface).
	const SIZE: int = 200
	## Centre de la vue (x = x monde, y = z monde) et demi-largeur couverte (m) :
	## A, B et C tiennent avec leur atmosphère.
	const CENTER: Vector2 = Vector2(8000, 3000)
	const RANGE: float = 9500.0
	## Fréquence max de redessin (Hz).
	const REFRESH_RATE: float = 10.0


## Scanner 3D (à la Elite) : disque orienté selon le vaisseau, contacts sur tiges verticales.
class Scanner:
	## Portée (m) : au-delà, contacts ramenés sur le bord du disque.
	const RANGE: float = 2500.0
	## Viewport (px d'interface), centré en bas de l'écran, BOTTOM px au-dessus du bord.
	const WIDTH: int = 340
	const HEIGHT: int = 190
	const BOTTOM: int = 24
	const MAX_CONTACTS: int = 64


## Missiles du joueur : verrouillage dans un cône, tir sur la cible verrouillée.
class PlayerMissiles:
	const LOCK_RANGE: float = 1500.0
	const LOCK_CONE: float = deg_to_rad(10.0)
	## Temps continu dans le cône pour verrouiller (s).
	const LOCK_TIME: float = 1.2
	const DAMAGE: float = 60.0
	const SPEED: float = 480.0
	## Virage max (rad/s) et durée de vie (s).
	const TURN_RATE: float = 3.2
	const LIFETIME: float = 8.0
	## Délai min entre deux tirs (s).
	const COOLDOWN: float = 1.5
	## Munitions max ; rechargées en entier sur le pad de la base.
	const AMMO: int = 6
	## Largage : le missile tombe sous le vaisseau (vitesse du vaisseau + DROP_SPEED vers le bas du vaisseau),
	## sans guidage, pendant DROP_TIME (s).
	const DROP_TIME: float = 0.45
	const DROP_SPEED: float = 16.0
	## Allumage : la vitesse monte de la vitesse au largage jusqu'à SPEED en BOOST_TIME (s), guidage actif.
	const BOOST_TIME: float = 0.9


## Indicateurs de visée : point d'interception des lasers sur les ennemis proches.
class Aim:
	## Portée d'affichage (m).
	const RANGE: float = 1200.0
	## Indicateurs simultanés max.
	const MAX_INDICATORS: int = 6
	## Rayon écran (px) autour du centre pour « dans le viseur ».
	const ON_TARGET_PX: float = 18.0
	## Viseur flottant (style No Man's Sky) : rayon de débattement (fraction de min(largeur, hauteur)).
	const RETICLE_RADIUS: float = 0.22
	## Les lasers visent le viseur flottant, dans ce cône autour du nez (rad).
	const RETICLE_GIMBAL: float = deg_to_rad(20.0)
	## Distance (m) du point visé par le viseur flottant.
	const RETICLE_DISTANCE: float = 600.0


## Rayon extracteur : minage visuel + aspiration du butin proche quand F est maintenu en vol.
class Extractor:
	const LOOT_RANGE: float = 120.0
	## Vitesse d'aspiration (m/s), ajoutée à celle du vaisseau (le butin le rattrape même en vol rapide).
	const PULL_SPEED: float = 70.0
	## Aspiration automatique du butin (sans touche) dans ce rayon (m).
	const AUTO_RANGE: float = 400.0
	## Butin refusé (soute pleine) : ignoré par l'aspiration pendant ce délai (s).
	const REFUSE_DELAY: float = 5.0


## Touches : positions physiques (à comparer à InputEventKey.physical_keycode, disposition QWERTY de référence).
class Keys:
	const THRUST_FORWARD: Key = KEY_W
	const THRUST_BACK: Key = KEY_S
	## Schéma « No Man's Sky » : roulis sur Q / D (AZERTY), lacet clavier sur A / E (AZERTY), s'ajoute à la souris.
	const YAW_LEFT: Key = KEY_Q
	const YAW_RIGHT: Key = KEY_E
	## Translation latérale : flèches gauche / droite.
	const STRAFE_LEFT: Key = KEY_LEFT
	const STRAFE_RIGHT: Key = KEY_RIGHT
	const ROLL_LEFT: Key = KEY_A
	const ROLL_RIGHT: Key = KEY_D
	const UP: Key = KEY_SPACE
	## Source : ControlLeft / ShiftLeft (Godot : vérifier InputEventKey.location == KEY_LOCATION_LEFT si besoin).
	const DOWN: Key = KEY_CTRL
	const BOOST: Key = KEY_SHIFT
	const INTERACT: Key = KEY_F
	const GEAR: Key = KEY_G
	const FLIGHT_ASSIST: Key = KEY_V
	const BASE_MENU: Key = KEY_B
	## Missile (aussi : clic droit).
	const MISSILE: Key = KEY_R
	## Minicarte affichée / masquée.
	const MINIMAP: Key = KEY_M
	const PAUSE: Key = KEY_ESCAPE
	## Boutons de la souris (J1-01) : tir laser (maintenu), missile (front montant, comme MISSILE).
	const FIRE_BUTTON: MouseButton = MOUSE_BUTTON_LEFT
	const MISSILE_BUTTON: MouseButton = MOUSE_BUTTON_RIGHT


## Apparition provisoire du J1 (avant les bases du J4) : planète A, côté jour (soleil ≈ 40° au-dessus de l'horizon
## à la phase Base.START_SUN_PHASE), EN VOL à ALTITUDE m au-dessus du sol (J1-01).
class Spawn:
	const PLANET: int = 0
	const LAT_DEG: float = -10.0
	const LON_DEG: float = -80.0
	const ALTITUDE: float = 150.0
	## Planètes construites par Universe (indices dans Cfg.Planet.PLANETS) : A seule au J1, toutes au J4.
	const BUILT_PLANETS: Array[int] = [0]


## Banc d'essai plat (src/testbed/, Terrain3D) : terrain carré centré sur l'origine, piste au centre (J1-01).
class Testbed:
	## Côté du terrain (m) et résolution de l'image de hauteurs (px) : 1 px = SIZE / RESOLUTION m.
	const SIZE: float = 2048.0
	const RESOLUTION: int = 512
	## Relief : FastNoiseLite (simplex) de fréquence RELIEF_FREQUENCY (1/m), hauteur 0..RELIEF_AMPLITUDE (m).
	const RELIEF_AMPLITUDE: float = 60.0
	const RELIEF_FREQUENCY: float = 0.004
	const SEED: int = 7
	## Zone plate autour du centre : rayon plein (m) puis raccord (m).
	const FLAT_RADIUS: float = 300.0
	const FLAT_BLEND: float = 200.0
	## Piste au centre, dans l'axe -Z (m).
	const RUNWAY_LENGTH: float = 600.0
	const RUNWAY_WIDTH: float = 40.0
	## Piste : couleur et épaisseur (m) de la dalle posée sur le sol plat.
	const RUNWAY_COLOR: Color = Color(0.18, 0.18, 0.2)
	const RUNWAY_THICKNESS: float = 0.2
	## Gravité uniforme (m/s², vers -Y) et altitude d'apparition (m au-dessus du sol).
	const GRAVITY: float = 9.0
	const SPAWN_ALTITUDE: float = 20.0


class Messages:
	## Durée d'affichage par défaut (s) et nombre de messages visibles.
	const DEFAULT_DURATION: float = 3.0
	const MAX_VISIBLE: int = 4


class Hud:
	## Fréquence max de mise à jour de l'interface (Hz).
	const REFRESH_RATE: float = 15.0
	## Seuils de vitesse verticale (m/s) : alerte, danger.
	const VERTICAL_SPEED_WARN: float = 4.0
	const VERTICAL_SPEED_DANGER: float = 6.0
