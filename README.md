# Flenderson

The HR department for your AI agents.

A host-level web dashboard for managing autonomous AI agents — their lifecycle, secrets, cron schedules, and more. Absorbs the agent-controller API so only one service needs to run on the host.

## Quick Start

```bash
npm install
npm run build
node server/index.js flenderson.yaml
```

Open `http://127.0.0.1:9090` in your browser.

By default Flenderson binds to `127.0.0.1:9090`, so only this machine can reach it. The dashboard and `/api` have no authentication of their own (they can reveal secrets and run commands in agent containers), so for remote access use the [Tailscale integration](#tailscale-integration) rather than binding to `0.0.0.0`.

For development with hot reload:
```bash
npm run dev
```

## Configuration

Copy the example and edit for your machine:

```bash
cp flenderson.yaml.example flenderson.yaml
```

```yaml
listen: "127.0.0.1:9090"   # optional; this is the default
agents_root: "/path/to/agents"
framework_dir: "/path/to/agent-portal"

agents:
  my-agent:
    dir: "my-agent"
    deployment: sandcat
```

See the included `flenderson.yaml` for a full example with auth, permissions, and multiple agents.

## Features

- **Dashboard** — Agent cards with live container status, cron toggles, next-run countdowns
- **Agent Detail** — Container table, lifecycle actions (restart/stop/start), cycle trigger, Claude auth status
- **Secrets Editor** — Add/edit/remove env vars and secrets, manage Sandcat network rules, one-click save + apply
- **Log Streaming** — Live SSE-backed container log viewer with service filtering
- **Controller API** — VestAuth-protected API at `/controller/` for agent-to-agent management

## Harness Switching (Claude Code ↔ Codex)

Agents whose `portal.config.json` lists two or more `harness.types` (and no `harness.command` wrapper) get a **Harness** dropdown on their detail page. The dashboard has a **Switch all switchable agents to …** bar, for when one provider runs out of tokens. Either control writes a one-word `.harness-override` file in the agent's directory (or deletes it when you pick the default). agent-portal reads that file at the start of every cycle, so the switch applies from the next cycle with no restart. Agents with their own wrapper keep choosing the harness per work item and aren't touched.

API: `GET /api/agents/:name/harness`, `POST /api/agents/:name/harness {"type":"codex"}`, `POST /api/agents/harness {"type":"codex"}` (all switchable agents).

### Enabling it for an agent (one-time, on the host that runs the agent)

Requires agent-portal with `scripts/codex-harness.sh` (robhunter/agent-portal#312).

1. **Pull** agent-portal (`framework_dir`), the agent repo, and Flenderson. Rebuild Flenderson's client and restart it:
   ```bash
   cd <flenderson> && git pull && npm install && npm run build && node server/index.js flenderson.yaml
   ```
2. **Network.** In the agent's **Secrets** tab, allow the hosts Codex talks to. Copy them from an agent already running Codex. For a ChatGPT login, expect `chatgpt.com` and `auth.openai.com` (token refresh), plus `api.openai.com` if you use an API key. Save + apply.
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

## Tailscale Integration

Flenderson can manage `tailscale serve` for itself and for agents on restart, so HTTPS access via your Tailnet works without manual port management.

### Setup

Tailscale serve requires root. Grant your user passwordless sudo for just the `tailscale serve` command:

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

With this enabled, Flenderson will:
- On startup: `sudo tailscale serve --bg --https <port> http://127.0.0.1:<port>` for its own port (or the specific address in `listen`, if it isn't a wildcard)
- On agent restart: turn off the agent's Tailscale serve, rebuild, then re-enable it

## Tests

```bash
npm test
```

## Stack

- **Backend**: Node.js + Express
- **Frontend**: React + Vite
- **Auth**: Tailscale for UI access, VestAuth (RFC 9421) for agent-facing controller API
- **Database**: None — file-based (Sandcat settings.json, agent.yaml, portal.config.json)
