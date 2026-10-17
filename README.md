# Flenderson

The HR department for your AI agents.

Flenderson is a web dashboard that runs on the host machine and manages autonomous AI agents built on [agent-portal](https://github.com/robhunter/agent-portal) and running in [Sandcat](https://github.com/VirtusLab/sandcat) Docker stacks. From one page you can see each agent's containers, restart or rebuild it, edit its secrets and network rules, toggle its cron schedule, stream its logs, run a cycle on demand, update the shared framework, and switch it between Claude Code and Codex. It also serves a signed API (`/controller/`) so one agent can manage another.

## Prerequisites

- **Node.js** `^20.19` or `>=22.12` (required by Vite 8)
- **Docker** with the Compose plugin (`docker compose`)
- **[agent-portal](https://github.com/robhunter/agent-portal)** cloned on the host. Flenderson runs its `scripts/docker-compose-create.sh` to rebuild agents, and `git pull`s it for framework updates.
- **One or more agents set up with agent-portal's Sandcat option.** See agent-portal's [Quick Start, Option B](https://github.com/robhunter/agent-portal#option-b-sandcat-secrets-isolation). Flenderson manages agents; it doesn't create them.
- Optional: **[Tailscale](https://tailscale.com)** for remote HTTPS access ([below](#tailscale-integration))
- Optional: the **[vestauth](https://github.com/vestauth/vestauth)** CLI on the `PATH`, only if you use the controller API

## Quick Start

```bash
npm install
cp flenderson.yaml.example flenderson.yaml   # then edit paths and agents
npm run build                                # builds the dashboard into client/dist
node server/index.js flenderson.yaml
```

Open `http://127.0.0.1:9090`.

For development with hot reload (server on :9090, Vite on :5173 proxying `/api` and `/controller`):

```bash
npm run dev
```

## Security

The dashboard and everything under `/api` have **no authentication**. Anyone who can reach the port can read secrets in plain text, change network rules, and run arbitrary commands inside agent containers.

Flenderson therefore binds to `127.0.0.1:9090` by default, so only the host itself can reach it. For remote access use the [Tailscale integration](#tailscale-integration), which puts it behind your tailnet. Only set `listen: "0.0.0.0:<port>"` on a network you fully trust.

The controller API under `/controller/` is separate: every request must carry a valid VestAuth signature.

## Configuration

`flenderson.yaml` (gitignored; start from `flenderson.yaml.example`):

```yaml
listen: "127.0.0.1:9090"          # optional, this is the default
tailscale: false                  # optional, see Tailscale Integration
portal_host: "http://localhost"   # optional, base URL for each agent's Portal link

agents_root: "/path/to/agents"                  # required, where agent repos live
framework_dir: "/path/to/agents/agent-portal"   # required, the agent-portal clone
secrets_root: "~/sandcat-secrets"               # optional, this is the default
stacks_root: "~/sandcat-stacks"                 # optional, this is the default

watchdog:                         # optional, these are the defaults
  enabled: true
  interval_seconds: 60
  cooldown_seconds: 300
  max_attempts: 3

auth:                             # optional, only for the controller API
  callers:
    my-caller:
      uid: "agent-my-caller-uid"
      public_jwk: '{"crv":"Ed25519","x":"...","kty":"OKP","kid":"..."}'

agents:
  my-agent:
    dir: "my-agent"               # required, relative to agents_root
    deployment: sandcat           # sandcat (default) | simple
    controllable: false           # true exposes it on the controller API
    # permissions:                # required when controllable: true
    #   my-caller: [rebuild, restart, stop, start, logs, status, exec, cycle]
```

Agents are listed explicitly; Flenderson doesn't scan `agents_root`. Config is read once at startup, so restart Flenderson after editing it.

`deployment: simple` (agent-portal's single-container option) is only partly supported: rebuilds use `docker-create.sh`, but status, logs and lifecycle commands still expect a Compose stack.

### What Flenderson reads for each agent

All of these are created by agent-portal's setup. Flenderson only reads them, apart from the files it writes noted below.

| Path | Used for |
|---|---|
| `<agents_root>/<dir>/agent.yaml` | `port` (portal link, health checks), `cron-schedule` (next-run countdown), `cron-file` (cron toggle; the path inside the container), `repo` (shown on the detail page) |
| `<agents_root>/<dir>/portal.config.json` | `name` (display name), `harness` (`type`, `types`, `command`) for harness switching, and `auth.allowedUsers[0]` — the identity Flenderson presents when it asks the portal which harnesses are logged in |
| `<stacks_root>/<agent>/docker-compose.yml` | Every container operation. The stack must have an `agent` service. The secrets **Save** button also restarts `mitmproxy`. |
| `<secrets_root>/<agent>/settings.json` | The Secrets tab. It has `env`, `secrets` (`{ "KEY": { "value": "...", "hosts": ["api.example.com"] } }`) and `network` (`[{ "action": "allow", "host": "*.example.com" }]`). It is written back atomically with mode `600`. |

`<agent>` is the key under `agents:` in `flenderson.yaml`, so it must match the Sandcat stack and secrets directory names.

Inside the container, Flenderson assumes agent-portal's layout: the framework is at `/root/workspaces/agent-portal`, the agent at `/root/<agent>`, and the portal writes its PID to `/tmp/<agent>-portal.pid`.

## Features

- **Dashboard.** One card per agent with container status (running, partial, stopped), a cron toggle with a next-run countdown, the selected harness (for switchable agents), and links to Restart and the agent's portal. A bar switches every switchable agent's harness at once.
- **Agent detail.**
  - **Actions:** Restart (a full rebuild via `docker-compose-create.sh`, with live output), Stop (`compose down`), Start (`compose up -d`), Run Cycle (runs agent-portal's `wake.sh` in the container and streams the output), Update Framework.
  - **Info:** a table of containers with health, and Claude and Codex login status.
- **Update Framework.** Runs `git reset --hard` and `git pull --ff-only` on `framework_dir`, restarts this agent's portal, and polls its `/api/health`. If the portal comes back, the other agents' portals are restarted too, since they share the clone. If not, the clone is rolled back to the previous commit.
  - **Warning:** the hard reset discards any local changes in `framework_dir`.
- **Secrets editor.**
  - Add, edit and remove env vars and secrets. Secret values are masked until revealed.
  - Edit each secret's allowed hosts and the network allow/deny rules.
  - **Save** writes `settings.json`, then restarts `mitmproxy` and `agent` so the changes take effect.
- **Cron toggle.**
  - Comments out or restores the `wake.sh` line in the agent's cron file, inside the container.
  - Also writes or removes a `.cron-disabled` file in the agent directory. agent-portal's `cron-setup.sh` checks that file, so a disabled cron stays disabled after a rebuild.
- **Log streaming.** Live `docker compose logs --follow` over server-sent events, filterable by service (`agent`, `mitmproxy`, `wg-client`).
- **Watchdog.** Every `interval_seconds`, checks each stack.
  - If only some containers are running, it runs `compose up -d`. That starts the stopped ones without recreating the running ones.
  - A fully stopped stack is assumed to be deliberate and is left alone.
  - It waits `cooldown_seconds` between attempts and gives up after `max_attempts`. It tries again once the stack has been fully healthy.
  - Recent activity is at `GET /api/watchdog`.

## Harness Switching (Claude Code ↔ Codex)

Agents whose `portal.config.json` lists two or more `harness.types` (and no `harness.command` wrapper) get a **Harness** dropdown on their detail page. The dashboard has a **Switch all switchable agents to …** bar, for when one provider runs out of tokens. Either control writes a one-word `.harness-override` file in the agent's directory (or deletes it when you pick the default). agent-portal reads that file at the start of every cycle, so the switch applies from the next cycle with no restart. Agents with their own wrapper keep choosing the harness per work item and aren't touched.

The login status under the dropdown comes from the agent's portal. A portal with `auth.allowedUsers` 401s anything without a Tailscale identity, so Flenderson presents the first allowlisted user; if the portal answers with anything but 200, each harness reads "unknown (portal unreachable)" rather than "not logged in".

API: `GET /api/agents/:name/harness`, `POST /api/agents/:name/harness {"type":"codex"}`, `POST /api/agents/harness {"type":"codex"}` (all switchable agents).

### Enabling it for an agent (one-time, on the host that runs the agent)

Requires a version of agent-portal that includes `scripts/codex-harness.sh`.

1. **Pull** agent-portal (`framework_dir`), the agent repo, and Flenderson. Rebuild Flenderson's client and restart it:
   ```bash
   cd <flenderson> && git pull && npm install && npm run build && node server/index.js flenderson.yaml
   ```
2. **Network.** In the agent's **Secrets** tab, allow the hosts Codex talks to. Copy them from an agent already running Codex. For a ChatGPT login, expect `chatgpt.com` and `auth.openai.com` (token refresh), plus `api.openai.com` if you use an API key. Save.
3. **Rebuild the stack** so `vm-setup.sh` installs the Codex CLI. It now sees `codex` in `harness.types`. Use the agent's **Restart** button, or from the host:
   ```bash
   bash <framework_dir>/scripts/docker-compose-create.sh <agents_root>/<agent>
   ```
   `~/.claude` and `~/.codex` are bind-mounted from the host, so the Claude login survives the rebuild.
4. **Log in to Codex once per host.** The login lands in the host's `~/.codex` and is shared by every agent on that host:
   ```bash
   docker compose -f ~/sandcat-stacks/<agent>/docker-compose.yml exec agent \
     bash -lc 'source ~/.nvm/nvm.sh && codex login --device-auth'
   ```
5. **Verify.** The agent's Harness section should show both harnesses logged in. Pick Codex, press **Run Cycle**, and confirm a new journal entry appears. Then switch back, or leave it on Codex.

## Controller API

`/controller/` lets other agents manage the agents they've been granted, without access to the dashboard. Every request must be signed with [VestAuth](https://github.com/vestauth/vestauth) (HTTP Message Signatures, RFC 9421). Flenderson verifies each signature by running `vestauth primitives verify` against the caller's `public_jwk`.

To set up a caller:

1. Generate a keypair for the calling agent with `vestauth primitives keypair`.
2. Add its `uid` and public JWK under `auth.callers` in `flenderson.yaml`.
3. On each agent it may manage, set `controllable: true` and list the caller's allowed operations under `permissions`.

The caller signs each request, sending `Signature`, `Signature-Input` and `Signature-Agent` headers. Flenderson takes the caller's UID (`agent-…`) from `Signature-Agent`.

| Method | Path | Permission |
|---|---|---|
| GET | `/controller/agents` | — (lists agents the caller has any permission on) |
| GET | `/controller/agents/:name/status` | `status` |
| GET | `/controller/agents/:name/logs?service=&tail=` | `logs` (SSE) |
| POST | `/controller/agents/:name/restart` · `stop` · `start` | same name |
| POST | `/controller/agents/:name/exec` `{"cmd": ["ls", "-la"]}` | `exec` (SSE) |
| POST | `/controller/agents/:name/cycle` | `cycle` (SSE) |
| POST | `/controller/agents/:name/rebuild` | `rebuild` (returns a `jobId`) |
| GET | `/controller/agents/:name/rebuild/:jobId` | `rebuild` (SSE) |

Responses are 401 for a missing or invalid signature, 403 for an unknown caller, an agent that isn't controllable, or a missing permission, and 404 for an unknown agent.

## Tailscale Integration

Flenderson can manage `tailscale serve` for itself, so the dashboard is available over HTTPS on your tailnet while still bound to loopback. Tailscale is optional: without it, Flenderson works on `127.0.0.1` only.

### Setup

Tailscale serve requires root, so give your user passwordless sudo for the `tailscale` binary. This allows every `tailscale` subcommand, not only `serve`:

1. Create the sudoers entry (copy-paste this block as-is):
   ```bash
   TS_PATH=$(which tailscale) && \
   TS_USER=$(whoami) && \
   echo "$TS_USER ALL=(ALL) NOPASSWD: $TS_PATH" | sudo tee /private/etc/sudoers.d/tailscale-serve > /dev/null && \
   sudo chmod 0440 /private/etc/sudoers.d/tailscale-serve
   ```

   On Linux, use `/etc/sudoers.d/` instead of `/private/etc/sudoers.d/`.

2. Verify it works without a password prompt (in a new terminal):
   ```bash
   sudo tailscale serve --https=9999 http://localhost:9999
   sudo tailscale serve --https=9999 off
   ```

3. Enable in `flenderson.yaml`:
   ```yaml
   tailscale: true
   ```

With this enabled, on startup Flenderson clears any existing serve on its port, then runs `sudo tailscale serve --bg --https <port> http://127.0.0.1:<port>`. If `listen` names a specific address rather than `0.0.0.0`, it proxies to that address instead. The dashboard is then at `https://<machine>.<tailnet>.ts.net:<port>`.

Agent portals are handled separately: agent-portal's `docker-compose-create.sh` turns each agent's serve off and on around a rebuild if Tailscale is installed. To make the dashboard's **Portal** links use your tailnet, set `portal_host` to your tailnet URL, for example `https://<machine>.<tailnet>.ts.net`.

## Tests

```bash
npm test
```

One test reads a real agent directory and is skipped unless `FLENDERSON_DEV_AGENT_DIR` points at one.

## Stack

- **Backend:** Node.js and Express. It runs `docker`, `git`, `sudo tailscale` and `vestauth` as child processes.
- **Frontend:** React and Vite, served from `client/dist`.
- **Storage:** no database. Everything lives in files: `flenderson.yaml`, each agent's `agent.yaml` and `portal.config.json`, and Sandcat's `settings.json`. Rebuild jobs are held in memory.

## License

[MIT](LICENSE)
