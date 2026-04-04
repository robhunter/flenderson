import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { load } from './lib/config.js';
import { discoverAll } from './lib/discovery.js';
import { createAgentsRouter } from './routes/agents.js';
import { createSecretsRouter } from './routes/secrets.js';
import { createControllerRouter } from './routes/controller.js';
import { serveOn, serveOff } from './lib/tailscale.js';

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
app.use('/api/agents', createAgentsRouter(config));
app.use('/api/agents', createSecretsRouter(config));
app.use('/controller', createControllerRouter(config));

// --- Static Files (React build) ---
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));

// SPA fallback — serve index.html for all non-API routes
app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

// --- Start Server ---
async function start() {
  const { host, port } = config.listen;

  // Clear any existing tailscale serve on our port before binding
  if (config.tailscale) {
    await serveOff(port);
  }

  const server = app.listen(port, host, () => {
    console.log(`Flenderson listening on ${host}:${port}`);
    console.log(`Managing ${Object.keys(config.agents).length} agents`);

    if (config.tailscale) {
      serveOn(port);
    }
  });

  server.on('error', (err) => {
    console.error(`Server error: ${err.message}`);
  });
}

start();
