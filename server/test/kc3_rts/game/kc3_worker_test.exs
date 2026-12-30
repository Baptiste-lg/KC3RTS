defmodule KC3RTS.Game.KC3WorkerTest do
  use ExUnit.Case, async: false
  alias KC3RTS.Game.KC3Worker
  alias KC3RTS.Game.ParityFixture
  alias KC3RTS.Game.World

  @moduletag skip: is_nil(System.get_env("KC3RTS_KC3S"))

  @tag timeout: 120_000
  test "relative CLI startup leaves caches usable by replays and the process adapter" do
    root = Path.join(System.tmp_dir!(), "kc3rts-loader-#{System.unique_integer([:positive])}")
    sources = Path.expand("../../../../kc3", __DIR__)
    binary = System.fetch_env!("KC3RTS_KC3S") |> Path.expand()
    File.mkdir_p!(Path.join(root, "kc3"))
    on_exit(fn -> File.rm_rf!(root) end)

    for source <- Path.wildcard(Path.join(sources, "*.kc3")) do
      File.cp!(source, Path.join([root, "kc3", Path.basename(source)]))
    end

    payload = request(1, "new_match", 0) |> Map.put("seed", 1)

    assert {output, 0} =
             System.cmd(
               "sh",
               [
                 "-c",
                 ~s(printf '%s\\n' "$1" | "$2" --load "$3"),
                 "kc3-probe",
                 Jason.encode!(payload),
                 binary,
                 "kc3/worker.kc3"
               ],
               cd: root
             )

    assert %{"accepted" => true, "state" => opening} = Jason.decode!(output)
    assert File.regular?(Path.join(root, "kc3/game.kc3c"))

    replay = Path.join(root, "replay.kc3")

    File.write!(replay, """
    load!(#{inspect(Path.join(root, "kc3/game.kc3"))})
    load!(#{inspect(Path.join(root, "kc3/wire.kc3"))})
    puts(RTSWire.encode(RTSGame.new(1)))
    exit(0)
    """)

    assert {replayed, 0} = System.cmd(binary, ["--load", replay])
    assert canonical(Jason.decode!(replayed)) == canonical(opening)

    {:ok, worker} =
      KC3Worker.start_link(binary: binary, script: Path.join(root, "kc3/worker.kc3"))

    on_exit(fn -> stop_if_running(worker) end)
    assert {:ok, %{"accepted" => true, "state" => ^opening}} = KC3Worker.request(worker, payload)
  end

  test "cached geography serialization preserves ticks and invalidates on resource changes" do
    path = Path.join(System.tmp_dir!(), "kc3rts-cache-#{System.unique_integer([:positive])}.kc3")
    wire = Path.expand("../../../../kc3/wire.kc3", __DIR__)

    File.write!(path, """
    load!(#{inspect(wire)})
    state = %{"resources" => [%{"amount" => 5}], "tick" => 0}
    {encoded, cache, raw} = RTSWire.reply(%{"state" => state}, void, "null")
    puts(encoded)
    state = Map.put(state, "tick", 1)
    {encoded, cache, raw} = RTSWire.reply(%{"state" => state}, cache, raw)
    puts(encoded)
    state = Map.put(state, "resources", [%{"amount" => 4}])
    {encoded, cache, raw} = RTSWire.reply(%{"state" => state}, cache, raw)
    puts(encoded)
    exit(0)
    """)

    on_exit(fn -> File.rm(path) end)
    assert {output, 0} = System.cmd(System.fetch_env!("KC3RTS_KC3S"), ["--load", path])
    replies = output |> String.split("\n", trim: true) |> Enum.map(&Jason.decode!/1)

    assert replies == [
             %{"state" => %{"resources" => [%{"amount" => 5}], "tick" => 0}},
             %{"state" => %{"resources" => [%{"amount" => 5}], "tick" => 1}},
             %{"state" => %{"resources" => [%{"amount" => 4}], "tick" => 1}}
           ]
  end

  test "KC3 serializes nested arrays, decimals and escaped strings without truncation" do
    path = Path.join(System.tmp_dir!(), "kc3rts-wire-#{System.unique_integer([:positive])}.kc3")
    wire = Path.expand("../../../../kc3/wire.kc3", __DIR__)

    File.write!(path, """
    load!(#{inspect(wire)})
    puts(RTSWire.encode(%{"rows" => [[(F64) 22.125, (F64) -0.5], []],
                         "text" => "quote: \\" and newline: \\n",
                         "empty" => void, "accepted" => false}))
    exit(0)
    """)

    on_exit(fn -> File.rm(path) end)
    assert {output, 0} = System.cmd(System.fetch_env!("KC3RTS_KC3S"), ["--load", path])

    assert Jason.decode!(output) == %{
             "rows" => [[22.125, -0.5], []],
             "text" => "quote: \" and newline: \n",
             "empty" => nil,
             "accepted" => false
           }

    assert length(String.split(String.trim(output), "\n")) == 1
  end

  @tag timeout: 180_000
  test "KC3 generates every resource and the enemy exactly like the opening map fixtures" do
    fixture =
      Path.expand("../../../../fixtures/maps_v1.json", __DIR__)
      |> File.read!()
      |> Jason.decode!()

    for %{"input_seed" => seed, "state" => expected} <- fixture["maps"] do
      {:ok, worker} = KC3Worker.start_link(binary: System.fetch_env!("KC3RTS_KC3S"))
      on_exit(fn -> stop_if_running(worker) end)

      assert {:ok, %{"accepted" => true, "revision" => 1, "state" => state}} =
               KC3Worker.request(worker, request(1, "new_match", 0) |> Map.put("seed", seed))

      assert Map.take(state, ["seed", "map_radius", "resources"])
             |> Map.put("enemy", Enum.find(state["buildings"], &(&1["id"] == 2))) == expected

      legacy = World.new(seed: seed) |> ParityFixture.canonical()
      assert canonical(state) == legacy

      assert {:ok, %{"state" => ^state, "revision" => 1}} =
               KC3Worker.request(worker, request(2, "snapshot", 1))

      GenServer.stop(worker)
    end
  end

  test "KC3 rejects construction over each resource kind and the enemy without spending" do
    {:ok, worker} = KC3Worker.start_link(binary: System.fetch_env!("KC3RTS_KC3S"))
    on_exit(fn -> stop_if_running(worker) end)

    assert {:ok, %{"state" => opening}} =
             KC3Worker.request(worker, request(1, "new_match", 0) |> Map.put("seed", 91))

    resources =
      Enum.map(["wood", "stone", "gold"], fn kind ->
        Enum.find(opening["resources"], &(&1["kind"] == kind))
      end)

    for {point, index} <-
          Enum.with_index([Enum.find(opening["buildings"], &(&1["id"] == 2)) | resources], 2) do
      build = %{
        "type" => "build",
        "villager_ids" => [1],
        "x" => point["x"],
        "z" => point["z"]
      }

      assert {:ok,
              %{
                "accepted" => false,
                "reason" => "invalid_location",
                "revision" => 1,
                "state" => ^opening
              }} = KC3Worker.request(worker, command_request(index, 1, build))
    end
  end

  test "KC3 retains a match, applies its recruitment cost, rejects commands, and advances ticks" do
    {:ok, worker} = KC3Worker.start_link(binary: System.fetch_env!("KC3RTS_KC3S"))
    on_exit(fn -> stop_if_running(worker) end)

    assert {:ok, %{"accepted" => true, "revision" => 1, "state" => opening}} =
             KC3Worker.request(worker, request(1, "new_match", 0) |> Map.put("seed", 1234))

    assert opening["stockpile"]["wood"] == 30
    assert opening["stockpile"]["gold"] == 20
    assert length(opening["villagers"]) == 3

    assert {:error, :invalid_request} =
             KC3Worker.request(worker, request(8, "new_match", 0) |> Map.put("seed", 0))

    recruit = %{"type" => "spawn_villager", "building_id" => 1}

    assert {:ok, %{"accepted" => true, "revision" => 2, "state" => recruited}} =
             KC3Worker.request(
               worker,
               request(2, "command", 1) |> Map.merge(%{"actor_slot" => 1, "command" => recruit})
             )

    assert {recruited["stockpile"]["wood"], recruited["stockpile"]["gold"],
            length(recruited["villagers"])} == {25, 15, 4}

    assert {:error, :oversized_request} =
             KC3Worker.request(
               worker,
               request(9, "tick", 2) |> Map.put("padding", String.duplicate("x", 4_100))
             )

    assert {:ok, %{"accepted" => false, "reason" => "invalid_command", "revision" => 2}} =
             KC3Worker.request(
               worker,
               request(3, "command", 2) |> Map.merge(%{"actor_slot" => 2, "command" => recruit})
             )

    assert {:ok, %{"accepted" => false, "reason" => "stale_revision", "revision" => 2}} =
             KC3Worker.request(worker, request(4, "tick", 1))

    assert {:ok, %{"accepted" => true, "revision" => 3, "state" => %{"tick" => 1}}} =
             KC3Worker.request(worker, request(5, "tick", 2))

    assert {:ok, %{"accepted" => true, "revision" => 4, "state" => %{"tick" => 2}}} =
             KC3Worker.request(worker, request(6, "tick", 3))

    assert {:ok, %{"accepted" => true, "revision" => 4, "state" => snapshot}} =
             KC3Worker.request(worker, request(7, "snapshot", 4))

    assert {snapshot["stockpile"]["wood"], snapshot["stockpile"]["gold"],
            length(snapshot["villagers"]), snapshot["tick"]} ==
             {25, 15, 4, 2}
  end

  test "a slow or failed worker ends the match instead of falling back to Elixir" do
    slow_binary =
      Path.join(System.tmp_dir!(), "kc3rts-slow-worker-#{System.unique_integer([:positive])}.sh")

    File.write!(slow_binary, "#!/bin/sh\nread request\nsleep 1\n")
    File.chmod!(slow_binary, 0o700)
    on_exit(fn -> File.rm(slow_binary) end)

    {:ok, slow} = KC3Worker.start_link(binary: slow_binary)

    assert {:error, :timeout} =
             KC3Worker.request(slow, request(1, "new_match", 0) |> Map.put("seed", 1), 10)

    monitor = Process.monitor(slow)
    assert_receive {:DOWN, ^monitor, :process, ^slow, :normal}, 1_000

    {:ok, failed} = KC3Worker.start_link(binary: System.find_executable("false"))
    failed_monitor = Process.monitor(failed)

    assert {:error, :worker_exited} =
             KC3Worker.request(failed, request(1, "new_match", 0) |> Map.put("seed", 1))

    assert_receive {:DOWN, ^failed_monitor, :process, ^failed, :normal}, 1_000

    {:ok, restarted} = KC3Worker.start_link(binary: System.fetch_env!("KC3RTS_KC3S"))
    on_exit(fn -> stop_if_running(restarted) end)

    assert {:ok, %{"accepted" => true, "revision" => 1}} =
             KC3Worker.request(restarted, request(1, "new_match", 0) |> Map.put("seed", 1))
  end

  @tag timeout: 180_000
  test "construction requires a present builder, can stop and resume, and enables recruitment" do
    {:ok, worker} = KC3Worker.start_link(binary: System.fetch_env!("KC3RTS_KC3S"))
    on_exit(fn -> stop_if_running(worker) end)

    assert {:ok, %{"accepted" => true, "state" => opening}} =
             KC3Worker.request(worker, request(1, "new_match", 0) |> Map.put("seed", 91))

    assert opening["stockpile"]["stone"] == 15
    build = %{"type" => "build", "villager_ids" => [1], "x" => 22.125, "z" => -22.5}

    assert {:ok,
            %{
              "accepted" => false,
              "reason" => "invalid_location",
              "revision" => 1,
              "state" => ^opening
            }} =
             KC3Worker.request(worker, command_request(2, 1, %{build | "x" => 0, "z" => 0}))

    assert {:ok, %{"accepted" => false, "reason" => "invalid_selection", "state" => ^opening}} =
             KC3Worker.request(
               worker,
               command_request(3, 1, %{build | "villager_ids" => [1, 99]})
             )

    assert {:ok, %{"accepted" => false, "reason" => "invalid_building"}} =
             KC3Worker.request(
               worker,
               command_request(4, 1, %{"type" => "spawn_villager", "building_id" => 3})
             )

    assert {:ok, %{"accepted" => true, "revision" => 2, "state" => reserved}} =
             KC3Worker.request(worker, command_request(5, 1, build))

    site = Enum.find(reserved["buildings"], &(&1["id"] == 3))

    assert {reserved["stockpile"]["wood"], reserved["stockpile"]["stone"], site["progress"]} ==
             {5, 0, 0}

    assert {site["x"], site["z"]} == {22.125, -22.5}

    stop = %{"type" => "stop", "villager_ids" => [1]}

    assert {:ok, %{"accepted" => true, "revision" => 3}} =
             KC3Worker.request(worker, command_request(6, 2, stop))

    assert {:ok, %{"state" => stopped, "revision" => 4}} =
             KC3Worker.request(worker, request(7, "tick", 3))

    assert Enum.find(stopped["buildings"], &(&1["id"] == 3))["progress"] == 0

    resume = %{
      "type" => "order",
      "villager_ids" => [1],
      "order" => %{"kind" => "build", "id" => 3}
    }

    assert {:ok, %{"accepted" => true, "revision" => 5}} =
             KC3Worker.request(worker, command_request(8, 4, resume))

    world = World.new(seed: 91)

    {:ok, world} =
      World.command(world, %{type: :build, villager_ids: [1], x: 22.125, z: -22.5})

    # The stopped tick advanced the clock, but no builder moved or worked.
    world = %{world | tick: 1}

    Enum.reduce(1..180, world, fn tick, previous ->
      expected = World.step(previous)

      assert {:ok, %{"accepted" => true, "revision" => revision, "state" => current}} =
               KC3Worker.request(worker, request(8 + tick, "tick", 4 + tick))

      assert revision == tick + 5

      if tick in [1, 60, 100, 180],
        do: assert(canonical(current) == ParityFixture.canonical(expected))

      expected
    end)

    assert {:ok, %{"accepted" => true, "revision" => 186, "state" => recruited}} =
             KC3Worker.request(
               worker,
               command_request(189, 185, %{"type" => "spawn_villager", "building_id" => 3})
             )

    assert {recruited["stockpile"]["wood"], recruited["stockpile"]["gold"],
            length(recruited["villagers"])} == {0, 15, 4}

    assert {:ok, %{"accepted" => false, "reason" => "insufficient_resources", "revision" => 186}} =
             KC3Worker.request(
               worker,
               command_request(190, 186, %{"type" => "spawn_villager", "building_id" => 1})
             )
  end

  test "the Elixir port rejects malformed requests before KC3 receives them" do
    {:ok, worker} = KC3Worker.start_link(binary: System.fetch_env!("KC3RTS_KC3S"))
    on_exit(fn -> stop_if_running(worker) end)

    assert {:error, :invalid_request} = KC3Worker.request(worker, %{})

    assert {:error, :invalid_request} =
             KC3Worker.request(
               worker,
               request(1, "new_match", 0)
               |> Map.put("seed", 91)
               |> Map.put("ruleset_version", 2)
             )

    assert {:error, :invalid_request} =
             KC3Worker.request(worker, request(1, "new_match", 0) |> Map.put("seed", -1))

    assert {:error, :invalid_request} =
             KC3Worker.request(worker, request(1, "tick", 0) |> Map.put("match_id", "bad/id"))

    assert {:error, :invalid_request} =
             KC3Worker.request(worker, request(1, "tick", 0) |> Map.put("match_id", <<255>>))

    assert {:error, :invalid_request} =
             KC3Worker.request(worker, request(1, "tick", 0) |> Map.put("padding", self()))

    assert {:error, :invalid_request} =
             KC3Worker.request(
               worker,
               command_request(1, 0, %{
                 "type" => "build",
                 "villager_ids" => [1],
                 "x" => "far",
                 "z" => 0
               })
             )

    assert {:error, :invalid_timeout} = KC3Worker.request(worker, request(1, "tick", 0), 0)

    for command <- [
          %{"type" => "order", "villager_ids" => [1], "order" => %{"kind" => "move", "id" => 1}},
          %{
            "type" => "order",
            "villager_ids" => [1.5],
            "order" => %{"kind" => "gather", "id" => 15}
          },
          %{"type" => "stop", "villager_ids" => Enum.to_list(1..101)},
          %{"type" => "build", "building_id" => 1},
          %{"type" => "stop", "villager_ids" => "all"}
        ] do
      assert {:error, :invalid_request} =
               KC3Worker.request(worker, command_request(1, 0, command))
    end

    assert {:ok, %{"accepted" => true, "revision" => 1}} =
             KC3Worker.request(worker, request(2, "new_match", 0) |> Map.put("seed", 91))
  end

  @tag timeout: 180_000
  test "persistent gathering updates resource JSON and delivery, while rejected intents preserve state" do
    {:ok, worker} = KC3Worker.start_link(binary: System.fetch_env!("KC3RTS_KC3S"))
    on_exit(fn -> stop_if_running(worker) end)

    assert {:ok, %{"accepted" => false, "reason" => "unknown_match", "revision" => 0}} =
             KC3Worker.request(worker, request(1, "tick", 0))

    assert {:ok, %{"state" => opening}} =
             KC3Worker.request(worker, request(2, "new_match", 0) |> Map.put("seed", 91))

    assert {:ok, %{"accepted" => false, "reason" => "match_exists", "state" => ^opening}} =
             KC3Worker.request(worker, request(3, "new_match", 0) |> Map.put("seed", 1))

    assert {:ok, %{"accepted" => false, "reason" => "unknown_match", "state" => ^opening}} =
             KC3Worker.request(
               worker,
               request(4, "tick", 1) |> Map.put("match_id", "other-match")
             )

    for ids <- [[], [1, 1], [1, 999]] do
      assert {:ok, %{"accepted" => false, "reason" => "invalid_selection", "state" => ^opening}} =
               KC3Worker.request(
                 worker,
                 command_request(5, 1, %{"type" => "stop", "villager_ids" => ids})
               )
    end

    order = %{
      "type" => "order",
      "villager_ids" => [1],
      "order" => %{"kind" => "gather", "id" => 15}
    }

    assert {:ok, %{"accepted" => true, "revision" => 2}} =
             KC3Worker.request(worker, command_request(6, 1, order))

    {:ok, world} =
      World.command(World.new(seed: 91), %{
        type: :order,
        villager_ids: [1],
        order: {:gather, 15}
      })

    final =
      Enum.reduce(1..100, world, fn tick, previous ->
        expected = World.step(previous)

        assert {:ok, %{"accepted" => true, "state" => current}} =
                 KC3Worker.request(worker, request(6 + tick, "tick", 1 + tick))

        if rem(tick, 10) == 0,
          do: assert(canonical(current) == ParityFixture.canonical(expected))

        expected
      end)

    assert final.stockpile.wood > 30
    assert Enum.find(final.resources, &(&1.id == 15)).amount < 160
  end

  test "a malformed process reply stops the rules boundary" do
    binary =
      Path.join(System.tmp_dir!(), "kc3rts-bad-worker-#{System.unique_integer([:positive])}.sh")

    File.write!(binary, "#!/bin/sh\nread request\nprintf 'broken-json\\n'\n")
    File.chmod!(binary, 0o700)
    on_exit(fn -> File.rm(binary) end)

    {:ok, worker} = KC3Worker.start_link(binary: binary)
    monitor = Process.monitor(worker)

    assert {:error, :invalid_worker_reply} =
             KC3Worker.request(worker, request(1, "new_match", 0) |> Map.put("seed", 91))

    assert_receive {:DOWN, ^monitor, :process, ^worker, :normal}, 1_000
  end

  defp canonical(state) do
    state |> Map.drop(["created", "match_id", "revision"]) |> round_numbers()
  end

  defp round_numbers(value) when is_list(value), do: Enum.map(value, &round_numbers/1)

  defp round_numbers(value) when is_map(value),
    do: Map.new(value, fn {k, v} -> {k, round_numbers(v)} end)

  defp round_numbers(value) when is_float(value), do: Float.round(value, 6)
  defp round_numbers(value), do: value

  defp request(id, operation, revision) do
    %{
      "protocol_version" => 1,
      "ruleset_version" => 4,
      "request_id" => id,
      "match_id" => "port-test",
      "expected_revision" => revision,
      "operation" => operation
    }
  end

  defp command_request(id, revision, command) do
    request(id, "command", revision)
    |> Map.merge(%{"actor_slot" => 1, "command" => command})
  end

  defp stop_if_running(worker) do
    GenServer.stop(worker)
  catch
    :exit, _reason -> :ok
  end
end
