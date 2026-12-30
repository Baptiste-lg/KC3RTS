defmodule KC3RTS.Game.MapGeneratorTest do
  use ExUnit.Case, async: true
  alias KC3RTS.Game.World

  test "opening geography matches the shared KC3/browser fixtures including seed normalization" do
    fixture =
      Path.expand("../../../../fixtures/maps_v1.json", __DIR__)
      |> File.read!()
      |> Jason.decode!()

    assert fixture["version"] == 1

    for %{"input_seed" => seed, "state" => expected} <- fixture["maps"] do
      world = World.new(seed: seed)

      actual = %{
        seed: world.seed,
        map_radius: world.map_radius,
        enemy: Enum.find(world.buildings, &(&1.owner == :enemy)),
        resources: world.resources
      }

      assert actual |> Jason.encode!() |> Jason.decode!() == expected
    end
  end
end
