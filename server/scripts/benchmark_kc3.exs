alias KC3RTS.Game.KC3Worker

seed = 12_345
sample_ticks = 50

workload =
  case System.argv() do
    [] -> "idle"
    ["--gather"] -> "three_gatherers"
    _ -> raise ArgumentError, "usage: mix run scripts/benchmark_kc3.exs [--gather]"
  end

binary = System.fetch_env!("KC3RTS_KC3S")
{start_us, {:ok, worker}} = :timer.tc(fn -> KC3Worker.start_link(binary: binary) end)

request = fn id, operation, revision ->
  %{
    "protocol_version" => 1,
    "ruleset_version" => 4,
    "request_id" => id,
    "match_id" => "benchmark",
    "expected_revision" => revision,
    "operation" => operation
  }
end

try do
  {opening_us, {:ok, %{"accepted" => true, "state" => opening}}} =
    :timer.tc(fn ->
      KC3Worker.request(worker, request.(1, "new_match", 0) |> Map.put("seed", seed))
    end)

  initial_revision =
    if workload == "three_gatherers" do
      command = %{
        "type" => "order",
        "villager_ids" => [1, 2, 3],
        "order" => %{"kind" => "gather", "id" => 15}
      }

      {:ok, %{"accepted" => true, "revision" => revision}} =
        KC3Worker.request(
          worker,
          request.(2, "command", 1)
          |> Map.merge(%{"actor_slot" => 1, "command" => command})
        )

      revision
    else
      1
    end

  timings =
    for tick <- 1..sample_ticks do
      {elapsed, {:ok, %{"accepted" => true}}} =
        :timer.tc(fn ->
          KC3Worker.request(worker, request.(tick + 2, "tick", initial_revision + tick - 1))
        end)

      elapsed
    end

  {snapshot_us, {:ok, snapshot}} =
    :timer.tc(fn ->
      KC3Worker.request(
        worker,
        request.(sample_ticks + 3, "snapshot", sample_ticks + initial_revision)
      )
    end)

  # This is a diagnostic script, so inspect the adapter's OS port directly.
  {:os_pid, pid} = worker |> :sys.get_state() |> Map.fetch!(:port) |> Port.info(:os_pid)

  rss_kib =
    case System.cmd("ps", ["-o", "rss=", "-p", Integer.to_string(pid)]) do
      {value, 0} -> value |> String.trim() |> String.to_integer()
      _ -> nil
    end

  sorted = Enum.sort(timings)

  IO.puts(
    Jason.encode!(
      %{
        seed: seed,
        workload: workload,
        sample_ticks: sample_ticks,
        ruleset_version: 4,
        elixir: System.version(),
        otp: System.otp_release(),
        port_start_us: start_us,
        new_match_round_trip_us: opening_us,
        tick_round_trip_p50_us: Enum.at(sorted, ceil(sample_ticks * 0.50) - 1),
        tick_round_trip_p95_us: Enum.at(sorted, ceil(sample_ticks * 0.95) - 1),
        snapshot_round_trip_us: snapshot_us,
        snapshot_bytes: byte_size(Jason.encode!(snapshot)),
        worker_rss_kib: rss_kib,
        resource_count: length(opening["resources"]),
        unit_count: length(snapshot["state"]["villagers"]),
        final_stockpile: snapshot["state"]["stockpile"],
        gathered_units:
          Enum.sum(
            Enum.map(snapshot["state"]["resources"], &(&1["initial_amount"] - &1["amount"]))
          )
      },
      pretty: true
    )
  )
after
  GenServer.stop(worker)
end
