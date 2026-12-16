extends GutTest
## Contrats du J1 (J1-01) : valeurs par défaut des types, copies, actions de l'InputMap.


func test_ship_controls_defaults_at_rest() -> void:
	var c: ShipControls = ShipControls.new()
	assert_eq(c.thrust, 0.0)
	assert_eq(c.strafe, 0.0)
	assert_eq(c.lift, 0.0)
	assert_eq(c.pitch, 0.0)
	assert_eq(c.yaw, 0.0)
	assert_eq(c.roll, 0.0)
	assert_false(c.boost)
	assert_false(c.fire)
	assert_false(c.missile)
	assert_false(c.interact)


func test_ship_controls_copy_and_reset() -> void:
	var a: ShipControls = ShipControls.new()
	a.thrust = 1.0
	a.yaw = -0.5
	a.fire = true
	var b: ShipControls = ShipControls.new()
	b.copy_from(a)
	a.thrust = 0.0
	assert_eq(b.thrust, 1.0, "copie indépendante")
	assert_eq(b.yaw, -0.5)
	assert_true(b.fire)
	b.reset()
	assert_eq(b.thrust, 0.0)
	assert_false(b.fire)


func test_ship_state_defaults() -> void:
	var s: ShipState = ShipState.new()
	assert_eq(s.position, Vector3.ZERO)
	assert_eq(s.velocity, Vector3.ZERO)
	assert_eq(s.quaternion, Quaternion.IDENTITY)
	assert_eq(s.angular_velocity, Vector3.ZERO)
	assert_eq(s.boost_remaining, Cfg.Ship.BOOST_DURATION)
	assert_false(s.boost_depleted)
	assert_false(s.gear_down)
	assert_false(s.landed)
	assert_true(s.flight_assist, "assistance de vol active par défaut")


func test_ship_state_copy() -> void:
	var a: ShipState = ShipState.new()
	a.velocity = Vector3(1.0, 2.0, 3.0)
	a.landed = true
	var b: ShipState = ShipState.new()
	b.copy_from(a)
	a.velocity = Vector3.ZERO
	assert_eq(b.velocity, Vector3(1.0, 2.0, 3.0))
	assert_true(b.landed)


func test_flight_params_defaults_are_level_zero() -> void:
	var p: FlightParams = FlightParams.new()
	assert_eq(p.thrust_main, 60.0)
	assert_eq(p.thrust_vertical, 25.0)
	assert_eq(p.thrust_lateral, 20.0)
	assert_eq(p.boost_multiplier, 4.0)
	assert_eq(p.boost_duration, 5.0)
	assert_eq(p.boost_recharge, 8.0)
	assert_eq(p.max_speed_atmo, 80.0)
	assert_eq(p.max_speed_space, 350.0)
	assert_eq(p.drag_atmo, 0.4)
	assert_eq(p.drag_space, 0.0)
	assert_eq(p.pitch_rate, 1.8)
	assert_eq(p.yaw_rate, 1.5)
	assert_eq(p.roll_rate, 2.6)
	assert_eq(p.pitch_accel, 4.0)
	assert_eq(p.yaw_accel, 3.5)
	assert_eq(p.roll_accel, 6.0)
	assert_eq(p.reverse_factor, 0.9)
	assert_eq(p.safety_max_speed, 1500.0)
	assert_eq(p.assist_response, 0.6)


func test_flight_params_copy() -> void:
	var a: FlightParams = FlightParams.new()
	a.thrust_main = 84.0
	var b: FlightParams = FlightParams.new()
	b.copy_from(a)
	assert_eq(b.thrust_main, 84.0)


func test_flight_env_defaults_no_planet() -> void:
	var e: FlightEnv = FlightEnv.new()
	assert_eq(e.planet, -1)
	assert_eq(e.gravity, Vector3.ZERO)
	assert_eq(e.air_density, 0.0)
	assert_eq(e.altitude, INF)
	assert_eq(e.gas_density, 0.0)


func test_pod_demand_reset() -> void:
	var d: PodDemand = PodDemand.new()
	d.forward = -1.0
	d.main = 1.0
	d.reset()
	assert_eq(d.forward, 0.0)
	assert_eq(d.main, 0.0)


func test_biome_enum_has_five_values() -> void:
	assert_eq(Ids.Biome.size(), 5)
	assert_eq(Ids.Biome.SNOW, 4)


func test_input_actions_built_from_cfg_keys() -> void:
	InputSetup.ensure_actions()
	InputSetup.ensure_actions()
	for action: StringName in InputSetup.ALL:
		assert_true(InputMap.has_action(action), "action %s" % action)
	assert_eq(InputMap.action_get_events(InputSetup.THRUST_FORWARD).size(), 1, "idempotent")
	assert_eq(InputMap.action_get_events(InputSetup.MISSILE).size(), 2, "R + clic droit")
	var w: InputEventKey = InputSetup.key_event(KEY_W, true)
	assert_true(w.is_action(InputSetup.THRUST_FORWARD), "touche physique W")
	var logical_w: InputEventKey = InputEventKey.new()
	logical_w.keycode = KEY_W
	assert_false(logical_w.is_action(InputSetup.THRUST_FORWARD), "keycode logique ignoré")
	var ctrl: InputEventKey = InputSetup.key_event(KEY_CTRL, true, KEY_LOCATION_LEFT)
	assert_true(ctrl.is_action(InputSetup.LIFT_DOWN), "Ctrl gauche")
	var click: InputEventMouseButton = InputEventMouseButton.new()
	click.button_index = MOUSE_BUTTON_LEFT
	click.pressed = true
	assert_true(click.is_action(InputSetup.FIRE), "clic gauche = tir")
