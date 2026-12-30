defmodule KC3RTS.Game.AutonomyTest do
  use ExUnit.Case, async: true
  alias KC3RTS.Game.World

  test "arrival rounding cannot strand builders or delivery workers" do
    world = World.new(seed: 91)
    worker = %{hd(world.villagers) | x: 3.5000000001, z: 0.0}

    delivering =
      World.step(%{
        world
        | villagers: [%{worker | cargo: 2, cargo_kind: :wood, order: {:deliver, 1}}]
      })

    assert delivering.stockpile.wood == 32

    building =
      World.step(%{
        world
        | buildings:
            Enum.map(world.buildings, fn b -> if b.id == 1, do: %{b | progress: 20}, else: b end),
          villagers: [%{worker | order: {:build, 1}}]
      })

    assert hd(building.buildings).progress == 21
  end

  test "autonomous economy conserves resources through harvesting and delivery" do
    world = World.new(seed: 91)

    {:ok, enabled} =
      World.command(world, %{type: :autonomy, villager_ids: [1, 2, 3], enabled: true})

    working = World.step(enabled, 10)
    assert Enum.all?(working.villagers, &(&1.autonomous and &1.order != nil))
    final = World.step(working, 290)
    consumed = Enum.sum(Enum.map(final.resources, &(&1.initial_amount - &1.amount)))
    delivered = Enum.sum(Map.values(final.stockpile)) - Enum.sum(Map.values(world.stockpile))
    assert delivered > 0
    assert consumed == delivered + Enum.sum(Enum.map(final.villagers, & &1.cargo))
  end

  test "last cargo is delivered with no remaining deposits and no new work appears" do
    world = World.new(seed: 91)
    unit = %{hd(world.villagers) | cargo: 2, cargo_kind: :wood, x: 8.0, z: 0.0}
    world = %{world | villagers: [unit], resources: []}
    {:ok, enabled} = World.command(world, %{type: :autonomy, villager_ids: [1], enabled: true})
    final = World.step(enabled, 40)
    assert final.stockpile.wood == world.stockpile.wood + 2
    assert hd(final.villagers).cargo == 0
    assert hd(final.villagers).order == nil
    assert hd(final.villagers).autonomous
  end

  test "a missing delivery center preserves cargo; stop remains in control" do
    world = World.new(seed: 91)
    unit = %{hd(world.villagers) | cargo: 2, cargo_kind: :wood}

    world = %{
      world
      | villagers: [unit],
        buildings: Enum.reject(world.buildings, &(&1.owner == :player))
    }

    {:ok, enabled} = World.command(world, %{type: :autonomy, villager_ids: [1], enabled: true})
    waiting = World.step(enabled, 30)
    assert hd(waiting.villagers).cargo == 2
    assert hd(waiting.villagers).order == nil
    {:ok, stopped} = World.command(waiting, %{type: :stop, villager_ids: [1]})
    final = World.step(stopped, 30)
    assert hd(final.villagers) == %{unit | autonomous: false}
    assert final.stockpile == world.stockpile
  end
end
