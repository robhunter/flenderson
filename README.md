# Flenderson

The HR department for your AI agents.

A host-level web dashboard for managing autonomous AI agents — their lifecycle, secrets, cron schedules, and more. Absorbs the agent-controller API so only one service needs to run on the host.

## Quick Start

```bash
npm install
npm run build
node server/index.js flenderson.yaml
```

Open `http://localhost:9090` in your browser.

For development with hot reload:
```bash
npm run dev
```

## Configuration

Copy and edit `flenderson.yaml`:

```yaml
listen: "0.0.0.0:9090"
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

## Tailscale Integration

Flenderson can manage `tailscale serve` for itself and for agents on restart, so HTTPS access via your Tailnet works without manual port management.

### Setup

Tailscale serve requires root. Grant your user passwordless sudo for just the `tailscale serve` command:

1. Find your tailscale binary path:
   ```bash
   which tailscale
   # typically /usr/bin/tailscale or /usr/local/bin/tailscale
   ```

2. Create a sudoers drop-in file:
   ```bash
   sudo visudo -f /etc/sudoers.d/tailscale-serve
   ```

3. Add this line (replace `rob` with your username and adjust the path if needed):
   ```
   rob ALL=(ALL) NOPASSWD: /usr/bin/tailscale serve *
   ```

   This grants passwordless sudo for `tailscale serve` subcommands only — not full root access.

4. Verify it works without a password prompt:
   ```bash
   sudo tailscale serve --https=9999 http://localhost:9999
   sudo tailscale serve --https=9999 off
   ```

5. Enable in `flenderson.yaml`:
   ```yaml
   tailscale: true
   ```

With this enabled, Flenderson will:
- On startup: `sudo tailscale serve --bg --https <port> http://localhost:<port>` for its own port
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
