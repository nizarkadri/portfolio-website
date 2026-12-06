---
title: "Zero-Tunnel Private AI: Wire Colab's 96 GB GPU Straight to Localhost (SSH, Tailscale & ComfyUI Bonus)"
date: 2026-12-03
slug: private-colab-llm-ssh-tailscale-comfyui
excerpt: "Stop piping private code through ngrok. How to bridge Google Colab's 96 GB GPU straight to localhost:8000 over encrypted SSH + Tailscale, connect coding agents, and flip it into a Wan 2.2 video studio."
tags: ['Local LLM', 'Google Colab', 'SSH', 'Tailscale', 'ComfyUI']
coverImage: /images/blog/private-ssh-gpu-bridge.webp
author: Nizar Kadri
readingTime: 9
featured: false
---

![Minimalist 3D studio render connecting a sleek laptop to a matte obsidian cloud GPU monolith via a braided translucent cobalt-blue encrypted glass conduit passing through a crystal prism](/images/blog/private-ssh-gpu-bridge.webp)

> **Series: Free 96 GB Cloud GPUs with Google AI Ultra**
>
> - **Part 1:** [You're Paying for a 96 GB Blackwell GPU Inside Google AI Ultra](/blog/gemini-ultra-free-96gb-gpu-local-llms)
> - **Part 2:** [105 Tokens/Sec on a 180B Model: Drive-to-NVMe Speedups & Peak-Hour Survival](/blog/180b-moe-local-llm-colab-blackwell-speedups)
> - **Part 3 (You are here):** Zero-Tunnel Private AI: SSH to Localhost, Tailscale & the ComfyUI Video Bonus
> - **Complete Companion Repo (Open in Colab + CLI Scripts):** [github.com/nizarkadri/colab-ultra-local-llm](https://github.com/nizarkadri/colab-ultra-local-llm)

## Stop piping your private codebase through `ngrok`

Almost every "run a local LLM on Google Colab" tutorial ends with the same five-line shortcut:

*"Now install `ngrok`, `Pinggy`, or `cloudflared`, expose port `8000` to the public internet, and paste that random HTTPS URL into your IDE!"*

Stop and think about what that actually does. Half the reason to self-host an **abliterated or uncensored open-weight model** on your own 96 GB GPU is total privacy and zero outside gatekeeping—whether you're auditing security-sensitive codebases, researching sensitive topics, or iterating on unpublished drafts. The moment you point your client at a third-party HTTP tunnel, **every single prompt terminates TLS on someone else's relay server** and sits behind a publicly routable URL.

You do not need a single public URL to turn Colab's 96 GB Blackwell GPU into your personal `http://127.0.0.1:8000/v1` API.

Using the official **[`google-colab-cli`](https://github.com/googlecolab/google-colab-cli)**'s native SSH proxy mode—optionally paired with **[Tailscale Serve](https://tailscale.com/kb/1312/serve)** across your own devices—you get an **end-to-end encrypted SSH port forward** directly from Colab's loopback interface to your machine's `localhost`.

![Google-styled architecture diagram contrasting insecure third-party public HTTP tunnels against end-to-end encrypted google-colab-cli SSH ProxyCommand and Tailscale WireGuard routing ports 8000 and 8188](/images/blog/zero-tunnel-architecture-chart.webp)

No public HTTPS endpoint. No third-party TLS termination. No prompts logged to notebook outputs. Here is the exact setup, plus the **six real production gotchas** I hit so you don't lose an afternoon debugging them.

---

## Step 1: Install `google-colab-cli` and configure SSH Proxy Mode

Install the CLI (works cleanly on macOS, Linux, and Windows WSL2):

```bash
uv tool install google-colab-cli
which colab   # Note the absolute path, e.g. /home/you/.local/bin/colab
```

Generate a dedicated Ed25519 SSH key if you don't already have one:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/colab_ed25519 -N ""
```

Now add a clean host block to `~/.ssh/config`. Pay close attention to **`User root`** and the **absolute path** to your `.pub` key—both are mandatory:

```ssh-config
Host colab-llm
    User root
    IdentityFile ~/.ssh/colab_ed25519
    ProxyCommand /home/you/.local/bin/colab --auth=adc ssh --proxy-mode -s llm-host -i /home/you/.ssh/colab_ed25519.pub
    StrictHostKeyChecking no
    UserKnownHostsFile /dev/null
    ServerAliveInterval 30
    ServerAliveCountMax 3
```

Now forward Colab's `127.0.0.1:8000` straight to your local machine:

```bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:8000:127.0.0.1:8000 colab-llm
```

Test it from any terminal on your machine (and on Windows, WSL2 automatically bridges `127.0.0.1:8000` straight to native Windows apps too!):

```bash
curl -H "Authorization: Bearer $COLAB_API_KEY" http://127.0.0.1:8000/v1/models
```

---

## Step 2: Share it privately across all your devices with Tailscale (optional)

If you keep an always-on machine at home (in my case, an Intel MacBook Pro kept awake on AC power with `caffeinate -dimsu`), you can turn that single SSH tunnel into a private WireGuard hub for every laptop and phone you own:

```bash
# Expose localhost:8000 strictly to your private Tailscale network over HTTPS
tailscale serve --bg 8000
```

Every device on your tailnet can now hit `https://<your-hub>.<your-tailnet>.ts.net/v1` with your session API key—still 100% invisible to the public internet.

---

## Step 3: Plug it straight into your coding agent

Because `llama-server` and `vLLM` expose a clean OpenAI-compatible API at `http://127.0.0.1:8000/v1`, any modern IDE or agent harness (Cursor, Cline, OpenCode, or my daily driver **Pi**, which I wrote about in [Building AI Agent Workflows with Pi](/blog/building-ai-agent-workflows-pi)) connects in 10 seconds:

```json
{
  "provider": "openai-compatible",
  "baseUrl": "http://127.0.0.1:8000/v1",
  "apiKey": "sk-colab-your-persisted-key",
  "model": "qwen3-local",
  "contextWindow": 262144
}
```

With the `180B MoE` running at `105 tok/s` decode and `262,144` context from [Part 2](/blog/180b-moe-local-llm-colab-blackwell-speedups), multi-file refactors and tool calls feel indistinguishable from a top-tier hosted API—except every token stays inside your private SSH pipe.

---

## Six real production gotchas (that will save you hours)

Every one of these bit me during real multi-hour sessions. Fix them upfront:

1. **`Permission denied (publickey)` on `colab ssh`:** Colab's remote SSH user is always **`root`** (not your local username), and `ProxyCommand` requires an **absolute path** to your `.pub` file (no `~` expansion inside some SSH builds). Put `User root` and `/home/you/.ssh/colab_ed25519.pub` explicitly in `~/.ssh/config`.
2. **Headless WSL2 OAuth keyring failure:** Standard `colab login` tries to store OAuth tokens in a D-Bus OS keyring that headless WSL2 doesn't have (`Could not save the OAuth token to the OS keyring`). **Fix:** Authenticate via Google Cloud [Application Default Credentials (ADC)](https://cloud.google.com/docs/authentication/application-default-credentials) using [`gcloud auth application-default login`](https://cloud.google.com/sdk/gcloud/reference/auth/application-default/login) and pass `--auth=adc` to `colab`.
3. **Multi-account `gcloud` clobbering your Ultra balance:** If you switch `gcloud` accounts for client work, `colab --auth=adc` suddenly sees `0.00` compute units. **Fix:** Pin Colab's credentials into an isolated directory (`CLOUDSDK_CONFIG=~/.config/gcloud-colab gcloud auth application-default login`) and export `CLOUDSDK_CONFIG=~/.config/gcloud-colab` inside your launcher and `ProxyCommand`.
4. **The single-tunnel `429` rate limit:** `google-colab-cli` only permits **one active `colab ssh` tunnel per runtime**. Opening a second `ssh` window returns HTTP `429`. **Fix:** Multiplex all your ports through a **single** SSH command:
   ```bash
   ssh -N -o ExitOnForwardFailure=yes \
     -L 127.0.0.1:8000:127.0.0.1:8000 \
     -L 127.0.0.1:8188:127.0.0.1:8188 \
     colab-llm
   ```
5. **Re-updating your IDE API key every session:** Save one random API key in `/content/drive/MyDrive/llm_models/.api_key` (`chmod 600`) and mirror it in `~/.config/colab-llm/api_key` locally (never in Git!). Your server reads the same key automatically on every boot so your IDE config never breaks.
6. **Automate the whole lifecycle cleanly:** Everything in this series—the Colab notebooks, the VRAM-guarded provisioner (`scripts/provision_gpu.py`), and the auto-reconnecting multiplexed SSH helper (`scripts/tunnel.sh --setup`)—is ready to clone and run from **[github.com/nizarkadri/colab-ultra-local-llm](https://github.com/nizarkadri/colab-ultra-local-llm)**.

---

## Bonus Act: Flipping the exact same 96 GB GPU into a ComfyUI + Wan 2.2 video studio

![Google-themed architectural 3D render showing a matte obsidian Blackwell GPU monolith projecting five floating frosted-glass cinema frames with cobalt blue, amber gold, and emerald light refractions](/images/blog/google-blackwell-comfyui-studio.webp)

Here is the moment this setup really blew my mind.

After a couple hours of coding on the 180B LLM, I wanted to test **Wan 2.2 14B** image-to-video and character animation locally—workloads that choke consumer 16–24 GB GPUs.

Because everything lives on the same 96 GB Blackwell runtime with 20 TB of Drive attached, switching hats took **one command**:

1. **Free all 95 GB VRAM instantly:** `fuser -k 8000/tcp` drops VRAM usage from `59,251 MiB` straight down to **`3 MiB / 97,887 MiB`**.
2. **Stage the Wan 2.2 stack into Google Drive (once):** I cached all 12 files (**`131.97 GB`** total—I2V High/Low Noise 14B FP16, Animate 14B BF16, UMT5-XXL text encoder, Wan 2.1 VAE, and 4-step LightX2V LoRAs) straight into `MyDrive/video_models/wan2.2/` while the LLM was still serving in the background!
3. **Install ComfyUI without breaking Colab's CUDA 13 PyTorch:** Colab's G4 ships with a tuned `torch+cu130` build for Blackwell. Do **not** let `pip install -r requirements.txt` overwrite it—and watch out for a subtle pip trap: filtering out lines starting with `torch` accidentally skips **`torchsde`** (which ComfyUI needs!). Filter only exact `torch`, `torchvision`, and `torchaudio` pins instead.
4. **Symlink overflow models & save renders straight to Drive:** Sync the core `~101 GB` I2V + Animate weights to local NVMe (keeping ~50 GB disk headroom), symlink secondary weights from Drive, and point `--output-directory /content/drive/MyDrive/video_outputs` so every generated clip lands directly in your Google Drive even after the session ends.
5. **Open `http://127.0.0.1:8188` in your local browser** through the exact same multiplexed SSH tunnel!

---

## The takeaway

If you are already paying for **Google AI Ultra**, stop letting 1,000–2,000 monthly Colab compute units and 20 TB of Drive sit idle while you pay third-party inference APIs or dream about a $10,000 local GPU rig.

Put all three pieces together and you have something rare:

- **Part 1:** A **96 GB Blackwell GPU** (`11.20 units/hr`) + **20 TB Drive** already paid for inside your subscription—unlocking frontier-size **abliterated & uncensored models** with zero false refusals.
- **Part 2:** **105 tok/s** on a **180B MoE model at 256K context**, loaded from a two-stage Drive → NVMe cache in **under 6 seconds**.
- **Part 3:** An **end-to-end encrypted `localhost:8000` & `localhost:8188` bridge** over SSH + Tailscale that powers both your private coding agents and local 14B video generation—with zero public tunnels, zero prompt logging, and zero extra cloud bills.

Just remember one golden rule before you close your laptop: **stop your Colab session when you're done** (`Usage rate: 0.00/hr`), and those monthly compute units will carry you all month long.

---

## Official Documentation & References

- [Companion Public Repository (`nizarkadri/colab-ultra-local-llm`)](https://github.com/nizarkadri/colab-ultra-local-llm) — Complete runnable Colab notebooks, `scripts/provision_gpu.py`, `scripts/tunnel.sh`, and `docs/ssh_and_tailscale.md`.
- [Official Google Colab CLI (`googlecolab/google-colab-cli`)](https://github.com/googlecolab/google-colab-cli) — Official CLI for provisioning runtimes, remote `exec`, and `colab ssh --proxy-mode`.
- [Google Cloud Application Default Credentials (ADC)](https://cloud.google.com/docs/authentication/application-default-credentials) — Official guide on how Google Cloud tools locate and isolate local ADC credentials.
- [`gcloud auth application-default login` Reference](https://cloud.google.com/sdk/gcloud/reference/auth/application-default/login) — Official CLI reference for headless / WSL2 authentication without a desktop keyring.
- [Google Colaboratory Official FAQ](https://research.google.com/colaboratory/faq.html) — Official documentation on background execution, session lifecycles, and compute units.
- [Tailscale Serve Documentation](https://tailscale.com/kb/1312/serve) — Sharing local ports privately over WireGuard HTTPS across your own tailnet devices.
