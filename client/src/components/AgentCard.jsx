import React from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchJson } from '../api.js';

export default function AgentCard({ agent, onRefresh }) {
  const navigate = useNavigate();
  const status = agent.status || {};
  const containers = status.containers || [];
  const running = containers.filter(c => c.state === 'running').length;
  const total = containers.length;

  let statusClass = 'stopped';
  if (running === total && total > 0) statusClass = 'running';
  else if (running > 0) statusClass = 'partial';

  const statusText = total > 0
    ? `${running}/${total} running`
    : (status.error ? 'not deployed' : 'unknown');

  async function handleRestart(e) {
    e.stopPropagation();
    await fetchJson(`/api/agents/${agent.name}/restart`, { method: 'POST' });
    onRefresh?.();
  }

  return (
    <div className="agent-card" onClick={() => navigate(`/agents/${agent.name}`)}>
      <div className="agent-card-header">
        <span className={`status-dot ${statusClass}`} />
        <span className="agent-card-name">{agent.displayName}</span>
        <span className="agent-card-badge">{agent.deployment}</span>
      </div>
      <div className="agent-card-status">{statusText}</div>
      {agent.cronSchedule && (
        <div className="agent-card-cron">cron: {agent.cronSchedule}</div>
      )}
      <div className="agent-card-actions">
        {total > 0 && (
          <button className="btn btn-sm" onClick={handleRestart}>Restart</button>
        )}
        {agent.portalUrl && (
          <a
            className="btn btn-sm"
            href={agent.portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={e => e.stopPropagation()}
          >
            Portal
          </a>
        )}
      </div>
    </div>
  );
}
