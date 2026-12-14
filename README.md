<div align="center">

<img src=".github/banner.png" alt="TagComplete Neo"/>

[![Forge Neo](https://img.shields.io/badge/Forge-Neo-blue)](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo)
[![reForge](https://img.shields.io/badge/reForge-Gradio_6-blue)](https://github.com/Panchovix/stable-diffusion-webui-reForge)
[![Gradio](https://img.shields.io/badge/Gradio-4.39+_%7C_6-orange)](https://gradio.app/)
[![Version](https://img.shields.io/badge/Version-0.6.0-brightgreen)](https://github.com/eduardoabreu81/sd-webui-tagcomplete-neo)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

> **Extension for [Stable Diffusion WebUI Forge - Neo](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo) and [reForge](https://github.com/Panchovix/stable-diffusion-webui-reForge)**

</div>

# 🏷️ TagComplete Neo

Tag autocompletion for Forge Neo — suggests Danbooru/e621 tags, LoRA/embedding names, wildcards, and chants as you type, with automatic trigger word injection and CivitAI lookup support.

Fork of [a1111-sd-webui-tagcomplete](https://github.com/DominikDoom/a1111-sd-webui-tagcomplete) by [DominikDoom](https://github.com/DominikDoom), maintained here for Forge Neo and reForge. If you run neither, use the [original extension](https://github.com/DominikDoom/a1111-sd-webui-tagcomplete) instead.

---

## 📋 Table of Contents

- [What's New](#-whats-new)
- [Roadmap](#️-roadmap)
- [Features](#-features)
- [Installation](#-installation)
- [Tag Lists](#-tag-lists)
- [Credits](#-credits)

---

## 🆕 What's New

### v0.6.0 - Live Tag Colorizer

- **The prompt colored as you type** - Danbooru tags in the colors of their category, LoRAs, embeddings and `__wildcards__` in their own color, in the positive and negative prompts of txt2img and img2img. Off by default: Settings > Tag Autocomplete > Live Tag Colorizer, then Reload UI. Ported from Prompt Studio Neo
- **Autocomplete in img2img on reForge (Gradio 6)** - suggestions now also show up in img2img's prompts, which reForge only builds when the tab is first opened
- **Faster start on reForge and A1111** - the extension no longer makes the WebUI load a checkpoint while the extensions are being loaded

Full version history: [Changelog](https://github.com/eduardoabreu81/sd-webui-tagcomplete-neo/wiki/Changelog) on the wiki.

---

## 🗺️ Roadmap

### v0.1.2 — Bug fix batch ✅
- Embedding manual refresh fixed (Forge Neo removed `force_reload` kwarg) ✅
- LoRA list always populated at startup ✅
- Symlinked embeddings no longer crash on model load ✅
- Frequency database `NameError` on first run fixed ✅

### v0.1.1 — LoRA alias fix ✅
- LoRA/LyCORIS token matches Forge Neo's expected alias ✅

### v0.1.0 — Forge Neo Baseline ✅
- Forge Neo / Gradio 4 compatibility ✅
- Booru tag display fixed (Gradio 4 selectors) ✅
- Reliable re-initialization after WebUI reconnect ✅
- Embedding reload hardened ✅
- Extension resilience after Forge updates ✅
- CivitAI trigger word lookup with SHA256 cache ✅
- "After LoRA/LyCO" insertion option ✅

### v0.2.4: Hidden-folder LoRAs & training checkpoints ✅
- LoRAs in hidden folders listed ✅
- Training checkpoints inserted under their own names ✅

### v0.2.3: Wildcard contents fix ✅
- Wildcard file contents shown after choosing a file ✅

### v0.2.2 — ANIMA artist prefix & embedding fixes ✅
- `@` prefix for Danbooru artist tags on ANIMA checkpoints ✅
- Misleading embedding fallback warning removed ✅
- `.safetensors` embeddings in folder-scan fallback ✅
- Dropdown sync on delete ✅

### v0.2.1 — Mobile backspace fix & mid-prompt LoRA keywords ✅
- Backspace lag eliminated (updateRuby skipped on delete) ✅
- Mid-prompt "After LORA/LyCO" trigger word insertion fixed ✅
- Multi-word tag search (any word of a multi-word tag) ✅

### v0.2.0 — Smoother typing & mobile support ✅
- Prefix-indexed tag search (toggleable) ✅
- Tighter debounce and delete-event skipping ✅
- DOM batching + deferred rendering ✅
- Parallel extension loading (43s → ~7s startup) ✅
- Status indicator dot in toolbar ✅
- Apostrophe crash and highlight fixes ✅
- Mobile typing no longer lags or stutters ✅

### v0.3.0: LoRAs that match your model ✅
- LoRA suggestions follow the UI Preset's architecture ✅
- "Recent, then frequent" and "Name (ignore folders)" sorting ✅

### v0.3.1: ANIMA artist prefix fix ✅
- `@` prefix follows the UI Preset ✅

### v0.3.2: Settings apply right away ✅
- Setting changes reach the extension without a restart ✅

### v0.4.0: Prompt helpers ✅
- Dim and reuse tags already in the prompt ✅
- Prompt formatter ✅

### v0.5.0: Tags with spaces ✅
- Multi-word tags typed with spaces ✅
- Faster usage sorting ✅

### v0.5.1: Tags that start with a symbol ✅
- Indexed search finds `@artist` and other symbol-prefixed tags ✅

### v0.5.2: Clicking a suggestion ✅
- The list stays open while clicking it, and the prompt keeps the focus ✅

### v0.5.3: Suggestions that keep up ✅
- Late searches no longer overwrite or hide the list ✅
- Suggestions follow every key with Forge Neo's prompt delay ✅

### v0.5.4: Clicking a suggestion while editing a tag ✅
- A click always inserts, and multi-word tags replace every typed word ✅

### v0.6.0: Live Tag Colorizer ✅
- The prompt itself colored by tag type, live, in txt2img and img2img ✅

### v0.7.0 — Tag data & relevance (planned)
- Update Danbooru and e621 tag lists with current data
- Better tag coverage for Pony / NoobAI / Illustrious models
- Sort suggestions by relevance to tags already in the prompt
- Use multiple tag list files simultaneously

### v0.8.0 — Smart matching (planned)
- Fuzzy matching (e.g. `detco` → `detached_collar`)
- Auto-switch tag list based on the loaded model

### v1.0.0 — Stable (planned)
- All known issues resolved

---

## 🎯 Features

> ⭐ = added or fixed in this Neo fork · everything else is original work by [DominikDoom](https://github.com/DominikDoom)

### 🏷️ Tag Autocompletion

- **Instant suggestions** as you type, sourced from Danbooru, e621, or merged lists
- **Indexed search** — built-in prefix index for near-instant filtering on large tag lists; can be disabled in settings if needed ⭐
- **Keyboard navigation** — arrow keys, Tab, Enter, Escape, all configurable
- **Tag color coding** by category, with post count for relevance
- **Alias and translation search** — find tags by their alternate names or translated terms
- **Frequency sorting** — remembers your most-used tags and promotes them to the top ⭐
- **Tags with spaces** — `long hai` finds `long_hair` ⭐
- **Prompt helpers** — dims tags already in the prompt, reuses them instead of adding duplicates, and tidies commas with Alt+Shift+F or on blur ⭐
- **Status indicator** — colored dot in the toolbar shows when the extension is loading, ready, or in error state ⭐

### 🎨 Live Tag Colorizer ⭐

- **The prompt colored as you type** — Danbooru tags in the colors of their category, LoRAs, embeddings and `__wildcards__` in their own color, in the positive and negative prompts of txt2img and img2img
- **Your color map** — the same colors as the suggestions (Tag Autocomplete > color map); the wildcard color is its own setting
- **Anima artists** — a leading `@` is colored by the category of the tag after it
- **Off by default** — turn it on in Settings > Tag Autocomplete > Live Tag Colorizer, then Reload UI. Also part of [Prompt Studio Neo](https://github.com/eduardoabreu81/sd-webui-prompt-studio-neo)

### ➕ Extra Networks

- **LoRA and LyCORIS autocomplete** triggered by `<`
- **Model-aware LoRA list** — LoRAs made for the current UI Preset's architecture come first, also with presets you add or rename in Forge Neo's **Preset Editor** (Settings > System) ⭐
- **Embedding autocomplete** triggered by `<e:`
- **Thumbnail preview** in the completion popup
- **Correct alias insertion** — uses the same identifier Forge Neo expects (`ss_output_name` or filename, respecting your Extra Networks setting) so tokens never blink ⭐
- **Trigger word injection** on LoRA selection — inserts activation keywords automatically
  - Fetches from CivitAI if not set locally ⭐
  - Cached by SHA256 — only re-fetched when the model file changes ⭐
  - Configurable position: Start of prompt, End of prompt, Before or After the LoRA token ⭐

### ✳️ Wildcards

- **Wildcard file autocomplete** triggered by `__`
- **Nested folder support**
- **YAML wildcard format** (UMI-compatible)

### 🪄 Chants

- **Prompt preset completion** for longer phrase templates stored in JSON files
- Triggered by `<c:` or `<chant:`

---

## 📦 Installation

1. Open Forge Neo or reForge
2. Go to **Extensions** → **Install from URL**
3. Paste: `https://github.com/eduardoabreu81/sd-webui-tagcomplete-neo`
4. Click **Install** and reload the WebUI

> ⚠️ This extension requires **[Forge Neo](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo)** or **[reForge](https://github.com/Panchovix/stable-diffusion-webui-reForge)**, on **Python 3.11 or newer** (Forge Neo recommends 3.13, reForge 3.12). It will not work on Automatic1111 or Forge Classic.

---

## 🗂️ Tag Lists

| File | Source | Best for |
|---|---|---|
| `danbooru.csv` | Danbooru top-100k | Anime models (SD 1.5, SDXL) |
| `danbooru_2025.csv` | Danbooru updated 2025 | Anime models (SD 1.5, SDXL) |
| `e621.csv` | e621 top-100k | Furry / anthro models |
| `e621_sfw.csv` | e621 SFW subset | Furry / anthro models (safe) |
| `danbooru_e621_merged.csv` | Merged + unified categories | Pony, NoobAI, Illustrious |
| `derpibooru.csv` | Derpibooru tags | MLP / cartoon models |
| `extra-quality-tags.csv` | Curated set | Quality booster tags |
| `EnglishDictionary.csv` | English dictionary | Photorealistic / non-booru models |
| `demo-chants.json` | Demo presets | Prompt templates |
| `noob_characters-chants.json` | NoobAI character presets | Character-based prompts |

To switch lists, change **Tag filename** in **Settings → Tag Autocomplete**.

---

## 📄 Credits

- **[a1111-sd-webui-tagcomplete](https://github.com/DominikDoom/a1111-sd-webui-tagcomplete)** by DominikDoom — original project, all core functionality
- **[sd-webui-tagcomplete-neo](https://github.com/eduardoabreu81/sd-webui-tagcomplete-neo)** by [Eduardo Abreu](https://github.com/eduardoabreu81) — Forge Neo fork
- **[asugonomi](https://github.com/asugonomi)** — ideas for multi-word completion and faster usage sorting
- **[ComfyUI-Autocomplete-Plus](https://github.com/newtextdoc1111/ComfyUI-Autocomplete-Plus)** by newtextdoc1111 — ideas for the prompt helpers (MIT)
- **[Forge Neo](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo)** by Haoming02

---

## 📜 License

MIT — see [LICENSE](LICENSE)

---

<div align="center">

Made with ❤️ for the Stable Diffusion community

**[Report Bug](https://github.com/eduardoabreu81/sd-webui-tagcomplete-neo/issues)** • **[Request Feature](https://github.com/eduardoabreu81/sd-webui-tagcomplete-neo/issues)** • **[☕ Ko-fi](https://ko-fi.com/eduardoabreu81)**

<sub>Also available merged with Prompt All-in-One in <a href="https://github.com/eduardoabreu81/sd-webui-prompt-studio-neo">Prompt Studio Neo</a> · More Forge Neo extensions at <a href="https://eduardoabreu81.github.io/">eduardoabreu81.github.io</a></sub>

</div>