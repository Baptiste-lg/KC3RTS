defmodule KC3RTS.Game.KC3ReplayTest do
  use ExUnit.Case, async: false
  alias KC3RTS.Game.ParityFixture
  alias KC3RTS.Game.Snapshot

  @moduletag skip: is_nil(System.get_env("KC3RTS_KC3S"))
  @moduletag timeout: 240_000

  for scenario <- ParityFixture.scenarios() do
    @scenario scenario
    @tag scenario: scenario["name"]
    test "KC3 matches complete replay: #{scenario["name"]}" do
      scenario = @scenario
      golden = ParityFixture.golden_path() |> File.read!() |> Jason.decode!()
      expected = Enum.find(golden["scenarios"], &(&1["name"] == scenario["name"]))
      world = ParityFixture.initial(scenario)

      # Start from KC3's seed and spawn rules. Only explicit fixture setup may
      # inject resource/building edge cases; no setup operation exists on the port.
      setup =
        if Map.has_key?(scenario, "setup"),
          do: world |> Snapshot.from_world() |> Map.take([:resources, :buildings]),
          else: %{}

      assert replay(scenario["seed"], setup, scenario["steps"]) ==
               Map.take(expected, ["results", "state"])
    end
  end

  defp replay(seed, setup, steps) do
    path = Path.join(System.tmp_dir!(), "kc3rts-replay-#{System.unique_integer([:positive])}.kc3")
    game = Path.expand("../../../../kc3/game.kc3", __DIR__)
    wire = Path.expand("../../../../kc3/wire.kc3", __DIR__)

    File.write!(path, """
    load!(#{inspect(game)})
    load!(#{inspect(wire)})
    state = RTSGame.new(#{seed})
    setup = JSON.from_str(#{inspect(Jason.encode!(setup), limit: :infinity, printable_limit: :infinity)})
    if access(setup, ["resources"]) != void do
      state = Map.put(state, "resources", access(setup, ["resources"]))
      state = Map.put(state, "buildings", access(setup, ["buildings"]))
    end
    steps = JSON.from_str(#{inspect(Jason.encode!(steps), limit: :infinity, printable_limit: :infinity)})
    results = []
    while steps != [] do
      step = List.first(steps)
      ticks = access(step, ["ticks"])
      if ticks != void do
        index = 0
        while index < ticks do
          state = RTSGame.tick(state)
          index = index + 1
        end
        results = List.append_one(results, "tick")
      else
        result = RTSGame.command(state, access(step, ["command"]))
        state = access(result, ["state"])
        label = if access(result, ["accepted"]) do "ok" else access(result, ["reason"]) end
        results = List.append_one(results, label)
      end
      steps = List.next(steps)
    end
    puts(RTSWire.encode(%{"results" => results, "state" => state}))
    exit(0)
    """)

    on_exit(fn -> File.rm(path) end)
    assert {output, 0} = System.cmd(System.fetch_env!("KC3RTS_KC3S"), ["--load", path])
    output |> Jason.decode!() |> round_numbers()
  end

  defp round_numbers(value) when is_list(value), do: Enum.map(value, &round_numbers/1)

  defp round_numbers(value) when is_map(value),
    do: Map.new(value, fn {k, v} -> {k, round_numbers(v)} end)

  defp round_numbers(value) when is_float(value), do: Float.round(value, 6)
  defp round_numbers(value), do: value
end
