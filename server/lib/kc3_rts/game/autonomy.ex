defmodule KC3RTS.Game.Autonomy do
  @moduledoc "Deterministic optional worker policy; issues ordinary orders and never spends resources."
  @targets %{wood: 60, stone: 30, gold: 30}

  def assign(%{autonomous: true, order: nil} = unit, world) do
    if rem(world.tick + unit.id, 10) == 0, do: %{unit | order: choose(unit, world)}, else: unit
  end

  def assign(unit, _world), do: unit

  defp choose(%{cargo: cargo} = unit, world) when cargo > 0 do
    world.buildings
    |> Enum.filter(&(&1.owner == :player and &1.hp > 0 and &1.progress == 100))
    |> Enum.min_by(&distance_squared(unit, &1), fn -> nil end)
    |> target(:deliver)
  end

  defp choose(unit, world) do
    site =
      world.buildings
      |> Enum.filter(fn b ->
        b.owner == :player and b.hp > 0 and b.progress < 100 and
          assigned(world.villagers, :build, b.id) < 3
      end)
      |> Enum.min_by(&distance_squared(unit, &1), fn -> nil end)

    if site do
      {:build, site.id}
    else
      world.resources
      |> Enum.filter(&(&1.amount > 0))
      |> Enum.min_by(
        fn r ->
          div(Map.fetch!(world.stockpile, r.kind) * 100, Map.fetch!(@targets, r.kind)) +
            floor(distance_squared(unit, r) / 10) + assigned(world.villagers, :gather, r.id) * 12
        end,
        fn -> nil end
      )
      |> target(:gather)
    end
  end

  defp assigned(units, kind, id), do: Enum.count(units, &(&1.hp > 0 and &1.order == {kind, id}))
  defp target(nil, _kind), do: nil
  defp target(entity, kind), do: {kind, entity.id}
  defp distance_squared(a, b), do: (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z)
end
