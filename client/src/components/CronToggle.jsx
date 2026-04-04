import React, { useState, useEffect } from 'react';
import { fetchJson } from '../api.js';

function formatNextRun(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  const now = new Date();
  const diffMs = d - now;
  if (diffMs < 0) return null;
  const diffMins = Math.round(diffMs / 60000);
  if (diffMins < 60) return `next run in ${diffMins}m`;
  const diffHours = Math.floor(diffMins / 60);
  const remainMins = diffMins % 60;
  if (diffHours < 24) return `next run in ${diffHours}h ${remainMins}m`;
  const diffDays = Math.floor(diffHours / 24);
  return `next run in ${diffDays}d ${diffHours % 24}h`;
}

export default function CronToggle({ agentName }) {
  const [enabled, setEnabled] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [nextRun, setNextRun] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchJson(`/api/agents/${agentName}/cron/status`).then(data => {
      if (data.ok) {
        setEnabled(data.enabled);
        setSchedule(data.schedule);
        setNextRun(data.nextRun);
      }
      setLoading(false);
    });
  }, [agentName]);

  async function toggle() {
    setLoading(true);
    const data = await fetchJson(`/api/agents/${agentName}/cron/toggle`, { method: 'POST' });
    if (data.ok) {
      setEnabled(data.enabled);
      // Re-fetch to get updated nextRun
      const status = await fetchJson(`/api/agents/${agentName}/cron/status`);
      if (status.ok) setNextRun(status.nextRun);
    }
    setLoading(false);
  }

  if (loading && enabled === null) return <span className="loading">Loading cron...</span>;

  const nextRunText = enabled ? formatNextRun(nextRun) : null;

  return (
    <div className="cron-toggle">
      <label className="toggle-switch">
        <input
          type="checkbox"
          checked={enabled || false}
          onChange={toggle}
          disabled={loading || enabled === null}
        />
        <span className="toggle-slider" />
      </label>
      <div>
        <div style={{ fontSize: '13px' }}>
          {enabled ? 'Cron enabled' : 'Cron disabled'}
          {nextRunText && <span style={{ color: '#8b949e', marginLeft: 8 }}>{nextRunText}</span>}
        </div>
        {schedule && <div className="cron-info">{schedule}</div>}
      </div>
    </div>
  );
}
