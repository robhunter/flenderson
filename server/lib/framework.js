import { execFile } from 'child_process';
import http from 'http';
import path from 'path';

function git(dir, args) {
  return new Promise((resolve) => {
    execFile('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 30000 }, (err, stdout, stderr) => {
      if (err) return resolve({ ok: false, stdout, stderr: (stderr || err.message).trim() });
      resolve({ ok: true, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

/**
 * Pull latest agent-portal framework on the host.
 * Stashes local changes before pulling, pops after.
 * Returns { updated, prevCommit, newCommit, error? }
 */
export async function pullFramework(config) {
  const dir = config.frameworkDir;

  // Get current commit
  const head = await git(dir, ['rev-parse', 'HEAD']);
  if (!head.ok) return { updated: false, error: `Failed to get current commit: ${head.stderr}` };
  const prevCommit = head.stdout;

  // Reset to clean state — local changes should never exist here
  // (agent-coder works in its own clone, not the host's bind-mounted copy)
  await git(dir, ['reset', '--hard']);
  await git(dir, ['clean', '-fd']);

  // Pull latest
  const pull = await git(dir, ['pull', '--ff-only']);
  if (!pull.ok) {
    return { updated: false, prevCommit, error: `Pull failed: ${pull.stderr}` };
  }

  // Get new commit
  const newHead = await git(dir, ['rev-parse', 'HEAD']);
  const newCommit = newHead.ok ? newHead.stdout : 'unknown';

  return {
    updated: prevCommit !== newCommit,
    prevCommit,
    newCommit,
    output: pull.stdout,
  };
}

/**
 * Rollback framework to a specific commit.
 */
export async function rollbackFramework(config, commit) {
  const result = await git(config.frameworkDir, ['checkout', commit]);
  return { ok: result.ok, output: result.stdout, error: result.ok ? undefined : result.stderr };
}

/**
 * Restart an agent's portal server by killing its PID inside the container.
 * The supervisor in start.sh will restart it automatically.
 */
export function restartPortal(config, agent) {
  return new Promise((resolve) => {
    const pidFile = `/tmp/${agent.name}-portal.pid`;
    const cmd = `PORTAL_PID=$(cat ${pidFile} 2>/dev/null); if [ -n "$PORTAL_PID" ] && kill -0 "$PORTAL_PID" 2>/dev/null; then kill "$PORTAL_PID" && echo "Killed portal (PID $PORTAL_PID)"; else echo "No running portal found"; fi`;

    const args = ['compose', ...composeArgsFor(config, agent), 'exec', '-T', 'agent', 'bash', '-c', cmd];
    execFile('docker', args, { encoding: 'utf8', timeout: 10000 }, (err, stdout, stderr) => {
      if (err) return resolve({ ok: false, error: (stderr || err.message).trim() });
      resolve({ ok: true, output: stdout.trim() });
    });
  });
}

/**
 * Check if an agent's portal is healthy by hitting its HTTP endpoint.
 * Retries for up to `timeoutMs` milliseconds.
 */
export function checkPortalHealth(agent, timeoutMs = 15000) {
  return new Promise((resolve) => {
    if (!agent.port) return resolve(false);

    const start = Date.now();
    const interval = 2000;

    function check() {
      const req = http.get(`http://localhost:${agent.port}/api/status`, { timeout: 3000 }, (res) => {
        resolve(res.statusCode === 200);
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          resolve(false);
        } else {
          setTimeout(check, interval);
        }
      });
      req.on('timeout', () => {
        req.destroy();
        if (Date.now() - start > timeoutMs) {
          resolve(false);
        } else {
          setTimeout(check, interval);
        }
      });
    }

    // Give supervisor a moment to restart the process
    setTimeout(check, 2000);
  });
}

function composeArgsFor(config, agent) {
  if (agent.deployment === 'sandcat') {
    const file = path.join(config.stacksRoot, agent.name, 'docker-compose.yml');
    return ['-f', file];
  }
  return [];
}
