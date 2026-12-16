extends GutTest
## Test de fumée : le projet se charge et les autoloads répondent.


func test_debug_hook_is_loaded() -> void:
	assert_not_null(DebugHook)
	assert_false(DebugHook.is_active())


func test_events_is_loaded() -> void:
	assert_not_null(Events)
