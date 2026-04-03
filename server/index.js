import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { load } from './lib/config.js';
import { discoverAll } from './lib/discovery.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load config
const configPath = process.argv[2] || path.join(__dirname, '..', 'flenderson.yaml');
let config;
try {
  config = load(configPath);
} catch (err) {
  console.error(`Failed to load config: ${err.message}`);
  process.exit(1);
}

// Discover agents
const agents = discoverAll(config);
config.agents = agents;

// Create Express app
const app = express();
app.use(express.json());

// --- API Routes ---

// List all agents with discovery data
app.get('/api/agents', (req, res) => {
  const agentList = Object.values(config.agents).map(agent => ({
    name: agent.name,
    displayName: agent.displayName,
    port: agent.port,
    deployment: agent.deployment,
    controllable: agent.controllable,
    portalUrl: agent.portalUrl,
    cronSchedule: agent.cronSchedule,
    hasSecrets: agent.hasSecrets,
    hasStack: agent.hasStack,
  }));
  res.json({ ok: true, agents: agentList });
});

// Single agent detail
app.get('/api/agents/:name', (req, res) => {
  const agent = config.agents[req.params.name];
  if (!agent) {
    return res.status(404).json({ ok: false, error: `Unknown agent: ${req.params.name}` });
  }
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
    },
  });
});

// --- Static Files (React build) ---

const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));

// SPA fallback — serve index.html for all non-API routes
app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

// --- Start Server ---

const { host, port } = config.listen;
app.listen(port, host, () => {
  console.log(`Flenderson listening on ${host}:${port}`);
  console.log(`Managing ${Object.keys(config.agents).length} agents`);
});
