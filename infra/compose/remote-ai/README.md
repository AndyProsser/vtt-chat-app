# AI on another machine

Runs **Whisper** (and optionally **Ollama**) on a machine with a GPU, for a VTT Chat server without one. Why you would: a CPU-only
server transcribes at roughly real time or slower, and on a 2010-era CPU much slower; a gaming PC's GPU does a session in minutes
(Whisper large-v3-turbo about 27x real time on a GTX 1080). Why you might not: the session's audio and text then travel to that
machine (your own, on your own network; it never leaves your control). The step-by-step guide is [GPU-BOX.md](../../../docs/guides/GPU-BOX.md); `./setup.sh` here looks at the card, picks the models that suit it, writes `.env` and prints the commands for the server. The same steps, images and models serve a server with its own GPU (`../gpu.sh`). The settings are in the header of [`compose.yml`](compose.yml) and in the [operator guide](../../../docs/guides/OPERATOR-GUIDE.md).

```mermaid
flowchart LR
  subgraph SRV["VTT Chat server (no GPU)"]
    W[worker] --> L[(local Whisper and LLM<br/>the fallback)]
  end
  subgraph PC["Gaming PC (GPU)"]
    WS[Whisper :8080]
    OL[Ollama :11434]
  end
  W -- "audio windows<br/>ai.transcription.url" --> WS
  W -- "transcript text<br/>ai.llm.url" --> OL
  W -. "remote unreachable for ai.fallback.after-seconds" .-> L
```

Each half is independent: offload Whisper, the LLM, or both. The server's own CPU is always the fallback unless
`ai.fallback.enabled false`.

## Things that matter

- **Bind to the LAN address, allow the server only.** Neither service has a password. `AI_BIND` in `.env` is the address they listen on.
- **Ollama's window.** The server reaches Ollama through its OpenAI-compatible API, which uses the **server's** `OLLAMA_CONTEXT_LENGTH`,
  not a per-request setting — raise it here for a bigger window (VRAM/speed cost). The compose file defaults it to 8,192; a
  host-installed Ollama needs it set in its service environment. Either way, also tell the app the real number:
  `vtt-admin settings set ai.llm.context <same number>` (it has no way to ask Ollama's API for it) — see OPERATOR-GUIDE.md.
- **Ollama may already be installed on the machine** (it often is). Then run only Whisper and point `ai.llm.url` at the host install.
- **The GPU is shared with whatever else the machine does.** Whisper stops its server after a minute idle, and Ollama unloads its model
  after `OLLAMA_KEEP_ALIVE`, so the card is free between sessions; during processing it is not.
- **Check the model fits the card.** One that does not is split between GPU and CPU and runs far slower, silently. `ollama ps`
  should say `100% GPU`; if not, `OLLAMA_KV_CACHE_TYPE=q8_0` (with `OLLAMA_FLASH_ATTENTION=1`) is the cheapest fix. See the
  [AI tuning guide](../../../docs/guides/AI-TUNING.md).
