<p align="center"><img src="docs/images/hero.png" alt="Youxu: requests, scheduling, projects and knowledge in one place" width="100%"></p>

<p align="center">
  <b>For small teams that build with AI: work in order, lose nothing, stop asking “how is it going?”</b><br>
  English · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-MIT-2b59ff" alt="MIT license">
  <img src="https://img.shields.io/badge/Node-%E2%89%A5%2022.18-1f9d61" alt="Node 22.18 or later">
  <img src="https://img.shields.io/badge/Database-SQLite%20built%20in-444" alt="SQLite built in">
  <img src="https://img.shields.io/badge/MCP-Claude%20Code%20%C2%B7%20Codex-8b5cf6" alt="MCP: Claude Code and Codex">
</p>

Youxu (有序, “in order”) is a self-hosted system for requests, scheduling, projects and team knowledge. It runs as a single Node process, and AI coding tools connect to it through MCP. The interface, messages and AI prompts come in English and Chinese.

<p align="center"><img src="docs/images/preview.webp" alt="Requests, scheduling, progress and shared experiments in Youxu" width="88%"></p>

## What it solves

| Sound familiar? | What Youxu does |
|---|---|
| Customers, sales and managers all go straight to developers | Every request enters through one door and is reviewed before anyone starts |
| Everyone says theirs is the most urgent | You can jump the queue, but the cost is shown first: which tasks slip, and to which day |
| “How far along is it?”, ten times a day | Each request has a progress bar and a plain-language note, updated by the AI coding tool as it works |
| Estimates are guesses | Estimates look at how long similar tasks really took, and say so |
| Nobody can find last year's source code | Code, docs and packages are registered and checked every day |
| The same error gets investigated twice | Finished work turns into a searchable lesson |
| Everyone can see everything | Only the people involved can see an item, plus anyone you choose |

## A quick look

<table>
  <tr>
    <td width="50%"><img src="docs/images/queue.png" alt="Schedule"><br><b>Schedule</b>: one column per person, showing what is in progress, waiting or blocked. Drag to reorder.</td>
    <td width="50%"><img src="docs/images/request.png" alt="Request"><br><b>Requests</b>: whoever asked can see the current step and the expected date.</td>
  </tr>
  <tr>
    <td><img src="docs/images/home.png" alt="Home"><br><b>Home</b>: the tasks in your hands and everything that is waiting for you.</td>
    <td><img src="docs/images/explore.png" alt="Explore"><br><b>Explore</b>: a place for new ideas, with results and lessons everyone can learn from.</td>
  </tr>
</table>

## Features

- **Requests and scheduling**: AI turns a pasted chat into a request, splits it into tasks, estimates them and suggests who should do them. Work that is finished but not shipped yet has its own state.
- **Projects**: progress, tasks, documents and source locations together, with a checklist before a project is archived
- **Knowledge base**: documents with version history, lessons ranked by how often they helped, and daily checks on registered source code
- **Document archive**: bids, contracts and certificates with per-person access, found by describing what you remember
- **Chat**: direct and group messages; any message can become a request
- **Explore**: progress, results and lessons from new ideas, with images and short videos
- **Software releases**: customers type whatever version they see and learn whether it is the latest
- **Ask AI**: answers cite their sources and only use what the person asking may see
- **Clients**: Windows with a feedback assistant and LAN file transfer, an Android app, and a WeChat mini program shell

## Quick start

Requires Node 22.18 or later. No separate database is needed.

```bash
npm ci
npm run build
npm start
```

Open `http://localhost:8600` and create the administrator. The setup code is in `data/setup-code.txt`.

To look around first, start the demo with sample data at `http://localhost:8601`. The accounts are listed at the top of `scripts/demo.ts`.

```bash
npm run demo
```

For Docker, `npm run package` builds a release folder without source code under `release/`. Run `docker compose up -d --build` inside it. On the public internet, put an HTTPS reverse proxy in front and set `PM_TRUST_PROXY` to `1`.

## Connect your AI coding tool

Create a token on the **Connect AI tools** page, then run one command:

```bash
claude mcp add --transport http youxu http://localhost:8600/mcp --header "Authorization: Bearer YOUR_TOKEN"
```

The tool can now pick up tasks, read requests and attachments, report progress, upload screenshots and short videos, look up earlier solutions, and file requests or assign work for you.

- **It has exactly your permissions.** What you cannot do on the web page, it cannot do either.
- **It asks before affecting other people.** The effect is described first, and nothing happens until you agree.
- **It picks up new tools by itself.** When the server is updated, connected tools refresh without reconnecting.

The built-in AI features use DeepSeek by default and also work with Claude, Qwen, a local Ollama or any OpenAI-compatible service. Without a key everything else still works.

## How it fits together

```mermaid
flowchart LR
  W[Web and mobile web] --> S
  D[Windows client] --> S
  A[Android and mini program] --> S
  C[Claude Code and Codex] -- MCP --> S
  S[One Node process] --> DB[(SQLite)]
  S --> F[Attachment folder]
  S -. optional .-> L[LLM service]
```

One process and one `data` folder are the whole system; copy the folder to move it. Chinese full-text search runs inside the process.

| Environment variable | Purpose | Default |
|---|---|---|
| `PM_PORT` / `PM_HOST` | Port and address to listen on | `8600` / `0.0.0.0` |
| `PM_DATA_DIR` | Where data is stored | `./data` |
| `PM_TRUST_PROXY` | Set to `1` behind a reverse proxy | `0` |
| `PM_LANG` | Language of the interface, messages and AI prompts: `en` or `zh` | `en` |
| `PM_MANIFEST_CLEARSKY` / `PM_MANIFEST_NIMBUS` | The two release lists read by the software releases page; see `tests/manifest.ts` for the format | empty, not read |

## Development

```bash
npm run check                        # type check
npm test                             # API and rule tests
npm run package && npm run smoke     # build the release, then run it
```

`server/` is the back end, `web/src/` the web app and `shared/` the code they share. `desktop/`, `mobile/` and `miniprogram/` are the clients; replace `pm.example.com` in them with your own domain. Source text is Chinese and doubles as the translation key; the English is in `shared/en/`, `scripts/en.ts` and `desktop/en.ts`, and a test fails when a text has no translation. The [design notes](docs/design.zh-CN.md) (in Chinese) explain why things work the way they do, and the [changelog](CHANGELOG.md) lists what changed.

All companies, people, products and version numbers in the demo are fictional.

## License

[MIT](LICENSE)
