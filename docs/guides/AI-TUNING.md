# Tuning the AI: speed, quality and picking models

For whoever runs the server. The [operator guide](OPERATOR-GUIDE.md#turn-on-recording-and-ai-summaries) says how to turn
recording and summaries on and where the AI can run. This guide is about what comes after: **why a session takes as long
as it does, which settings change that, and what each one costs in quality.** Change one thing at a time and measure; the
last section says how.

Most of the numbers here were measured on one setup: a CPU-only VM whose AI runs on a gaming PC with a **GTX 1080 (8 GB)**
and Ollama installed on the host. A different card changes the numbers, not the reasoning.

## Where the time goes

A recording is processed in steps, one after the other. Only the first is speech to text; everything else is the language
model.

```mermaid
flowchart LR
  A[Speech to text<br/>Whisper] --> B[Scribe's notes<br/>one call per part]
  B --> C[Tales and DM brief<br/>one call each, then a review]
  C --> D[Campaign memory<br/>and connections]
  D --> E[Recall indexing<br/>embeddings]
```

Measured on a long synthetic session (22,500 words, four players, 13 chapters, 2026-12-12, `ministral-3:8b` with a 16k
window, partly on the CPU as explained below). The text was loaded directly, so there was no speech to text:

| Step                                                     | Time   | Share |
| -------------------------------------------------------- | ------ | ----- |
| Scribe's notes (13 parts)                                | 77 min | 65%   |
| Tales: session, DM brief, 13 chapters, 4 heroes, reviews | 34 min | 29%   |
| Campaign memory and connections                          | 7 min  | 6%    |

So **the notes are the step to speed up**, and the notes are long prompts. Anything that makes long prompts faster
(the whole model on the GPU, a model that reads quickly) pays off most. Whisper on a GPU is fast by comparison:
`large-v3-turbo` runs about 27× faster than real time on a GTX 1080.

## The levers

### 1. Fit the whole model on the GPU (the biggest one)

A model that does not fit in the card's memory is split: some layers run on the GPU, the rest on the CPU, and the CPU
layers set the pace. This is the most common reason for a slow server, and it is silent: nothing fails, it is just slower.

**Check it** on the machine running Ollama, while a job is running:

```bash
ollama ps                                                # SIZE and PROCESSOR: "100% GPU" is what you want
journalctl -u ollama --since -1h | grep offloaded        # "offloaded 35/35 layers to GPU" is full; 25/35 is not
```

What has to fit is **the model's weights plus its context cache (the KV cache) plus a working buffer**, in what is free on
the card. On a gaming PC the desktop and browser hold some of it too (the GTX 1080 above had about 6.4 GB free of 8). The
cache grows with the context window, so the same model can fit at 8k and not at 16k. Measured on the GTX 1080 at 16k:

| Model            | Weights | KV cache at 16k (f16) | Layers on the GPU |
| ---------------- | ------- | --------------------- | ----------------- |
| `ministral-3:8b` | 4.7 GB  | 2.1 GB                | 25 of 35          |
| `qwen3.5:9b`     | 5.4 GB  | 0.5 GB                | 30 of 33          |

`qwen3.5:9b` has a small cache because only 8 of its layers keep one (its design mixes in layers that do not), so a longer
window costs it little. `ministral-3:8b` keeps a cache in every layer.

Ways to make it fit, roughly in order of how little they cost in quality:

- **Quantise the KV cache to 8-bit** (next section). Halves the cache; quality loss is very small.
- **Free the card**: close what else is using it (`nvidia-smi` lists it). `OLLAMA_GPU_OVERHEAD` reserves room for the
  desktop if a game or browser is going to grab memory mid-job.
- **A smaller context window** (lever 3). Long sessions are split into more parts instead, which is a little slower but
  not worse.
- **A smaller model or a smaller quantisation of it** (lever 4). This is the one that costs quality.

### 2. The KV cache type: `OLLAMA_KV_CACHE_TYPE`

The KV cache holds the model's working memory of the prompt. By default it is 16-bit (`f16`). Ollama can store it in
8-bit (`q8_0`) or 4-bit (`q4_0`):

| Type   | Cache size | Quality                                                                                             |
| ------ | ---------- | --------------------------------------------------------------------------------------------------- |
| `f16`  | 1×         | The reference.                                                                                      |
| `q8_0` | ½          | Very slightly worse; in published tests the difference is far smaller than between two models.      |
| `q4_0` | ¼          | Noticeably worse at recalling details from far back in a long prompt, which is what the notes need. |

**Use `q8_0` if the model does not fit, and avoid `q4_0`.** Three things to know:

- It needs **flash attention**. Recent Ollama turns it on by itself where the card supports it (the log says
  `flash_attn = auto`); set `OLLAMA_FLASH_ATTENTION=1` to be sure. GTX 10-series cards support it, with slower kernels than
  newer cards, which is still far faster than running layers on the CPU.
- It is a **server-wide** setting: every model on that Ollama uses it, the Recall embedding model included.
- It only helps when the cache was what did not fit. A model already fully on the GPU gains almost nothing.

On a host-installed Ollama (Linux, systemd):

```bash
sudo systemctl edit ollama        # add under [Service]:
#   Environment="OLLAMA_KV_CACHE_TYPE=q8_0"
#   Environment="OLLAMA_FLASH_ATTENTION=1"
sudo systemctl restart ollama     # not while a job is running: the call in progress fails and is retried
```

In the [remote AI bundle](../../infra/compose/remote-ai/README.md) or the server's own Compose stack, set the same two
variables in the Ollama service's environment.

### 3. The context window: `OLLAMA_CONTEXT_LENGTH` and `ai.llm.context`

The window is how much text the model reads at once. The app splits a long session into parts that fit it, so a bigger
window means **fewer, longer note-taking calls**, and a smaller one means more, shorter calls. Neither loses the session;
very small windows (under about 8k) make the notes choppier at the part boundaries.

| Window | Suits                                                                              |
| ------ | ---------------------------------------------------------------------------------- |
| 8k     | A CPU-only server, or a card that cannot fit more. The remote AI bundle's default. |
| 12–16k | An 8 GB card with a model that fits (check lever 1).                               |
| 32k+   | A larger card, or a model whose cache is small (such as `qwen3.5`).                |

**Always set both, to the same number**: `OLLAMA_CONTEXT_LENGTH` is what Ollama actually serves, and
`vtt-admin settings set ai.llm.context <n>` tells the app (or `vtt-admin status --tune` reads it from Ollama for you).
Never tell the app more than Ollama serves: the end of a part would be cut off silently. The operator guide has the
details under [Turn on recording and AI summaries](OPERATOR-GUIDE.md#turn-on-recording-and-ai-summaries).

### 4. The model: `ai.llm.model` and `ai.llm.fallback-models`

The model matters most for **quality**: how much it invents, whether it keeps names straight, how well the tales read.
Bigger is usually better, if it fits (lever 1). A model that half fits is often slower than a smaller one that fits fully.

The models in `ai.llm.fallback-models` do two jobs:

- **Fallback**: if the main model fails or answers badly, the next one in the list tries.
- **Reviewer**: each finished tale is read by the **next model in the list** beside its notes, and sentences the notes do
  not support are cut. A different model is a better reviewer than the same one, since it does not share the writer's
  blind spots.

Using two models means Ollama swaps them in and out of the card. **That costs little**: each load took 3 to 10 seconds on
the GTX 1080, about 3% of a long session's time (128 loads in 6 hours). Keep the reviewer.

**Choosing.** What we have tried on an 8 GB card, for this app's prompts (more in
[RECORDING-AND-SUMMARIES.md](../architecture/RECORDING-AND-SUMMARIES.md)):

| Model            | Size on disk | Notes                                                                                      |
| ---------------- | ------------ | ------------------------------------------------------------------------------------------ |
| `qwen3:8b`       | 5.2 GB       | The GPU default. Fits an 8 GB card at 8k.                                                  |
| `qwen3.5:9b`     | 6.6 GB       | Good notes; small cache, so a long window is cheap. Nearly fits an 8 GB card at 16k.       |
| `ministral-3:8b` | 6.0 GB       | Good tales; large cache, so at 16k it needs the 8-bit cache (lever 2) to fit an 8 GB card. |
| `llama3.1:8b`    | 4.9 GB       | A dependable last fallback.                                                                |
| `qwen3.5:4b`     | 3.3 GB       | The CPU default. Fast and small; invents more on long sessions.                            |

When trying a new model, run it on a recording you know well (or the stress test, below) and compare the tales and the
scores, not just the time.

A **separate storyteller model** is possible on the server's own Ollama: `OLLAMA_STORY_MODEL` in `.env` gives the bard its
own model while `OLLAMA_MODEL` keeps the notes.

### 5. How much the app asks for

These trade output for time, without changing models:

| Setting                                                                   | Effect                                                                                                      |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ai.tale.length short`                                                    | Shorter tales; saves model time on a slow server.                                                           |
| `ai.memory.enabled false`                                                 | Skips campaign memory (6% of the time above). The tales lose "once again" and the DM loses the memory.      |
| `ai.recall.indexing remote`                                               | Indexes for Recall on the gaming PC instead of the server's CPU (about 45× faster in testing).              |
| `ai.processing.active-concurrency`, `ai.processing.cpu-threshold-percent` | How many tracks transcribe at once while someone is online, and the CPU load above which that drops to one. |

### 6. Ollama's own settings

Set in Ollama's environment (`systemctl edit ollama`, or the Compose service), then restart it:

| Variable                 | Use                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `OLLAMA_NUM_PARALLEL=1`  | One request at a time. The app sends one at a time anyway; more slots reserve more cache memory for nothing. |
| `OLLAMA_KEEP_ALIVE`      | How long a model stays loaded after a call. The default (5 minutes, or 2 in our Compose files) is fine.      |
| `OLLAMA_KV_CACHE_TYPE`   | Lever 2.                                                                                                     |
| `OLLAMA_FLASH_ATTENTION` | Needed for lever 2; usually on by itself.                                                                    |
| `OLLAMA_CONTEXT_LENGTH`  | Lever 3.                                                                                                     |
| `OLLAMA_GPU_OVERHEAD`    | Memory to leave free on the card (in bytes), for a PC that is also used for other things.                    |

Debugging a misbehaving Ollama is covered in the operator guide, under
[Getting more out of Ollama](OPERATOR-GUIDE.md#getting-more-out-of-ollama).

## Measure, don't guess

- **Per job**: `vtt-admin jobs list` shows how long each job took and which models did the work; `vtt-admin jobs show <id>`
  shows the step it is on. Compare a session's time before and after a change, on sessions of similar length.
- **On the Ollama machine**: `ollama ps` and the `offloaded` lines in its log (lever 1); `nvidia-smi` for what else holds
  the card.
- **Quality**: the repo's stress tool (`infra/records-smoke/stress/`) plays a scripted multi-session campaign through the
  real pipeline and scores what the memory caught, missed, leaked or invented. It is how the numbers in this guide were
  measured, and the fairest way to compare two models or settings, since every run gets the same script.

A fair comparison changes **one** setting and keeps the rest (model, window, cache type, session length) the same.
