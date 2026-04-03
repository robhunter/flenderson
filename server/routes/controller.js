import { Router } from 'express';
import { spawn } from 'child_process';
import { verifyCaller, AuthError } from '../lib/auth.js';
import { checkPermission, listVisibleAgents } from '../lib/permissions.js';
import { getAgent } from '../lib/config.js';
import { getStatus, streamLogsArgs, lifecycleCommand, execArgs, cycleArgs, rebuildScript, createJob, getJob } from '../lib/docker.js';
import { streamProcess, sseHeaders, sseData, sseEnd } from '../lib/stream.js';

export function createControllerRouter(config) {
  const router = Router();

  // Auth middleware — all controller routes require VestAuth
  router.use(async (req, res, next) => {
    try {
      req.caller = await verifyCaller(req, config);
      next();
    } catch (err) {
      if (err instanceof AuthError) {
        return res.status(err.statusCode).json({ ok: false, error: err.message });
      }
      res.status(500).json({ ok: false, error: 'Internal server error' });
    }
  });

  // List visible agents for caller
  router.get('/agents', (req, res) => {
    const visible = listVisibleAgents(config, req.caller.callerId);
    res.json({ ok: true, agents: visible });
  });

  // Agent status
  router.get('/agents/:name/status', async (req, res) => {
    const perm = checkPermission(config, req.caller.callerId, req.params.name, 'status');
    if (!perm.allowed) return res.status(perm.statusCode).json({ ok: false, error: perm.reason });

    const agent = getAgent(config, req.params.name);
    const status = await getStatus(config, agent);
    res.json({ ok: true, agent: req.params.name, status });
  });

  // Stream logs
  router.get('/agents/:name/logs', (req, res) => {
    const perm = checkPermission(config, req.caller.callerId, req.params.name, 'logs');
    if (!perm.allowed) return res.status(perm.statusCode).json({ ok: false, error: perm.reason });

    const agent = getAgent(config, req.params.name);
    const { service, tail } = req.query;
    const args = streamLogsArgs(config, agent, service || null, tail || '100');
    streamProcess(res, 'docker', args);
  });

  // Lifecycle operations
  for (const op of ['restart', 'stop', 'start']) {
    router.post(`/agents/:name/${op}`, async (req, res) => {
      const perm = checkPermission(config, req.caller.callerId, req.params.name, op);
      if (!perm.allowed) return res.status(perm.statusCode).json({ ok: false, error: perm.reason });

      const agent = getAgent(config, req.params.name);
      const result = await lifecycleCommand(config, agent, op);
      res.status(result.ok ? 200 : 500).json({ ...result, agent: req.params.name, operation: op });
    });
  }

  // Exec
  router.post('/agents/:name/exec', (req, res) => {
    const perm = checkPermission(config, req.caller.callerId, req.params.name, 'exec');
    if (!perm.allowed) return res.status(perm.statusCode).json({ ok: false, error: perm.reason });

    const { cmd } = req.body;
    if (!cmd || !Array.isArray(cmd) || cmd.length === 0) {
      return res.status(400).json({ ok: false, error: 'Request body must include cmd as a non-empty array' });
    }

    const agent = getAgent(config, req.params.name);
    const args = execArgs(config, agent, cmd);
    streamProcess(res, 'docker', args);
  });

  // Cycle
  router.post('/agents/:name/cycle', (req, res) => {
    const perm = checkPermission(config, req.caller.callerId, req.params.name, 'cycle');
    if (!perm.allowed) return res.status(perm.statusCode).json({ ok: false, error: perm.reason });

    const agent = getAgent(config, req.params.name);
    const args = cycleArgs(config, agent);
    streamProcess(res, 'docker', args);
  });

  // Rebuild (async)
  router.post('/agents/:name/rebuild', (req, res) => {
    const perm = checkPermission(config, req.caller.callerId, req.params.name, 'rebuild');
    if (!perm.allowed) return res.status(perm.statusCode).json({ ok: false, error: perm.reason });

    const agent = getAgent(config, req.params.name);
    const { command, args } = rebuildScript(config, agent);
    const job = createJob(req.params.name);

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
      agent: req.params.name,
      operation: 'rebuild',
      jobId: job.id,
      logsUrl: `/controller/agents/${req.params.name}/rebuild/${job.id}`,
    });
  });

  // Rebuild logs (SSE)
  router.get('/agents/:name/rebuild/:jobId', (req, res) => {
    const perm = checkPermission(config, req.caller.callerId, req.params.name, 'rebuild');
    if (!perm.allowed) return res.status(perm.statusCode).json({ ok: false, error: perm.reason });

    const job = getJob(req.params.jobId);
    if (!job) return res.status(404).json({ ok: false, error: `Job not found: ${req.params.jobId}` });

    sseHeaders(res);
    let sentIndex = 0;
    for (const entry of job.output) {
      sseData(res, entry);
      sentIndex++;
    }

    if (job.status !== 'running') {
      sseEnd(res, { status: job.status, exitCode: job.exitCode });
      return;
    }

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
