# Setting up a GPU for Whisper and the language model

A GPU turns a long session's transcript and tale from hours into minutes. This guide is for two cases, which are set up
the same way and end with the same images, models and `.env` keys:

- **The server has the GPU.** Use [`infra/compose/gpu.sh`](../../infra/compose/gpu.sh) on the server.
- **A different machine has the GPU** (a gaming PC on your network, say). Use
  [`infra/compose/remote-ai/setup.sh`](../../infra/compose/remote-ai/setup.sh) on that machine, then point the server at it.

Neither is needed: without a GPU the server transcribes and summarises on its own CPU, only slower. Only NVIDIA cards are
supported for now (AMD and Intel are on the [roadmap](../../ROADMAP.md)).

```mermaid
flowchart TD
  Q{Where is the GPU?} -->|"On the server"| L["./gpu.sh<br/>docker compose up -d<br/>./gpu.sh --pull"]
  Q -->|"On another machine"| R["remote-ai/setup.sh<br/>docker compose up -d<br/>setup.sh --pull"]
  R --> S["vtt-admin settings set ai.*.kind remote<br/>(setup.sh prints the exact commands)"]
  L --> T["vtt-admin test ai --local"]
  S --> U["vtt-admin test ai --remote"]
```

## 1. What the machine needs

1. **The NVIDIA driver.** `nvidia-smi` must show your card.
2. **Docker**, and the **NVIDIA Container Toolkit** set up for CDI. Install the toolkit from
   [NVIDIA's install guide](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html),
   then publish the card to containers and check it:

   ```bash
   sudo nvidia-ctk cdi generate --output=/etc/cdi/nvidia.yaml
   nvidia-ctk cdi list        # must show nvidia.com/gpu=all
   ```

   Run the `cdi generate` command again after a driver update; a stale file is the usual cause of "no CUDA device".

3. **This repository** on that machine (the compose files build from it): `git clone` it, or copy `infra/compose/`.

## 2. Set it up

Both scripts look at the card, choose the models that suit its memory (the table below), write `.env`, and print the next
commands. `--dry-run` shows what they would do and writes nothing; `--check` tests the result afterwards.

**On the server:**

```bash
cd /opt/vtt-chat          # or wherever the install lives
./gpu.sh                  # updates .env (a marked block; the old file is kept as .env.bak) and turns on compose.gpu.yml
docker compose pull && docker compose up -d
./gpu.sh --pull           # fetches the language model now (the worker would fetch it on its first job)
./gpu.sh --check
vtt-admin settings set ai.llm.context 8192     # the number gpu.sh printed: it must match the window Ollama serves
vtt-admin test ai --local
```

**On a separate GPU machine:**

```bash
cd vtt-chat-app/infra/compose/remote-ai
./setup.sh                # writes .env (AI_BIND is this machine's LAN address) and prints the commands for the server
docker compose pull && docker compose up -d
docker compose --profile ollama up -d      # only if Ollama is not already installed on this machine
./setup.sh --pull
./setup.sh --check
```

Then run the `vtt-admin settings set ai.…` commands `setup.sh` printed, on the server, and `vtt-admin test ai --remote`.

> **Both services have no password.** On a separate machine they listen on its LAN address only (`AI_BIND`, never
> `0.0.0.0`). Let only the server reach ports 8080 and 11434, with a firewall rule (`setup.sh` prints a `ufw` one), and
> never forward them from your router. The session's audio and text travel to that machine, which is yours.

### The Whisper image

Whisper runs from `vtt-chat-whisper-cuda`, built on CUDA 12.4 for the cards `61, 75, 86, 89` (GTX 10-series to RTX 40).
Each release publishes it to `ghcr.io/andyprosser/vtt-chat-whisper-cuda`, and the scripts use it when it exists
(`WHISPER_GPU_IMAGE` in `.env`). When it does not, `docker compose up -d --build` compiles it on your machine once
(about 30 minutes, 6 GB); the scripts set `CUDA_ARCHS` to just your card, which is faster. **An RTX 50-series card
(compute capability 12) is newer than that CUDA**: Whisper may not start, and you need to build it yourself with a newer
`CUDA_VERSION` in [`whisper-cuda.Dockerfile`](../../infra/compose/whisper-cuda.Dockerfile). We have not tried one.

## 3. Which models, for which card

The scripts choose from the card's **total memory**; the desktop and a browser hold about 1.5 GB of it. Whisper is the same
everywhere (`large-v3-turbo`, quantised: about 1 GB while it works) and never runs at the same time as the language model,
so the card needs room for the larger of the two, not both.

| Card memory    | Language model        | Window | Cache | How sure                                                                        |
| -------------- | --------------------- | ------ | ----- | ------------------------------------------------------------------------------- |
| Under 6 GB     | `qwen3.5:4b` (3.3 GB) | 8k     | f16   | Tight. Better for Whisper alone, with the summary elsewhere.                    |
| 6 GB           | `qwen3.5:4b`          | 8k     | f16   | Estimate.                                                                       |
| **8 to 10 GB** | `qwen3:8b` (5.2 GB)   | 8k     | q8_0  | **Measured** on a GTX 1080 ([AI tuning](AI-TUNING.md)); fallback `llama3.1:8b`. |
| 12 GB          | `qwen3.5:9b` (6.6 GB) | 16k    | q8_0  | Estimate.                                                                       |
| 16 GB          | `qwen3:14b` (9.3 GB)  | 16k    | q8_0  | Estimate, and a size we have not run on this app's prompts.                     |
| 24 GB or more  | `qwen3:14b`           | 32k    | q8_0  | Estimate. The extra memory buys a longer window, not a bigger model.            |

"Estimate" means the model's weights plus its cache at that window fit with room to spare. It is not a result from running
a long session. **Before you rely on a new tier**, process a recording you know well and compare the tales with the
ones you trust (see [AI tuning](AI-TUNING.md)). A model that does not fit is split between the card and the CPU and runs
many times slower, silently: `ollama ps` should say `100% GPU`.

The window must also be told to the app (`vtt-admin settings set ai.llm.context <number>`), because Ollama's
compatible API cannot report it. The scripts print the number to use.

## 4. Checking it

| Command                      | What it tells you                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `./gpu.sh --check`           | (server with a GPU) the card, the toolkit, `compose.gpu.yml`, and that Whisper and Ollama run with the model. |
| `./setup.sh --check`         | (GPU machine) the same, plus that the services listen on the LAN address only.                                |
| `vtt-admin test ai --local`  | The server's own Whisper and Ollama each answer, and how long they took.                                      |
| `vtt-admin test ai --remote` | The same for the machine you pointed it at, over the network.                                                 |

## 5. When it does not work

| You see                                                | Likely cause and fix                                                                                                                                                 |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `could not select device driver` / no CDI device       | The toolkit is not set up for CDI: `sudo nvidia-ctk cdi generate --output=/etc/cdi/nvidia.yaml`, then `cdi list`.                                                    |
| Whisper: `no kernel image is available`                | The image was built for other cards. Set `CUDA_ARCHS` to yours (`61` for a GTX 10-series) and `--build`.                                                             |
| Transcription is slow on a GPU                         | Another program holds the card. Whisper waits for it (up to 15 minutes), then fails; check `nvidia-smi`.                                                             |
| Summaries are very slow, `ollama ps` shows a CPU share | The model does not fit: use the smaller tier, or the 8-bit cache (`OLLAMA_KV_CACHE_TYPE=q8_0` with `OLLAMA_FLASH_ATTENTION=1`).                                      |
| The server cannot reach the GPU machine                | `AI_BIND` is the wrong address, or the firewall blocks the server: `./setup.sh --check` on the GPU machine, then `curl http://<that-address>:8080/` from the server. |
| A job waits, then runs on the server's CPU             | By design: a remote that is off or unreachable falls back to local after `ai.fallback.after-seconds`.                                                                |

More on the settings, the fallback and the window is in the [operator guide](OPERATOR-GUIDE.md) (AI section) and
[AI tuning](AI-TUNING.md).
