---
title: "You're Paying for a 96 GB Blackwell GPU Inside Google AI Ultra (And Almost Nobody Uses It)"
date: 2026-12-05
slug: gemini-ultra-free-96gb-gpu-local-llms
excerpt: "Google AI Ultra quietly bundles 1,000–2,000 monthly Colab compute units, 96 GB NVIDIA RTX PRO 6000 Blackwell GPUs, and 20 TB of Drive. Here's the real math—and how to run private, uncensored, and abliterated local LLMs on it for $0 extra."
tags: ['Google AI Ultra', 'Google Colab', 'Local LLM', 'Uncensored LLM', 'GPU', 'AI Engineering']
coverImage: /images/blog/ultra-gpu-hero.webp
author: Nizar Kadri
readingTime: 8
featured: true
---

![Editorial studio photograph of a brushed gunmetal RTX PRO 6000 workstation GPU with a recessed four-color Google light bar resting on honed limestone beside a Colab-amber stand and optical prism](/images/blog/ultra-gpu-hero.webp)

> **Series: Free 96 GB Cloud GPUs with Google AI Ultra**
>
> - **Part 1 (You are here):** The Hidden 96 GB Blackwell GPU & $0-Extra Quickstart
> - **Part 2:** [105 Tokens/Sec on a 180B Model: Drive-to-NVMe Speedups & Peak-Hour Survival](/blog/180b-moe-local-llm-colab-blackwell-speedups)
> - **Part 3:** [Zero-Tunnel Private AI: SSH to Localhost, Tailscale & the ComfyUI Video Bonus](/blog/private-colab-llm-ssh-tailscale-comfyui)
> - **Complete Companion Repo (Open in Colab + CLI Scripts):** [github.com/nizarkadri/colab-ultra-local-llm](https://github.com/nizarkadri/colab-ultra-local-llm)

## Most subscribers never touch the best perk in their plan

If you pay for **Google AI Ultra** (what most people still call the Gemini Ultra plan), you probably signed up for higher Gemini rate limits, Deep Research, Veo video generation, or the massive Google One storage pool.

Almost nobody opens the one tab that quietly turns that subscription into a **$10,000-class AI workstation**: **[Google Colab](https://colab.research.google.com/signup)**.

According to Google's official [Google AI Plans](https://one.google.com/about/google-ai-plans/) and [Google Colaboratory FAQ](https://research.google.com/colaboratory/faq.html), Google AI Ultra bundles—at **$0 extra beyond the subscription you're already paying**—a recurring monthly allotment of **1,000 to 2,000 Colab Compute Units**, priority access to enterprise accelerators including Google Cloud's **[G4 machine series](https://cloud.google.com/compute/docs/accelerator-optimized-machines)** (**96 GB NVIDIA RTX PRO 6000 Blackwell**, rated up to 960 BF16 TFLOPs), **H100 (80 GB)**, and **A100 (80 GB)**, **24-hour uninterrupted background execution**, and **20–30 TB of Google Drive** that mounts straight into your GPU VM.

*(Quick note from the official FAQ: free trials of Google AI plans do not include Colab compute units—the allotment activates once you are on a paid billing cycle, and you can verify your live balance anytime inside Colab under **Settings → Subscription**.)*

![Official Google One AI Plans comparison page showing Google AI Ultra 5x with 20 TB storage and 1,000 monthly Google Colab compute units, and Google AI Ultra 20x with 30 TB storage and 2,000 monthly compute units](/images/blog/google-ai-ultra-colab-plan-official.webp)

I didn't believe the hardware would actually hold up for serious local inference until I booted a Colab G4 runtime, ran `torch.cuda`, and watched this come back on screen:

```text
GPU:        NVIDIA RTX PRO 6000 Blackwell Server Edition
VRAM:       95.0 GB (Compute Capability 12.0)
CPU / RAM:  48 vCPUs  |  176.9 GB System RAM
Local Disk: 235.6 GB local NVMe scratch
Burn Rate:  11.20 compute units / hour
```

Read those numbers twice. That isn't a toy 16 GB T4 from 2019. That is **95 GB of usable Blackwell VRAM** backed by 48 CPU cores and 177 GB of system RAM—enough to run **180B-parameter MoE models at 256K context** or **27B–32B dense models in full unquantized BF16** without buying hardware, paying per-token API bills, or touching a single third-party GPU cloud.

Here is the real math behind the offering, what Google doesn't tell you about compute units vs. cloud credits, and the cleanest way to boot your first open-weight OpenAI-compatible LLM server on it in under ten minutes.

---

## The hidden math: how many hours of 96 GB GPU do you actually get?

As explained in the [official Colab Compute Units FAQ](https://research.google.com/colaboratory/faq.html), Colab does not charge a flat dollar-per-hour rate. Instead, each runtime burns **Compute Units (CCUs)** dynamically based on the accelerator tier attached. Here is the real measured burn math across every tier inside Google AI Ultra:

![Google AI Ultra Colab GPU tiers, measured burn rates, monthly hours per 1,000 to 2,000 compute units, and cloud rental cost comparison](/images/blog/ultra-gpu-economics-chart.webp)

Even Google Colab's own [signup and pricing page](https://colab.research.google.com/signup) now recommends Google AI Plans above standalone Colab Pro and Pro+ specifically for monthly compute units, priority GPU access, and uninterrupted background execution:

![Official Google Colab pricing page highlighting Recommended Google AI Plans with Premium Colab Compute, uninterrupted background execution, and priority GPU access above Pay As You Go, Colab Pro, and Colab Pro+](/images/blog/google-colab-pricing-official.webp)

For real-world context: during a heavy **2 hour 50 minute** engineering sprint where I compiled `llama.cpp` from source with CUDA, downloaded and benchmarked a 79 GB 180B MoE model, ran live coding-agent sessions, synced 211 GB of weights to Google Drive, and spun up ComfyUI, my total spend on the G4 Blackwell was **31.43 compute units**—roughly **3% of a 1,000-unit monthly balance**.

### Compare that to renting or buying

- **Renting a 96 GB Blackwell / 80 GB H100 on GPU clouds:** Typically **$2.00–$3.50/hr**. Running 90 hours a month costs **$180–$315/month** on its own—before you even pay for persistent storage for 200+ GB of model weights.
- **Buying local hardware with 96 GB VRAM:** A single RTX PRO 6000 Workstation/Server card or a 128 GB unified-memory desktop runs **$5,000–$10,000+** upfront.
- **Google AI Ultra Colab perk:** Already included in your monthly subscription, paired with **20–30 TB of Google Drive** for permanent model storage.

### One critical trap: Colab Compute Units ≠ Google Cloud GPUs

Google AI Ultra also bundles separate monthly Google Cloud / Gemini API credits (typically $40–$100/month via the Google Developer Program). Do **not** confuse the two:

- **Standard Colab runtimes** draw from your **1,000–2,000 monthly Colab Compute Units**.
- **Connecting Colab to a GCE VM or Colab Enterprise** bills hourly against **Google Cloud billing**, not your Colab compute units—and a dedicated 80–96 GB GCE GPU will chew through $100 of cloud credits in a single weekend.

Stick to native Colab runtimes for your interactive 2–6 hour coding, research, and inference bursts, and save your GCP credits for Cloud Run deployments.

---

## Why run open-weight models here instead of just using Gemini?

Fair question: if you already have Gemini Ultra, why bother self-hosting open-weight models like **Qwen3**, **DeepSeek**, **Llama**, or **Gemma** on Colab?

1. **Run abliterated and uncensored frontier models with zero false refusals.** This is the single biggest advantage you simply cannot get from any hosted commercial API. Hosted models routinely trip over harmless edge cases—security research, penetration testing, reverse engineering, dark creative fiction, clinical/legal document analysis, or aggressive HTML/DOM scraping. With **abliterated weights** (where refusal directions are orthogonally removed from activation space without destructive fine-tuning), you keep the model's full coding and reasoning IQ while eliminating nanny-filter refusals. Even better: small 7B–8B uncensored models usually feel lobotomized, whereas **96 GB of Blackwell VRAM** lets you run **frontier-scale 27B BF16 and 180B MoE abliterated models** that actually think.
2. **Zero per-token API anxiety for agentic loops.** Coding agents and long-context research sweeps easily burn millions of input tokens per afternoon. A fixed-cost 96 GB GPU running locally lets your agent read entire repositories without watching an API meter climb.
3. **Full control over system prompts, sampling, and quantization.** You pick the exact weights (standard or abliterated), exact context window (up to 256K), exact KV-cache precision, and exact tool-calling template.
4. **Private, ephemeral execution.** Bind the inference server to `127.0.0.1`, disable request logging, and nothing gets saved to third-party inference logs, moderation queues, or persisted in notebook cell outputs.
5. **One GPU, every modality.** Need an abliterated 180B MoE reasoning model for coding and research in the morning, a 27B BF16 vision model after lunch, and a 14B local video generator (Wan 2.2) at night? On 96 GB VRAM, you just swap the process.

---

## Quickstart: boot a private OpenAI-compatible LLM on Colab in 5 minutes

![Google-themed architectural 3D studio render showing a matte obsidian GPU compute blade flanked by amber-edged frosted glass notebook plates and a prismatic Google-spectrum crystal](/images/blog/google-colab-ultra-ecosystem.webp)

Before we build the full zero-tunnel SSH gateway and Drive-to-NVMe caching pipeline in Parts 2 and 3, let's get a real open-weight model serving an **OpenAI-compatible `/v1/chat/completions` API** (following the official [vLLM OpenAI-Compatible Server documentation](https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html)) on your Colab GPU right now.

> **Want to run the complete setup in one click?** Open the ready-to-run notebook straight from GitHub: **[Launch `colab_llm_server.ipynb` in Google Colab](https://colab.research.google.com/github/nizarkadri/colab-ultra-local-llm/blob/main/notebooks/colab_llm_server.ipynb)** (source: [github.com/nizarkadri/colab-ultra-local-llm](https://github.com/nizarkadri/colab-ultra-local-llm)).

### Step 1: Select the right runtime and verify VRAM

Open a new notebook in [Google Colab](https://colab.research.google.com), go to **Runtime → Change runtime type**, and pick **G4** (96 GB Blackwell), **H100** (80 GB), or **A100** (80 GB with High-RAM enabled). Turn on **Background execution** so closing your laptop lid doesn't kill the server.

Always run a hardware guard as Cell 1:

```python
import torch

assert torch.cuda.is_available(), "No GPU attached!"
name = torch.cuda.get_device_name(0)
vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
print(f"Assigned GPU: {name} | VRAM: {vram_gb:.1f} GB")

if vram_gb < 75:
    raise RuntimeError(
        f"Colab downgraded this session to {name} ({vram_gb:.1f} GB). "
        "Disconnect and delete runtime now so you don't burn compute units!"
    )
```

> **Why this guard matters:** Colab bills for **runtime allocation uptime**, not GPU utilization. If peak-hour contention silently drops you onto a 24 GB L4 and you leave it sitting open, it quietly drains your compute units even when you run zero cells.

### Step 2: Pick the right inference engine for your GPU

Two engines cover 99% of open-weight workloads on Colab:

- **`llama-server` (from `llama.cpp`)** — Best when you want **GGUF quantizations** of giant models (70B–180B MoE) with quantized KV cache (`q8_0`) and Flash Attention (`-fa on`) so they fit comfortably in 96 GB with massive context windows.
- **`vLLM`** — Best when you want **full BF16 / FP8** serving of dense models (like a 27B–32B Qwen3 or Gemma model) on an 80 GB H100/A100 or 96 GB G4 with native OpenAI tool calling and batched throughput.

Here is the fastest path to get a 27B–32B open-weight model running in full BF16 with `vLLM` (no compiling required):

```bash
!pip install -q vllm huggingface_hub
```

Generate a random per-session API key and launch `vLLM` bound **strictly to localhost (`127.0.0.1`)** with request logging disabled so your prompts never touch disk or notebook logs:

```python
import secrets, subprocess, time, urllib.request

API_KEY = f"sk-colab-{secrets.token_urlsafe(16)}"
MODEL_ID = "Qwen/Qwen3-32B"  # Swap for any standard or abliterated/uncensored HF model that fits your VRAM

cmd = [
    "python3", "-m", "vllm.entrypoints.openai.api_server",
    "--model", MODEL_ID,
    "--host", "127.0.0.1",
    "--port", "8000",
    "--api-key", API_KEY,
    "--dtype", "bfloat16",
    "--max-model-len", "65536",
    "--enable-auto-tool-choice",
    "--tool-call-parser", "hermes",
    "--disable-log-requests",
]

server = subprocess.Popen(cmd, stdout=open("/tmp/vllm.log", "w"), stderr=subprocess.STDOUT)
print("Booting vLLM... API Key:", API_KEY)
```

### Step 3: Smoke-test the OpenAI-compatible endpoint

Once `/tmp/vllm.log` reports `Uvicorn running on http://127.0.0.1:8000`, verify it locally inside Colab:

```python
import json, urllib.request

req = urllib.request.Request(
    "http://127.0.0.1:8000/v1/chat/completions",
    headers={
        "Authorization": f"Bearer {API_KEY}",
        "Content-Type": "application/json",
    },
    data=json.dumps({
        "model": MODEL_ID,
        "messages": [{"role": "user", "content": "Explain KV cache quantization in 2 sentences."}],
        "max_tokens": 128,
    }).encode(),
)

with urllib.request.urlopen(req) as resp:
    data = json.loads(resp.read())
    print(data["choices"][0]["message"]["content"])
```

Just like that, you have a frontier open-weight model serving at local-datacenter speeds on hardware you were already paying for.

---

## Where the naive setup breaks (and what we fix next)

Running a 32B model in a notebook cell once is the easy part. The moment you try to use this every day as your real coding and research backend, three walls hit you immediately:

1. **Cold-start pain:** Re-downloading a 60–80 GB model from Hugging Face (and recompiling `llama.cpp` for CUDA) every time Colab recycles your runtime eats 10+ minutes of every session.
2. **Peak-hour contention:** Sometimes G4, H100, and A100 80 GB pools all fill up at once—and Colab's CLI has sneaky flags (`--high-mem`) that fail silently or reject accelerators if you get them wrong.
3. **Connecting from your real laptop safely:** Almost every Colab tutorial tells you to expose port `8000` through `ngrok` or `Pinggy`. If you're feeding proprietary code or unpublished research into your LLM, terminating TLS on a third-party tunnel server defeats the entire point of self-hosting.

In **Part 2**, I'll show you the exact **two-stage 20 TB Drive → 235 GB NVMe caching architecture** that let me load a **79 GB 180B MoE model into Colab's 96 GB Blackwell in 5 seconds flat**, hit **922 tok/s prefill and 105 tok/s decode at 256K context**, and survive peak-hour GPU contention without wasting compute units.

**Continue reading:** [Part 2 — 105 Tokens/Sec on a 180B Model: Running Giant Open-Weight LLMs on Colab's 96 GB Blackwell GPU →](/blog/180b-moe-local-llm-colab-blackwell-speedups)

---

## Official Documentation & References

- [Companion Public Repository (`nizarkadri/colab-ultra-local-llm`)](https://github.com/nizarkadri/colab-ultra-local-llm) — Complete one-click Colab notebooks (`colab_llm_server.ipynb`, `stage_models_cpu.ipynb`), GPU provisioner, and encrypted SSH tunnel scripts.
- [Google AI Plans (Google One)](https://one.google.com/about/google-ai-plans/) — Official subscription tiers, storage pools, and bundled AI perks.
- [Google Colab Pricing & Compute Units](https://colab.research.google.com/signup) — Official Colab Pro / Pro+ / Pay-As-You-Go tiers and compute unit portal.
- [Google Colaboratory Official FAQ](https://research.google.com/colaboratory/faq.html) — Compute unit billing rules, background execution limits (up to 24h), and trial exclusions.
- [Google Cloud Accelerator-Optimized Machines](https://cloud.google.com/compute/docs/accelerator-optimized-machines) — Official hardware specs for the G4 (NVIDIA RTX PRO 6000 Blackwell 96 GB), A3 (H100), and A2 (A100) machine families.
- [vLLM OpenAI-Compatible Server Docs](https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html) — Official reference for serving open-weight models behind `/v1/chat/completions`.
