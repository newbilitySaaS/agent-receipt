# Recover the Glimmer Colab runtime

## Before connecting

1. Check compute units in Colab's Resources panel. **Below 10 CU, stop.** If connected, choose **Runtime → Disconnect and delete runtime**. Save needed files first. Closing a tab or interrupting a cell can leave a paid VM running.
2. Select **Runtime → Change runtime type → L4 GPU**, enable **High-RAM**, save, then connect. If L4 is unavailable, stay disconnected and retry later. Decline fallback offers. Only L4 with High-RAM qualifies. Release an automatic A100 or G4 immediately. T4 is too small.
3. On every new allocation, upload the two scripts to `/content` using Colab's Files panel and run this cell first.

```python
!python3 /content/check_gpu.py
```

Proceed only on **OK**. Disconnect and delete the runtime immediately for any other verdict, including a failed probe. The check requires one L4 with ≥22,000 MiB reported total VRAM and ≥40 GiB system RAM. These are practical thresholds for a nominal 24 GB card and High-RAM VM. Check the High-RAM setting manually too.

| GPU | Approximate CU/hour |
| --- | ---: |
| L4 | 2.73 |
| A100 | 9.59 |
| T4 | 1.07 |
| G4 (RTX PRO 6000 Blackwell) | 8.90 |

L4 and A100 use the notebook's observed rates. T4 and G4 use [reported estimates on another plan](https://mcp-tool-shop-org.github.io/rnd/handbook/colab-golden-path/). Use the live Resources rate and balance. Budget at most `(balance - 10) / rate` hours including setup. At 20 CU on L4 that's about 3 h 40 min. Set a reminder earlier, recheck during setup and use, and disconnect at the reserve. The script only checks the balance you enter at launch.

## Start or recover

The Quick Tunnel makes the server publicly accessible to anyone with the URL. Keep notebook output private and disconnect when finished.

Copy the direct public HTTPS download URL for the notebook's 30B IQ4_XS GGUF. For Hugging Face use a pinned revision and `/resolve/` path. For split weights supply all files in numeric order starting with shard 00001, with distinct original filenames. Enter one URL per prompt, then a blank line.

```python
import subprocess

urls = []
while url := input("Public .gguf URL (blank to finish) ").strip():
    urls.append(url)
balance = input("Current Colab compute units remaining ").strip()
subprocess.run(["bash", "/content/bootstrap.sh", balance, *urls], check=True)
```

The script rechecks hardware and balance, caches completed downloads under `/content/glimmer`, builds llama.cpp b8500 with CUDA for L4, and starts one 262144-token slot on loopback port 8082. It uses automatic layer placement and a q4_0 KV cache to limit memory use. It waits for health on 8082, starts socat on 8081 forwarding to 8082, checks the relay, then prints the registered cloudflared URL. Use that URL plus `/v1` as the client base.

```python
!curl -fsS http://127.0.0.1:8082/health
!curl -fsS http://127.0.0.1:8081/health
```

Expect HTTP 200 and status `ok` from both. Rerun the startup cell with the same URLs after a cell interruption or service exit. Healthy processes and cached files survive within the same VM. Deleting the runtime clears the cache and invalidates the tunnel URL.

## Troubleshooting

- **Download fails** — check free disk space with `!df -h /content`, verify public download paths and rerun. Partial downloads are replaced. For a corrupt cached file, remove that file under `/content/glimmer/models` before retrying.
- **Build fails** — check `!nvcc --version` and `!cmake --version` on a fresh Colab GPU image. Rerun to resume the build.
- **503 or startup timeout** — inspect `!tail -50 /content/glimmer/server.log`. Loading may take several minutes. For CUDA OOM, free other GPU allocations, then try `%env GPU_LAYERS=20` before rerunning after server exit. More layers will run on CPU. Confirm the model supports the requested context and quantized KV cache.
- **Port busy or configuration changed** — stop the previous notebook server or relay before retrying. Check `!ss -ltnp` and the PID files under `/content/glimmer` to identify the owner. For a full reset, disconnect and delete the runtime, then repeat selection.
- **Tunnel fails** — verify both local health checks and inspect `relay.log` and `tunnel.log` in `/content/glimmer`. If cloudflared exited, rerun and use the newly printed URL. A failed bootstrap can leave local services running. Delete the runtime if pausing recovery.
