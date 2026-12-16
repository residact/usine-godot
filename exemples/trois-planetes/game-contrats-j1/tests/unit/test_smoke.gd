extends GutTest
## Test de fumée : le socle (Cfg, Ids) se charge et les ids d'entités sont croissants.


func test_ids_are_increasing() -> void:
	Ids.reset_entity_ids()
	var first: int = Ids.next_entity_id()
	var second: int = Ids.next_entity_id()
	assert_eq(first, Ids.PLAYER_ID + 1)
	assert_eq(second, first + 1)


func test_cfg_has_three_planets() -> void:
	assert_eq(Cfg.Planet.PLANETS.size(), 3)
