import { Router } from 'express';
import {
  getSettings, getSettingsRaw, writeSettings,
  updateEnvVar, removeEnvVar, updateSecret, removeSecret,
  updateNetworkRules, validateSecretKey, validateNetworkRules,
} from '../lib/secrets.js';
import { composeArgs } from '../lib/docker.js';
import { execFile } from 'child_process';

export function createSecretsRouter(config) {
  const router = Router();

  // Read settings (masked by default, reveal=true for full values)
  router.get('/:name/secrets', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    const settings = req.query.reveal === 'true'
      ? getSettingsRaw(config, agent.name)
      : getSettings(config, agent.name);

    if (!settings) {
      return res.status(404).json({ ok: false, error: `No secrets file for agent: ${agent.name}` });
    }

    res.json({ ok: true, settings });
  });

  // Replace entire settings
  router.put('/:name/secrets', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    const { settings } = req.body;
    if (!settings || typeof settings !== 'object') {
      return res.status(400).json({ ok: false, error: 'Request body must include settings object' });
    }

    // Validate secrets keys
    if (settings.secrets) {
      for (const key of Object.keys(settings.secrets)) {
        const err = validateSecretKey(key);
        if (err) return res.status(400).json({ ok: false, error: err });
      }
    }

    // Validate network rules
    if (settings.network) {
      const err = validateNetworkRules(settings.network);
      if (err) return res.status(400).json({ ok: false, error: err });
    }

    writeSettings(config, agent.name, settings);
    res.json({ ok: true });
  });

  // Add/update env var
  router.patch('/:name/secrets/env/:key', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    const { value } = req.body;
    if (value === undefined) {
      return res.status(400).json({ ok: false, error: 'Request body must include value' });
    }

    updateEnvVar(config, agent.name, req.params.key, value);
    res.json({ ok: true });
  });

  // Remove env var
  router.delete('/:name/secrets/env/:key', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    removeEnvVar(config, agent.name, req.params.key);
    res.json({ ok: true });
  });

  // Add/update secret (value optional — omit to keep existing)
  router.patch('/:name/secrets/secret/:key', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    const err = validateSecretKey(req.params.key);
    if (err) return res.status(400).json({ ok: false, error: err });

    const { value, hosts } = req.body;
    updateSecret(config, agent.name, req.params.key, { value, hosts });
    res.json({ ok: true });
  });

  // Remove secret
  router.delete('/:name/secrets/secret/:key', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    removeSecret(config, agent.name, req.params.key);
    res.json({ ok: true });
  });

  // Replace network rules
  router.put('/:name/secrets/network', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    const { rules } = req.body;
    const err = validateNetworkRules(rules);
    if (err) return res.status(400).json({ ok: false, error: err });

    updateNetworkRules(config, agent.name, rules);
    res.json({ ok: true });
  });

  // Apply secrets (restart mitmproxy)
  router.post('/:name/secrets/apply', (req, res) => {
    const agent = config.agents[req.params.name];
    if (!agent) {
      return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
    }

    const compose = ['compose', ...composeArgs(config, agent.name, agent.deployment)];

    // Restart mitmproxy (picks up new secret values and host rules)
    execFile('docker', [...compose, 'restart', 'mitmproxy'], { encoding: 'utf8', timeout: 60000 }, (mitmErr, mitmOut, mitmStderr) => {
      if (mitmErr) {
        return res.status(500).json({ ok: false, error: (mitmStderr || mitmErr.message).trim() });
      }

      // Restart agent container too (picks up new/removed placeholders in sandcat.env)
      execFile('docker', [...compose, 'restart', 'agent'], { encoding: 'utf8', timeout: 60000 }, (agentErr, agentOut, agentStderr) => {
        if (agentErr) {
          return res.status(500).json({ ok: false, error: `mitmproxy restarted but agent restart failed: ${(agentStderr || agentErr.message).trim()}` });
        }
        res.json({ ok: true, output: 'Restarted mitmproxy and agent' });
      });
    });
  });

  return router;
}
