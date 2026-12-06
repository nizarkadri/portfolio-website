---
title: "105 Tokens/Sec on a 180B Model: Running Giant Open-Weight LLMs on Colab's 96 GB Blackwell GPU"
date: 2026-12-04
slug: 180b-moe-local-llm-colab-blackwell-speedups
excerpt: "Real measured benchmarks from running a 79 GB 180B MoE model at 256K context on Google Colab's RTX PRO 6000—plus two-stage Drive-to-NVMe caching, 5-second cold loads, and surviving peak-hour GPU contention."
tags: ['Local LLM', 'Google Colab', 'Blackwell GPU', 'llama.cpp', 'Benchmarks']
coverImage: /images/blog/blackwell-180b-speedups.webp
author: Nizar Kadri
readingTime: 9
featured: false
---

![Minimalist 3D studio render showing frosted glass cold-storage vaults streaming cobalt-blue light packets through an NVMe blade into a matte obsidian Blackwell GPU core](/images/blog/blackwell-180b-speedups.webp)

> **Series: Free 96 GB Cloud GPUs with Google AI Ultra**
>
> - **Part 1:** [You're Paying for a 96 GB Blackwell GPU Inside Google AI Ultra](/blog/gemini-ultra-free-96gb-gpu-local-llms)
> - **Part 2 (You are here):** 105 Tokens/Sec on a 180B Model: Drive-to-NVMe Speedups & Peak-Hour Survival
> - **Part 3:** [Zero-Tunnel Private AI: SSH to Localhost, Tailscale & the ComfyUI Video Bonus](/blog/private-colab-llm-ssh-tailscale-comfyui)
> - **Complete Companion Repo (Open in Colab + CLI Scripts):** [github.com/nizarkadri/colab-ultra-local-llm](https://github.com/nizarkadri/colab-ultra-local-llm)

## Everyone says 180B-class models need a $15,000 rig

Ask any local-LLM forum what it takes to run a 180B-parameter Mixture-of-Experts model with a **256K context window** at interactive coding speed, and you'll get two answers: rent dual H100s by the hour, or buy a maxed-out Mac Studio.

Yet sitting inside the **Google AI Ultra** subscription we broke down in [Part 1](/blog/gemini-ultra-free-96gb-gpu-local-llms) is a single **NVIDIA RTX PRO 6000 Blackwell (95.0 GB usable VRAM)**—the exact `g4-standard-48` class accelerator documented in [Google Cloud's G4 machine series](https://cloud.google.com/compute/docs/accelerator-optimized-machines)—backed by `235.6 GB` of local NVMe scratch and `20 TB` of Google Drive attached.

![Official Google Cloud documentation for G4 machine types powered by NVIDIA RTX PRO 6000 Blackwell Server Edition showing g4-standard-48 with 48 vCPUs, 180 GB RAM, and 96 GB GDDR7 GPU memory](/images/blog/google-cloud-g4-rtx-pro-6000-docs.webp)

I put it to the test with a real **78.95 GB abliterated 180B MoE GGUF** (two model shards + a `0.85 GB` BF16 vision projector) running under [`llama-server`](https://github.com/ggml-org/llama.cpp) with Flash Attention (`-fa on`) and `q8_0` quantized KV cache—giving me frontier-class reasoning, vision, and zero false refusals in one self-hosted endpoint.

Here is what actually happened when I pushed it all the way to **262,144 tokens (256K native context)**—alongside the two-stage caching architecture that makes 5-second cold loads possible:

![Measured RTX PRO 6000 Blackwell 96 GB benchmarks across 64K, 120K, and 256K context windows alongside the two-stage Google Drive to local NVMe caching pipeline](/images/blog/blackwell-benchmarks-chart.webp)

Over **100 tokens per second** on a 180B MoE model, **under 6 seconds to load into VRAM**, full multi-turn `reasoning_content` + clean tool calling verified, and **nearly 38 GiB of VRAM still sitting untouched** at 256K context.

Getting there wasn't magic—it came down to four specific systems decisions: picking the right quantization tier, never reading weights off Drive FUSE, caching the compiled CUDA binary, and designing for Colab's real-world peak-hour GPU contention.

---

## Decision 1: Quantization math for 96 GB vs. 80 GB GPUs

The easiest mistake on a 96 GB GPU is filling 94 GB with model weights and leaving zero room for the KV cache and compute buffers. Once a single layer spills to system RAM or disk, your `105 tok/s` collapses to `4 tok/s`.

Here is the exact two-tier model matrix that actually works across Colab's high-VRAM pool:

### Tier 1 — Colab G4 (96 GB Blackwell): 180B MoE at `IQ3_S` (~75–79 GB)

- **Why frontier-scale abliterated models change the game:** Anyone who has tried 7B or 8B "uncensored" models knows they often lose instruction-following and tool-calling precision. Running an **abliterated 180B MoE** on 96 GB VRAM avoids that trade-off completely: orthogonal abliteration removes refusal directions while preserving full reasoning and multi-turn tool calling.
- **Why `IQ3_S` beats `Q3_K_M` and `NVFP4` here:** An `NVFP4` build of a 180B MoE crosses ~98 GiB and forces offloading on a 96 GB card. `Q3_K_M` (~82 GB) fits, but only leaves ~14 GB of headroom. Choosing **`IQ3_S`** with importance-matrix (`imatrix`) codebook quantization brings total weights (including an `0.85 GB` vision projector) down to **`78.95 GB`**—giving you **50% more KV-cache headroom** while keeping reasoning and tool-calling quality tight.
- **Why KV-cache quantization is mandatory:** Pairing `-fa on` (Flash Attention) with `-ctk q8_0 -ctv q8_0` and `-np 1` (single parallel slot for personal use) keeps the entire **256K context window** inside just **59.3 GiB of allocated VRAM**.

### Tier 2 — Colab H100 / A100 (80 GB fallback): 27B–32B Dense in BF16 (~54 GB)

When G4 is saturated at peak hours, you want an automatic fallback that loads cleanly on **both** H100 (80 GB) and A100 (80 GB):

- **Why full `BF16` instead of `FP8`:** The NVIDIA A100 does **not** have native FP8 tensor cores. Serving an **abliterated or standard 27B dense model in pure BF16 (~54 GB)** works identically on both H100 and A100 via `vLLM`, retains native vision support, and eliminates quantization noise for strict JSON tool calling.

---

## Decision 2: The two-stage 20 TB Drive → 235 GB NVMe cache

Every Colab runtime is ephemeral—when a session ends, `/content` vanishes. You have two obvious options for an 80 GB model, and both have a catch:

1. **Stream directly from `/content/drive` (Google Drive FUSE):** Terrible idea. Drive FUSE throttles random tensor reads and turns model loading into a crawl.
2. **Download from Hugging Face every boot:** Even on Colab's fast datacenter link (where `78.95 GB` downloaded in **243.8 seconds**, ~4 minutes, using modern Xet acceleration via `HF_XET_HIGH_PERFORMANCE=1`), re-pulling 80 GB on every session wastes compute units and risks HF rate limits.

The winning pattern uses your bundled **20–30 TB Google Drive as a permanent cold vault** and Colab's **`235.6 GB` local NVMe as the hot runtime tier**:

![Google-themed 3D architectural illustration showing a tri-color Google Drive optical prism streaming data into an obsidian M.2 NVMe blade docked to a sapphire-accented Blackwell GPU heatsink](/images/blog/google-drive-nvme-cache-3d.webp)

### The `0.08 units/hr` CPU-VM caching hack

Here is a trick almost nobody thinks of: **never burn an 11.20 units/hr Blackwell GPU just to download and stage model weights into Google Drive.**

Spin up a **CPU-only Colab VM** (which costs just **`0.08 compute units/hour`**—140× cheaper than a G4!), download your 50–130 GB model checkpoints from Hugging Face onto local scratch, and `rsync` them straight into `/content/drive/MyDrive/llm_models/`.

When I staged a `55.58 GB` 27B BF16 fallback model on a CPU VM, the download took `590.8s` and `rsync` to Drive ran at **`92.85 MB/s`** (`9m 30s`)—burning **less than 0.03 compute units total**. You can run that exact stager directly in Colab via **[`stage_models_cpu.ipynb`](https://colab.research.google.com/github/nizarkadri/colab-ultra-local-llm/blob/main/notebooks/stage_models_cpu.ipynb)**.

> **Heads-up on `huggingface_hub` inside headless CLI runs:** When executing scripts via `google-colab-cli` (no browser UI), `huggingface_hub` can hang trying to query Colab's browser secret vault for `HF_TOKEN`. Pass `token=False` for public repos to skip the timeout completely. Also skip the deprecated `HF_HUB_ENABLE_HF_TRANSFER` flag—newer `huggingface_hub` versions accelerate via Xet (`HF_XET_HIGH_PERFORMANCE=1`).

---

## Decision 3: Cache the compiled `llama-server` binary (save 2+ minutes every boot)

Building `llama.cpp` with CUDA support (`-DGGML_CUDA=ON`) on Colab's 48-vCPU G4 took **`134.7 seconds`** the first time. That's fine once—annoying on every single restart.

The fix is dead simple: compile once on your target GPU architecture, tar up `/content/llama.cpp/build/bin` (**only `39.4 MB`**), and save it to Google Drive:

```bash
# One-time on a G4 Blackwell runtime
git clone --depth 1 https://github.com/ggml-org/llama.cpp /content/llama.cpp
cmake -S /content/llama.cpp -B /content/llama.cpp/build -DGGML_CUDA=ON -DLLAMA_CURL=OFF
cmake --build /content/llama.cpp/build --target llama-server -j$(nproc)

# Archive the 39.4 MB binary + shared libs into Drive
mkdir -p /content/drive/MyDrive/llm_models/.bin
tar -czf /content/drive/MyDrive/llm_models/.bin/llama_g4_bin.tar.gz -C /content/llama.cpp/build bin
```

On every future boot, unpacking that `39.4 MB` archive takes **under 2 seconds**.

### Watch out for the `LD_LIBRARY_PATH` CUDA trap

When launching the unpacked `llama-server`, **never overwrite `LD_LIBRARY_PATH`**. Overwriting it wipes `/usr/lib64-nvidia` and triggers `libcuda.so.1: cannot open shared object file`. Always **prepend** your binary path instead:

```bash
export LD_LIBRARY_PATH="/content/llama_bin:${LD_LIBRARY_PATH:-}"

/content/llama_bin/llama-server \
  -m /content/models/model-IQ3_S-00001-of-00002.gguf \
  --mmproj /content/models/mmproj-BF16.gguf \
  --host 127.0.0.1 --port 8000 \
  --api-key "$API_KEY" \
  -ngl 999 -c 262144 -np 1 \
  -fa on -ctk q8_0 -ctv q8_0 \
  --jinja \
  --reasoning-format deepseek --reasoning-preserve \
  --log-disable
```

That `--reasoning-format deepseek --reasoning-preserve` pair is gold if you use agentic coding harnesses: it keeps multi-turn `reasoning_content` intact across tool calls without polluting the visible response stream.

---

## Decision 4: Surviving Colab's peak-hour GPU contention

Let's be completely honest—this is the single reality check that most hyped-up "free GPU" posts conveniently leave out:

**Even on Google AI Ultra, G4 (96 GB), H100 (80 GB), and A100 (80 GB) are shared regional capacity pools with no guaranteed allocation SLA**—something Google states explicitly under *Resource Limits* in the [official Colaboratory FAQ](https://research.google.com/colaboratory/faq.html).

On a Sunday afternoon peak window (`~16:00 MT`), I watched G4 return *"G4 is busy"*, H100 stall on allocation, and A100 80 GB report unavailable—while Colab silently tried to hand me a **24 GB L4** or a **40 GB A100** instead.

Here are the four hard-won rules that make this rock-solid anyway (especially when provisioning via the official [`google-colab-cli`](https://github.com/googlecolab/google-colab-cli)):

1. **Contention only happens at initial boot.** Once Colab assigns your G4 or H100, that GPU stays pinned to you for your entire 6–8 hour work block (up to Ultra's 24-hour background execution ceiling). Even if your laptop's Wi-Fi drops, `llama-server` keeps running in Colab and your SSH tunnel reconnects in seconds.
2. **Never pass `--high-mem` blindly in `google-colab-cli`.**
   - `colab new --gpu A100` *without* `--high-mem` allocates an **`A100-SXM4-40GB` (`39.5 GB` VRAM)**—not 80 GB! You **must** pass `--high-mem` for A100 80 GB.
   - Passing `--high-mem` to **`G4` or `H100`**, however, causes Colab to immediately reject the request (`Backend rejected accelerator`). Only pass `--high-mem` on `A100`.
3. **Enforce an automated VRAM guard (`< 75 GB` → instant stop).** In my automated launcher, if Colab assigns a 40 GB A100 or 24 GB L4, the script detects `vram_gb < 75` within seconds and calls `colab stop` immediately—spending **`0.00` compute units** instead of silently bleeding units on a GPU that can't hold your model.
4. **Use a randomized retry loop during peak hours.** Since Colab has no native *"wait in queue without downgrading"* button, a simple `--wait` loop (`python3 scripts/provision_gpu.py --fallback --wait` in [the companion repo](https://github.com/nizarkadri/colab-ultra-local-llm)) that retries every 5–15 minutes in the background grabs a G4 cleanly the moment a slot opens.

---

## Next up: wiring this 96 GB GPU straight to `localhost:8000` (with zero ngrok)

Your 180B model now loads in 5 seconds, runs at 105 tokens/second at 256K context, and never wastes compute units on accidental downgrades.

In **Part 3**, we finish the build: replacing insecure public tunnels (`ngrok` / `Pinggy`) with an **end-to-end encrypted `google-colab-cli` SSH `ProxyCommand` + Tailscale bridge**, fixing the **6 sneaky CLI/WSL2/SSH gotchas**, connecting coding agents like **Pi** directly to `http://127.0.0.1:8000/v1`, and—as a bonus—flipping the exact same 96 GB Blackwell GPU into a **local ComfyUI + Wan 2.2 14B video studio**.

**Continue reading:** [Part 3 — Zero-Tunnel Private AI: Wire Colab's 96 GB GPU Straight to Localhost (SSH, Tailscale & ComfyUI Bonus) →](/blog/private-colab-llm-ssh-tailscale-comfyui)

---

## Official Documentation & References

- [Companion Public Repository (`nizarkadri/colab-ultra-local-llm`)](https://github.com/nizarkadri/colab-ultra-local-llm) — Includes [`colab_llm_server.ipynb`](https://colab.research.google.com/github/nizarkadri/colab-ultra-local-llm/blob/main/notebooks/colab_llm_server.ipynb), [`stage_models_cpu.ipynb`](https://colab.research.google.com/github/nizarkadri/colab-ultra-local-llm/blob/main/notebooks/stage_models_cpu.ipynb), and `scripts/provision_gpu.py`.
- [Google Cloud Accelerator-Optimized Machines](https://cloud.google.com/compute/docs/accelerator-optimized-machines) — Official architecture specs for G4 (RTX PRO 6000 Blackwell 96 GB), H100, and A100 GPUs.
- [Google Colaboratory Official FAQ](https://research.google.com/colaboratory/faq.html) — Dynamic GPU availability, compute unit consumption, and 24-hour background execution documentation.
- [Official Google Colab CLI (`googlecolab/google-colab-cli`)](https://github.com/googlecolab/google-colab-cli) — Headless CLI provisioning, runtime management, and `--gpu` / `--high-mem` flags.
- [Official `llama.cpp` Repository](https://github.com/ggml-org/llama.cpp) — CUDA build flags, `llama-server`, Flash Attention (`-fa`), and quantized KV cache options.
