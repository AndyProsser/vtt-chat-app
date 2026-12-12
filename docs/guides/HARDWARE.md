# Hardware guide: hosting on a budget

What to buy, or reuse, to host VTT Chat App for your own group. A small second-hand PC is enough. You do not need a
graphics card or a cloud account.

## The short answer

| You want                              | Get                                                                 |
| ------------------------------------- | ------------------------------------------------------------------- |
| To spend nothing                      | A spare x86-64 PC with a CPU that has **AVX**, 8 GB, an SSD         |
| The cheapest box to buy               | An Intel N100 or Ryzen 5 3500U mini PC, 16 GB, 256 GB SSD           |
| The best value (recommended)          | A Ryzen 5 5560U or 5600U mini PC, 16 GB, 500 GB NVMe                |
| Summaries in minutes instead of hours | Any of the above, plus a gaming PC with a graphics card on your LAN |

The heavy work (speech to text and summaries) runs **after** the game, so a slow machine only means you read the
tale tomorrow morning rather than in ten minutes. Nothing is lost.

## Check these before you buy

- **The CPU must have AVX.** The local speech-to-text and language model need it. Almost every CPU from about 2012
  has it, **except many cheap Celeron and Pentium chips**: the N5095 and N5105, common in older budget mini PCs, do
  not. The N100 does. On a machine you already have, `grep -wc avx /proc/cpuinfo` should print more than 0.
- **x86-64 (Intel or AMD) only.** ARM boards, a Raspberry Pi included, are not supported, and the installers stop on
  one.
- **A graphics chip built into the CPU will not speed up this server.** The server's own GPU setup covers NVIDIA
  cards only, so do not pay more for a better integrated Radeon. (A second PC with an AMD or Intel card can still
  help: [below](#spend-nothing-extra-borrow-your-gaming-pc).)
- **Your internet connection must accept incoming traffic.** Voice needs ports forwarded to the server. If your
  provider puts you behind CGNAT (common on mobile and some fixed-wireless plans), ask for a public address first. See
  [Before you start](OPERATOR-GUIDE.md#before-you-start).
- **Wire it in.** Use Ethernet for the server, not Wi-Fi. Upload speed needs are small: voice for six people is about
  2 Mbit/s at the very most (our estimate).

## What the machine actually uses

| Part                   | Need                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| Voice and chat only    | 4 GB of memory is enough                                                                 |
| With recording and AI  | 8 GB is enough: the language model takes about 3 GB while it works, Whisper about 0.5 GB |
| Disk, to install       | About 20 to 25 GB for the container images and models                                    |
| Disk, per session      | About 0.25 to 0.6 GB of audio for five players and four hours, until you delete it       |
| Disk, a year of weekly | About 15 to 30 GB of audio if you keep all of it. Transcripts and summaries are tiny     |

So 128 GB works and 256 GB is comfortable. Updates keep older images around, which is one more reason not to go
smaller. Set `RECORDING_RETENTION_DAYS` to delete old audio automatically
([Day-to-day operation](OPERATOR-GUIDE.md#day-to-day-operation)).

**CPU speed matters more than memory.** It decides how long you wait for a session to be written up. 16 GB gives
room to spare or to try a larger model; 32 GB buys nothing today.

## Tiers

The CPUs in these tiers are recommendations from their specifications. **We have not benchmarked the mini PCs
themselves**; what we have measured is in the next section.

| Tier       | CPU                             | Cores / threads | Memory | Disk        | Suits                                           |
| ---------- | ------------------------------- | --------------- | ------ | ----------- | ----------------------------------------------- |
| **Budget** | Intel N100, Ryzen 5 3500U       | 4 / 4 or 4 / 8  | 16 GB  | 256 GB SSD  | One group, results by the next morning          |
| **Good**   | Ryzen 5 5560U or 5600U          | 6 / 12          | 16 GB  | 500 GB NVMe | Most groups: the sweet spot for price and power |
| **Best**   | Ryzen 7 6800H, 7735HS or 7840HS | 8 / 16          | 32 GB  | 1 TB NVMe   | Several campaigns, or you enjoy larger models   |

Mini PCs to search for (check the CPU on the listing, as one name is sold with several): Beelink Mini S12 Pro or
GMKtec NucBox G3 (N100), Beelink SER5 (Good), Beelink SER6 (Best). All of these draw little power, which matters for a
machine that is on all day. Some N100 models accept only 16 GB in a single slot, which is fine here.

The server records one or more tables at once, but it **processes one session at a time**. A faster CPU shortens the
queue.

## How long the write-up takes

Measured on our own test machines. Whisper only transcribes the parts where someone is speaking.

| Machine                  | Speech to text (`small`)                                                 | Summaries                                                           |
| ------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| 4-core desktop from 2014 | About 0.25 × the length of the speech                                    | 1 to 2 minutes per 10 minutes of talk, then about a minute per tale |
| 8-core Xeon from 2010    | About 1.3 to 1.7 × (no AVX)                                              | Impractical: many hours                                             |
| GTX 1080 (8 GB)          | About 27 × faster than real time, with the larger `large-v3-turbo` model | About 15 seconds each, with `qwen3:8b`                              |

On a CPU-only server expect a four-hour, five-player session to take **a few hours**. If it takes all night, nothing
is lost.

## Spend nothing extra: borrow your gaming PC

If someone in the house has a PC with an NVIDIA card, this is a far better upgrade than a faster server. The server
stays small and cheap, and sends the heavy work to that PC when it is on. If the PC is asleep, the job waits, then
runs on the server's own CPU. The summaries are also better, because the PC can run a larger model, and indexing for
the DM's Recall search is many times faster. Setup:
[Turn on recording and AI summaries](OPERATOR-GUIDE.md#turn-on-recording-and-ai-summaries). Making the most of the card
(which models fit, the context window, the KV cache): the [AI tuning guide](AI-TUNING.md).

**AMD or Intel Arc card?** Ollama can use many of them (AMD through ROCm, Intel and some other AMD cards through
Vulkan: [Ollama's GPU list](https://docs.ollama.com/gpu)), so summaries and Recall indexing can run on that PC with
Ollama installed on it directly. Two limits: our ready-made bundle for the gaming PC is NVIDIA only, and speech to
text on an AMD or Intel card needs a whisper.cpp built for that card behind an OpenAI-compatible server. We have not
tried either card; without that second part, transcription stays on the server's CPU.

A cloud model for the summaries is also possible. It is off by default, costs money per session and sends the
transcript text off your server, and the players are told.

## An old server in the cupboard

An old rack server or workstation with no AVX can still host voice, chat and recording. The installer notices and
sets it up to send the AI work to another machine. Old servers also draw far more power than a mini PC, so over a
year or two the "free" one can cost more than buying small.
