import { Router } from 'express';
import { getStatus, lifecycleCommand, streamLogsArgs, execArgs, cycleArgs, rebuildScript, createJob, getJob } from '../lib/docker.js';
import { streamProcess, sseHeaders, sseData, sseEnd } from '../lib/stream.js';
import { nextRunFromSchedule } from '../lib/cron.js';
import { serveOn, serveOff } from '../lib/tailscale.js';
import { setCronSentinel } from '../lib/cron-sentinel.js';
import { pullFramework, rollbackFramework, restartPortal, checkPortalHealth } from '../lib/framework.js';
import { harnessInfo, setHarness, fetchHarnessAuth } from '../lib/harness.js';
import { spawn } from 'child_process';

export function createAgentsRouter(config) {
  const router = Router();

  // List all agents with status
  router.get('/', async (req, res) => {
    const agents = await Promise.all(
      Object.values(config.agents).map(async (agent) => {
        const status = await getStatus(config, agent);
        return {
          name: agent.name,
          displayName: agent.displayName,
          port: agent.port,
          deployment: agent.deployment,
          controllable: agent.controllable,
          portalUrl: agent.portalUrl,
          cronSchedule: agent.cronSchedule,
          cronNextRun: nextRunFromSchedule(agent.cronSchedule),
          hasSecrets: agent.hasSecrets,
          hasStack: agent.hasStack,
          harness: harnessInfo(agent),
          status,
        };
      })
    );
    res.json({ ok: true, agents });
  });

  // Switch every switchable agent that can run `type` (e.g. all to codex when
  // Claude runs out of tokens). Agents that can't run it are left alone.
  router.post('/harness', (req, res) => {
    const type = req.body && req.body.type;
    if (!type || typeof type !== 'string') {
      return res.status(400).json({ ok: false, error: 'Body must be { "type": "<harness>" }' });
    }
    const results = Object.values(config.agents)
      .filter(agent => {
        const info = harnessInfo(agent);
        return info.switchable && info.types.includes(type);
      })
      .map(agent => ({ agent: agent.name, ...setHarness(agent, type) }));
    res.json({ ok: results.every(r => r.ok), type, results });
  });

  // Single agent detail with status
  router.get('/:name', async (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }
    const status = await getStatus(config, agent);
    res.json({
      ok: true,
      agent: {
        name: agent.name,
        displayName: agent.displayName,
        port: agent.port,
        deployment: agent.deployment,
        controllable: agent.controllable,
        portalUrl: agent.portalUrl,
        cronSchedule: agent.cronSchedule,
        cronFile: agent.cronFile,
        lockFile: agent.lockFile,
        repo: agent.repo,
        hasSecrets: agent.hasSecrets,
        hasStack: agent.hasStack,
        features: agent.features,
        sidebar: agent.sidebar,
        harness: harnessInfo(agent),
        status,
      },
    });
  });

  // Lifecycle operations
  for (const op of ['restart', 'stop', 'start']) {
    router.post(`/:name/${op}`, async (req, res) => {
      const agent = config.agents[req.params.name];
      if (!agent) {
        return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
      }
      const result = await lifecycleCommand(config, agent, op);
      res.json({ ok: result.ok, agent: agent.name, operation: op, ...result });
    });
  }

  // Stream logs (SSE)
  router.get('/:name/logs', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }
    const { service, tail } = req.query;
    const args = streamLogsArgs(config, agent, service, tail || '100');
    streamProcess(res, 'docker', args);
  });

  // Cron status
  router.get('/:name/cron/status', async (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }
    if (!agent.cronFile) {
      return res.json({ ok: true, enabled: null, schedule: null, error: 'No cron file configured' });
    }

    try {
      // Read the cron file from inside the container
      const args = execArgs(config, agent, ['cat', agent.cronFile]);
      const result = await dockerExec(args);

      // Check if the wake.sh line is commented out
      const lines = result.stdout.split('\n');
      const wakeLine = lines.find(l => l.includes('wake.sh'));
      const enabled = wakeLine ? !wakeLine.trimStart().startsWith('#') : false;

      res.json({
        ok: true,
        enabled,
        schedule: agent.cronSchedule,
        nextRun: enabled ? nextRunFromSchedule(agent.cronSchedule) : null,
      });
    } catch (err) {
      res.json({ ok: true, enabled: null, schedule: agent.cronSchedule, nextRun: null, error: err.message });
    }
  });

  // Harness selection + per-harness login, as reported by the agent's portal
  router.get('/:name/harness', async (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }
    res.json({ ok: true, ...harnessInfo(agent), auth: await fetchHarnessAuth(agent) });
  });

  // Select the harness the agent's next cycle runs
  router.post('/:name/harness', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }
    const type = req.body && req.body.type;
    if (!type || typeof type !== 'string') {
      return res.status(400).json({ ok: false, error: 'Body must be { "type": "<harness>" }' });
    }
    const result = setHarness(agent, type);
    res.status(result.ok ? 200 : 400).json(result);
  });

  // Claude auth status
  router.get('/:name/claude/status', async (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    try {
      const nvmSetup = 'export NVM_DIR="$HOME/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"';
      const args = execArgs(config, agent, ['bash', '-c', `${nvmSetup}; claude auth status 2>&1`]);
      const result = await dockerExec(args);
      const authInfo = JSON.parse(result.stdout.trim());
      res.json({ ok: true, claude: authInfo });
    } catch (err) {
      res.json({ ok: true, claude: { loggedIn: false, error: err.message } });
    }
  });

  // Toggle cron
  router.post('/:name/cron/toggle', async (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }
    if (!agent.cronFile) {
      return res.status(400).json({ ok: false, error: 'No cron file configured' });
    }

    try {
      // Read current cron file
      const readArgs = execArgs(config, agent, ['cat', agent.cronFile]);
      const readResult = await dockerExec(readArgs);
      const lines = readResult.stdout.split('\n');

      // Find and toggle the wake.sh line
      const toggled = lines.map(line => {
        if (!line.includes('wake.sh')) return line;
        if (line.trimStart().startsWith('#')) {
          // Uncomment: remove leading "# "
          return line.replace(/^(\s*)#\s?/, '$1');
        } else {
          // Comment out: add "# " prefix
          return `# ${line}`;
        }
      }).join('\n');

      // Write back via exec
      const writeArgs = execArgs(config, agent, ['bash', '-c', `cat > ${agent.cronFile} << 'CRONEOF'\n${toggled}\nCRONEOF`]);
      await dockerExec(writeArgs);

      // Determine new state
      const newWakeLine = toggled.split('\n').find(l => l.includes('wake.sh'));
      const enabled = newWakeLine ? !newWakeLine.trimStart().startsWith('#') : false;

      const sentinel = setCronSentinel(agent, enabled);

      res.json({ ok: true, enabled, sentinel });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Exec command inside agent container (SSE)
  router.post('/:name/exec', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }
    const { cmd } = req.body;
    if (!cmd || !Array.isArray(cmd) || cmd.length === 0) {
      return res.status(400).json({ ok: false, error: 'Request body must include cmd as a non-empty array' });
    }
    const args = execArgs(config, agent, cmd);
    streamProcess(res, 'docker', args);
  });

  // Trigger cycle
  router.post('/:name/cycle/run', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }
    const args = cycleArgs(config, agent);
    streamProcess(res, 'docker', args);
  });

  // Update framework (pull + restart portal + health check + rollback if needed)
  router.post('/:name/update-framework', async (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    const steps = [];

    // 1. Pull latest framework on host
    steps.push('Pulling latest agent-portal...');
    const pull = await pullFramework(config);
    if (pull.error) {
      return res.json({ ok: false, steps, error: pull.error });
    }

    if (!pull.updated) {
      steps.push(`Already up to date (${pull.newCommit?.slice(0, 7)})`);
      return res.json({ ok: true, steps, updated: false, commit: pull.newCommit });
    }

    steps.push(`Updated ${pull.prevCommit.slice(0, 7)} → ${pull.newCommit.slice(0, 7)}`);

    // 2. Restart this agent's portal
    steps.push(`Restarting ${agent.name} portal...`);
    const restart = await restartPortal(config, agent);
    steps.push(restart.output || restart.error);

    // 3. Health check
    steps.push('Waiting for portal to come back...');
    const healthy = await checkPortalHealth(agent);

    if (healthy) {
      steps.push('Portal is healthy');

      // Restart portals for other running agents too (shared bind mount)
      const others = Object.values(config.agents).filter(a => a.name !== agent.name && a.port && a.hasStack);
      for (const other of others) {
        steps.push(`Restarting ${other.name} portal...`);
        await restartPortal(config, other);
        // Don't health-check others — if the target agent works, the code is fine
      }

      return res.json({ ok: true, steps, updated: true, commit: pull.newCommit });
    }

    // 4. Rollback
    steps.push(`Portal failed to start — rolling back to ${pull.prevCommit.slice(0, 7)}`);
    const rollback = await rollbackFramework(config, pull.prevCommit);
    if (!rollback.ok) {
      steps.push(`Rollback failed: ${rollback.error}`);
      return res.json({ ok: false, steps, error: 'Update and rollback both failed' });
    }

    steps.push('Rolled back — restarting portal with previous version');
    await restartPortal(config, agent);
    const healthyAfterRollback = await checkPortalHealth(agent);
    steps.push(healthyAfterRollback ? 'Portal recovered' : 'Portal still unhealthy after rollback');

    return res.json({ ok: false, steps, error: 'Update rolled back — portal failed health check', rolledBack: true });
  });

  // Trigger rebuild (async, returns job ID)
  router.post('/:name/rebuild', async (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    const job = createJob(agent.name);

    // Tailscale serve off/on is handled by docker-compose-create.sh itself
    const { command, args } = rebuildScript(config, agent);
    const proc = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });

    proc.stdout.on('data', (chunk) => {
      for (const line of chunk.toString().split('\n').filter(l => l.trim())) {
        job.output.push({ source: 'stdout', line });
      }
    });
    proc.stderr.on('data', (chunk) => {
      for (const line of chunk.toString().split('\n').filter(l => l.trim())) {
        job.output.push({ source: 'stderr', line });
      }
    });
    proc.on('close', (code) => {
      job.status = code === 0 ? 'completed' : 'failed';
      job.exitCode = code;
      job.completedAt = new Date().toISOString();
    });

    res.json({
      ok: true,
      agent: agent.name,
      operation: 'rebuild',
      jobId: job.id,
      logsUrl: `/api/agents/${agent.name}/rebuild/${job.id}`,
    });
  });

  // Stream rebuild logs (SSE, polls job output)
  router.get('/:name/rebuild/:jobId', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    const job = getJob(req.params.jobId);
    if (!job) {
      return res.status(404).json({ ok: false, error: `Unknown job: ${req.params.jobId}` });
    }

    sseHeaders(res);

    // Send all existing output
    let sentIndex = 0;
    for (const entry of job.output) {
      sseData(res, entry);
      sentIndex++;
    }

    if (job.status !== 'running') {
      sseEnd(res, { status: job.status, exitCode: job.exitCode });
      return;
    }

    // Poll for new output
    const interval = setInterval(() => {
      while (sentIndex < job.output.length) {
        sseData(res, job.output[sentIndex++]);
      }
      if (job.status !== 'running') {
        clearInterval(interval);
        sseEnd(res, { status: job.status, exitCode: job.exitCode });
      }
    }, 500);

    res.on('close', () => clearInterval(interval));
  });

  return router;
}

// Helper: run docker exec and collect output
function dockerExec(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `docker exec exited with code ${code}`));
      } else {
        resolve({ stdout, stderr });
      }
    });
    proc.on('error', reject);
  });
}
