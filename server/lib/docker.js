import { execFile } from 'child_process';
import path from 'path';

export function composeFile(config, agentName, deployment) {
  if (deployment === 'sandcat') {
    return path.join(config.stacksRoot, agentName, 'docker-compose.yml');
  }
  return null;
}

export function composeArgs(config, agentName, deployment) {
  const file = composeFile(config, agentName, deployment);
  if (!file) return [];
  return ['-f', file];
}

export function getStatus(config, agent) {
  return new Promise((resolve) => {
    const args = ['compose', ...composeArgs(config, agent.name, agent.deployment), 'ps', '-a', '--format', 'json'];
    execFile('docker', args, { encoding: 'utf8', timeout: 10000 }, (err, stdout, stderr) => {
      if (err) {
        return resolve({ running: false, error: stderr.trim() || err.message, containers: [] });
      }
      try {
        const containers = stdout.trim().split('\n')
          .filter(line => line.trim())
          .map(line => JSON.parse(line));
        resolve({
          running: containers.length > 0 && containers.every(c => c.State === 'running'),
          containers: containers.map(c => ({
            name: c.Name,
            service: c.Service,
            state: c.State,
            status: c.Status,
            health: c.Health || null,
          })),
        });
      } catch (parseErr) {
        resolve({ running: false, error: `Failed to parse docker output: ${parseErr.message}`, containers: [] });
      }
    });
  });
}

export function streamLogsArgs(config, agent, service, tail) {
  const args = ['compose', ...composeArgs(config, agent.name, agent.deployment), 'logs', '--follow'];
  if (tail) args.push('--tail', String(tail));
  if (service) args.push(service);
  return args;
}

export function lifecycleCommand(config, agent, operation) {
  return new Promise((resolve, reject) => {
    const ops = {
      restart: ['restart', 'agent'],
      stop: ['down'],
      start: ['up', '-d'],
    };
    const opArgs = ops[operation];
    if (!opArgs) return reject(new Error(`Unknown lifecycle operation: ${operation}`));

    const args = ['compose', ...composeArgs(config, agent.name, agent.deployment), ...opArgs];
    execFile('docker', args, { encoding: 'utf8', timeout: 60000 }, (err, stdout, stderr) => {
      if (err) {
        return resolve({ ok: false, error: stderr.trim() || err.message });
      }
      resolve({ ok: true, output: (stdout + stderr).trim() });
    });
  });
}

export function execArgs(config, agent, cmd) {
  return ['compose', ...composeArgs(config, agent.name, agent.deployment), 'exec', '-T', 'agent', ...cmd];
}

export function cycleArgs(config, agent) {
  // Inside the container, the framework is at /root/workspaces/agent-portal
  // and the agent dir is /root/<agent-name>
  // The cron environment prefix sources Sandcat profiles and NVM
  const containerFramework = '/root/workspaces/agent-portal';
  const containerAgentDir = `/root/${agent.name}`;
  const envSetup = [
    'for f in /etc/profile.d/sandcat-*.sh; do [ -r "$f" ] && . "$f"; done',
    'export NVM_DIR="$HOME/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"',
  ].join('; ');
  return execArgs(config, agent, [
    'bash', '-c',
    `${envSetup} && cd ${containerAgentDir} && bash ${containerFramework}/scripts/wake.sh ${containerAgentDir}`,
  ]);
}

export function rebuildScript(config, agent) {
  const scriptName = agent.deployment === 'sandcat' ? 'docker-compose-create.sh' : 'docker-create.sh';
  return {
    command: 'bash',
    args: [path.join(config.frameworkDir, 'scripts', scriptName), agent.dir],
  };
}

// In-memory job store for async rebuilds
const jobs = new Map();
let jobCounter = 0;

export function createJob(agentName) {
  const id = `rb-${++jobCounter}-${Date.now()}`;
  const job = { id, agent: agentName, status: 'running', output: [], startedAt: new Date().toISOString() };
  jobs.set(id, job);
  return job;
}

export function getJob(id) {
  return jobs.get(id) || null;
}
