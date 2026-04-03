import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';

/**
 * Enrich agent config entries with data read from agent.yaml and portal.config.json.
 * Returns a new agents map with additional fields populated.
 */
export function discoverAll(config) {
  const enriched = {};
  for (const [name, agent] of Object.entries(config.agents)) {
    enriched[name] = discoverAgent(agent, config);
  }
  return enriched;
}

function discoverAgent(agent, config) {
  const result = { ...agent };

  // Read agent.yaml
  const agentYamlPath = path.join(agent.dir, 'agent.yaml');
  if (fs.existsSync(agentYamlPath)) {
    try {
      const agentYaml = yaml.load(fs.readFileSync(agentYamlPath, 'utf8'));
      result.port = agentYaml.port || null;
      result.cronSchedule = agentYaml['cron-schedule'] || null;
      result.cronFile = agentYaml['cron-file'] || null;
      result.lockFile = agentYaml['lock-file'] || null;
      result.repo = agentYaml.repo || null;
    } catch {
      result.agentYamlError = `Failed to parse ${agentYamlPath}`;
    }
  } else {
    result.agentYamlError = `Not found: ${agentYamlPath}`;
  }

  // Read portal.config.json
  const portalConfigPath = path.join(agent.dir, 'portal.config.json');
  if (fs.existsSync(portalConfigPath)) {
    try {
      const portalConfig = JSON.parse(fs.readFileSync(portalConfigPath, 'utf8'));
      result.displayName = portalConfig.name || agent.name;
      result.features = portalConfig.features || {};
      result.sidebar = portalConfig.sidebar || {};
      result.authors = portalConfig.authors || {};
    } catch {
      result.portalConfigError = `Failed to parse ${portalConfigPath}`;
    }
  } else {
    result.displayName = agent.name;
  }

  // Build portal URL
  const host = config.portalHost || 'http://localhost';
  result.portalUrl = result.port ? `${host}:${result.port}` : null;

  // Check for Sandcat secrets
  const secretsPath = path.join(config.secretsRoot, agent.name, 'settings.json');
  result.hasSecrets = fs.existsSync(secretsPath);

  // Check for Sandcat stack
  const stackPath = path.join(config.stacksRoot, agent.name, 'docker-compose.yml');
  result.hasStack = fs.existsSync(stackPath);

  return result;
}
