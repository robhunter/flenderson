import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchJson } from '../api.js';
import { harnessLabel } from './HarnessSelect.jsx';

function formatNextRun(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  const now = new Date();
  const diffMs = d - now;
  if (diffMs < 0) return null;
  const diffMins = Math.round(diffMs / 60000);
  if (diffMins < 60) return `in ${diffMins}m`;
  const diffHours = Math.floor(diffMins / 60);
  const remainMins = diffMins % 60;
  if (diffHours < 24) return `in ${diffHours}h ${remainMins}m`;
  const diffDays = Math.floor(diffHours / 24);
  return `in ${diffDays}d ${diffHours % 24}h`;
}

export default function AgentCard({ agent, onRefresh }) {
  const navigate = useNavigate();
  const [actionStatus, setActionStatus] = useState('');
  const [cronEnabled, setCronEnabled] = useState(null);
  const [cronLoading, setCronLoading] = useState(false);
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

  // Load cron status for running agents
  useEffect(() => {
    if (total > 0) {
      fetchJson(`/api/agents/${agent.name}/cron/status`).then(data => {
        if (data.ok) setCronEnabled(data.enabled);
      }).catch(() => {});
    }
  }, [agent.name, total]);

  async function handleRestart(e) {
    e.stopPropagation();
    setActionStatus('Rebuilding...');
    const res = await fetchJson(`/api/agents/${agent.name}/rebuild`, { method: 'POST' });
    if (res.ok) {
      navigate(`/agents/${agent.name}?rebuild=${res.jobId}`);
    } else {
      setActionStatus(`Error: ${res.error}`);
      setTimeout(() => setActionStatus(''), 3000);
    }
  }

  async function handleCronToggle(e) {
    e.stopPropagation();
    setCronLoading(true);
    const data = await fetchJson(`/api/agents/${agent.name}/cron/toggle`, { method: 'POST' });
    if (data.ok) setCronEnabled(data.enabled);
    setCronLoading(false);
  }

  const nextRunText = agent.cronNextRun ? formatNextRun(agent.cronNextRun) : null;

  return (
    <div className="agent-card" onClick={() => navigate(`/agents/${agent.name}`)}>
      <div className="agent-card-header">
        <span className={`status-dot ${statusClass}`} />
        <span className="agent-card-name">{agent.displayName}</span>
        <span className="agent-card-badge">{agent.deployment}</span>
        {agent.harness?.switchable && (
          <span
            className={`agent-card-badge ${agent.harness.selected !== agent.harness.defaultType ? 'harness-override' : ''}`}
            title="Harness the next cycle runs"
          >
            {harnessLabel(agent.harness.selected)}
          </span>
        )}
      </div>
      <div className="agent-card-status">
        {actionStatus || statusText}
      </div>
      {agent.cronSchedule && (
        <div className="agent-card-cron">
          <label className="toggle-switch" style={{ transform: 'scale(0.8)', marginRight: 4 }} onClick={e => e.stopPropagation()}>
            <input
              type="checkbox"
              checked={cronEnabled || false}
              onChange={handleCronToggle}
              disabled={cronLoading || cronEnabled === null}
            />
            <span className="toggle-slider" />
          </label>
          <span>{agent.cronSchedule}</span>
          {cronEnabled && nextRunText && (
            <span style={{ color: '#8b949e', marginLeft: 6 }}>{nextRunText}</span>
          )}
        </div>
      )}
      <div className="agent-card-actions">
        {total > 0 && (
          <button
            className="btn btn-sm"
            onClick={handleRestart}
            disabled={!!actionStatus}
          >
            Restart
          </button>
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
