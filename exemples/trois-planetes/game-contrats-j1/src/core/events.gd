extends Node
## Bus de signaux typés (autoload « Events »). Aucune logique, aucun état.
## Contrat : docs/03-architecture-godot.md § 5. Un signal se crée par un ticket « contrat ».
## Les signaux qui portent un type de données pas encore créé (Cargo…) seront ajoutés par le contrat de leur jalon.

signal player_spawned(position: Vector3)
signal player_destroyed(cause: Ids.DamageCause)
signal player_landed(planet: Ids.Planet, on_pad: bool)
signal player_took_off(planet: Ids.Planet)
signal player_damaged(amount: float, hp: float, cause: Ids.DamageCause)
signal entity_destroyed(id: int, team: Ids.Team, position: Vector3)
signal credits_changed(credits: float)
signal upgrade_bought(key: Ids.Upgrade, level: int)
signal defense_bought(key: Ids.Defense, level: int)
signal base_repaired(hp: float, cost: float)
signal base_attacked(kind: Ids.Structure)
signal threat_changed(level: int)
signal raid_warning(eta: float)
signal raid_started(size: int)
signal message(text: String, kind: Ids.MessageKind, duration: float)
signal missile_fired(target_id: int, ammo: int)
signal victory(time: float)
