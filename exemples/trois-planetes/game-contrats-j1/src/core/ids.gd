class_name Ids
## Énumérations partagées (contrat). Voir docs/03-architecture-godot.md § 6.2. Réservé aux tickets « contrat ».

enum Planet { A, B, C }
enum Team { PLAYER, ENEMY, NEUTRAL }
enum Ore { IRON, CRYSTAL, PLASMA }
enum Upgrade { HULL, ENGINE, CARGO, WEAPON, SHIELD, DRILL }
enum Defense { TURRET, TURRET_LEVEL, MISSILE_BATTERY, BASE_SHIELD, RADAR, REPAIR_DRONES, REFINERY }
enum DamageCause { CRASH, WATER, COMBAT, HEAT, PRESSURE }
enum ContactKind { NONE, LANDED, BOUNCE, DESTROYED, WATER, DROWNED }
enum MessageKind { INFO, WARN, DANGER }
enum Structure { HQ, PAD, HANGAR, HQ_ENEMY, TURRET, MISSILE_BATTERY, SHIELD_GENERATOR, RADAR, REFINERY, DRONE_BAY }
enum MarkerKind { BASE, ENEMY_BASE, PLANET, ENEMY }
## Biomes du relief (S1 § 4 biomeAt) ; sert d'index aux statistiques de ReliefRawSim.biome_fractions.
enum Biome { SEABED, SAND, GRASS, ROCK, SNOW }

## Identifiant du joueur ; les autres entités reçoivent des ids croissants à partir de 2.
const PLAYER_ID: int = 1

static var _next_id: int = PLAYER_ID


static func next_entity_id() -> int:
	_next_id += 1
	return _next_id


## Pour les tests : repart de zéro.
static func reset_entity_ids() -> void:
	_next_id = PLAYER_ID
