import React, { useState, useEffect, useRef } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { fetchJson, connectSSE } from '../api.js';
import CronToggle from '../components/CronToggle.jsx';
import LogStream from '../components/LogStream.jsx';
import SecretsEditor from '../components/SecretsEditor.jsx';

export default function AgentDetail() {
  const { name } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [agent, setAgent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('overview');
  const [actionStatus, setActionStatus] = useState('');
  const [rebuildLines, setRebuildLines] = useState([]);
  const [rebuilding, setRebuilding] = useState(false);
  const [claudeAuth, setClaudeAuth] = useState(null);
  const [frameworkStatus, setFrameworkStatus] = useState('');
  const [frameworkSteps, setFrameworkSteps] = useState([]);
  const rebuildRef = useRef(null);

  async function loadAgent() {
    try {
      const data = await fetchJson(`/api/agents/${name}`);
      if (data.ok) {
        setAgent(data.agent);
        setError(null);
      } else {
        setError(data.error);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAgent();
    fetchJson(`/api/agents/${name}/claude/status`).then(data => {
      if (data.ok) setClaudeAuth(data.claude);
    }).catch(() => {});
    const interval = setInterval(loadAgent, 30000);
    return () => clearInterval(interval);
  }, [name]);

  // Auto-connect to rebuild job if navigated from dashboard restart
  useEffect(() => {
    const jobId = searchParams.get('rebuild');
    if (jobId && name) {
      setRebuilding(true);
      setRebuildLines([]);
      setActionStatus('Rebuilding...');
      connectSSE(`/api/agents/${name}/rebuild/${jobId}`, {
        onData: (data) => setRebuildLines(prev => [...prev, data]),
        onDone: (data) => {
          setRebuilding(false);
          setActionStatus(data.exitCode === 0 ? 'Rebuild complete' : `Rebuild failed (exit ${data.exitCode})`);
          loadAgent();
        },
        onError: (msg) => {
          setRebuilding(false);
          setActionStatus(`Error: ${msg}`);
        },
      });
      setSearchParams({}, { replace: true });
    }
  }, [name, searchParams]);

  async function handleLifecycle(op) {
    setActionStatus(`${op}ing...`);
    const res = await fetchJson(`/api/agents/${name}/${op}`, { method: 'POST' });
    setActionStatus(res.ok ? `${op} complete` : `Error: ${res.error}`);
    setTimeout(() => { setActionStatus(''); loadAgent(); }, 2000);
  }

  function handleCycle() {
    setRebuildLines([]);
    setActionStatus('Running cycle...');
    connectSSE(`/api/agents/${name}/cycle/run`, {
      method: 'POST',
      onData: (data) => setRebuildLines(prev => [...prev, data]),
      onDone: (data) => {
        setActionStatus(data.exitCode === 0 ? 'Cycle complete' : `Cycle failed (exit ${data.exitCode})`);
        loadAgent();
      },
      onError: (msg) => setActionStatus(`Error: ${msg}`),
    });
  }

  async function handleUpdateFramework() {
    setFrameworkStatus('Updating...');
    setFrameworkSteps([]);
    const res = await fetchJson(`/api/agents/${name}/update-framework`, { method: 'POST' });
    setFrameworkSteps(res.steps || []);
    if (res.ok) {
      setFrameworkStatus(res.updated ? `Updated to ${res.commit?.slice(0, 7)}` : 'Already up to date');
    } else {
      setFrameworkStatus(res.rolledBack ? 'Rolled back' : `Error: ${res.error}`);
    }
    loadAgent();
  }

  function handleRebuild() {
    setRebuilding(true);
    setRebuildLines([]);
    fetchJson(`/api/agents/${name}/rebuild`, { method: 'POST' }).then(res => {
      if (!res.ok) {
        setRebuilding(false);
        setActionStatus(`Error: ${res.error}`);
        return;
      }
      connectSSE(`/api/agents/${name}/rebuild/${res.jobId}`, {
        onData: (data) => setRebuildLines(prev => [...prev, data]),
        onDone: (data) => {
          setRebuilding(false);
          setActionStatus(data.exitCode === 0 ? 'Rebuild complete' : `Rebuild failed (exit ${data.exitCode})`);
          loadAgent();
        },
        onError: (msg) => {
          setRebuilding(false);
          setActionStatus(`Error: ${msg}`);
        },
      });
    });
  }

  useEffect(() => {
    if (rebuildRef.current) {
      rebuildRef.current.scrollTop = rebuildRef.current.scrollHeight;
    }
  }, [rebuildLines]);

  if (loading) return <div className="loading">Loading agent...</div>;
  if (error) return <div className="error-msg">Error: {error}</div>;
  if (!agent) return <div className="error-msg">Agent not found</div>;

  const status = agent.status || {};
  const containers = status.containers || [];

  const tabs = ['overview'];
  if (agent.hasSecrets) tabs.push('secrets');
  tabs.push('logs');

  return (
    <div>
      <div className="agent-detail-header">
        <Link to="/" className="back-link">&larr; Back</Link>
        <span className="agent-detail-name">{agent.displayName}</span>
        <span className="agent-card-badge">{agent.deployment}</span>
      </div>

      <div className="tabs">
        {tabs.map(t => (
          <button
            key={t}
            className={`tab ${tab === t ? 'active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div>
          <div className="overview-section">
            <h3>Actions</h3>
            <div className="overview-actions">
              <button className="btn btn-primary" onClick={handleRebuild} disabled={rebuilding}>
                {rebuilding ? 'Restarting...' : 'Restart'}
              </button>
              <button className="btn btn-danger" onClick={() => handleLifecycle('stop')}>Stop</button>
              <button className="btn" onClick={() => handleLifecycle('start')}>Start</button>
              <button className="btn" onClick={handleCycle}>Run Cycle</button>
              <button
                className="btn"
                onClick={handleUpdateFramework}
                disabled={frameworkStatus === 'Updating...'}
              >
                {frameworkStatus === 'Updating...' ? 'Updating...' : 'Update Framework'}
              </button>
              {agent.portalUrl && (
                <a className="btn" href={agent.portalUrl} target="_blank" rel="noopener noreferrer">
                  Open Portal
                </a>
              )}
            </div>
            {actionStatus && <div className="cron-info">{actionStatus}</div>}
            {frameworkStatus && (
              <div style={{ marginTop: 8 }}>
                <div className="cron-info">{frameworkStatus}</div>
                {frameworkSteps.length > 0 && (
                  <div className="log-viewer" style={{ marginTop: 6, maxHeight: 200 }}>
                    {frameworkSteps.map((step, i) => (
                      <div key={i} className="log-line">{step}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="overview-section">
            <h3>Cron Schedule</h3>
            <CronToggle agentName={name} />
          </div>

          <div className="overview-section">
            <h3>Info</h3>
            <dl className="overview-meta">
              <dt>Name</dt><dd>{agent.name}</dd>
              {agent.repo && <><dt>Repo</dt><dd>{agent.repo}</dd></>}
              <dt>Port</dt><dd>{agent.port || 'N/A'}</dd>
              <dt>Deployment</dt><dd>{agent.deployment}</dd>
              <dt>Secrets</dt><dd>{agent.hasSecrets ? 'Yes' : 'No'}</dd>
              <dt>Stack</dt><dd>{agent.hasStack ? 'Yes' : 'No'}</dd>
              <dt>Claude</dt>
              <dd>
                {claudeAuth === null ? (
                  <span style={{ color: '#8b949e' }}>checking...</span>
                ) : claudeAuth.loggedIn ? (
                  <span><span className="status-dot running" /> logged in{claudeAuth.email ? ` (${claudeAuth.email})` : ''}</span>
                ) : (
                  <span><span className="status-dot stopped" /> not logged in</span>
                )}
              </dd>
            </dl>
          </div>

          <div className="overview-section">
            <h3>Containers</h3>
            {containers.length > 0 ? (
              <table className="container-table">
                <thead>
                  <tr><th>Service</th><th>Name</th><th>State</th><th>Status</th><th>Health</th></tr>
                </thead>
                <tbody>
                  {containers.map(c => (
                    <tr key={c.name}>
                      <td>{c.service}</td>
                      <td>{c.name}</td>
                      <td>
                        <span className={`status-dot ${c.state === 'running' ? 'running' : 'stopped'}`} />
                        {' '}{c.state}
                      </td>
                      <td>{c.status}</td>
                      <td>{c.health || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="cron-info">{status.error || 'No containers found'}</div>
            )}
          </div>

          {rebuildLines.length > 0 && (
            <div className="overview-section rebuild-log">
              <h3>Build Output</h3>
              <div className="log-viewer" ref={rebuildRef}>
                {rebuildLines.map((line, i) => (
                  <div key={i} className={`log-line ${line.source}`}>{line.line}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'secrets' && <SecretsEditor agentName={name} />}
      {tab === 'logs' && <LogStream agentName={name} />}
    </div>
  );
}
