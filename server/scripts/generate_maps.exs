alias KC3RTS.Game.World

maps =
  Enum.map([1, 42, 91, 12_345, 2_147_483_645, 2_147_483_646], fn seed ->
    world = World.new(seed: seed)

    %{
      input_seed: seed,
      state: %{
        seed: world.seed,
        map_radius: world.map_radius,
        enemy: Enum.find(world.buildings, &(&1.owner == :enemy)),
        resources: world.resources
      }
    }
  end)

fixture = %{
  version: 1,
  source: "Legacy Elixir World opening maps; exact KC3/browser parity",
  maps: maps
}

path = Path.expand("../../fixtures/maps_v1.json", __DIR__)
File.write!(path, Jason.encode!(fixture, pretty: true) <> "\n")
IO.puts("Wrote #{path}")
