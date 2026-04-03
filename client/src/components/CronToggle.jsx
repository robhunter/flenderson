import React, { useState, useEffect } from 'react';
import { fetchJson } from '../api.js';

export default function CronToggle({ agentName }) {
  const [enabled, setEnabled] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchJson(`/api/agents/${agentName}/cron/status`).then(data => {
      if (data.ok) {
        setEnabled(data.enabled);
        setSchedule(data.schedule);
      }
      setLoading(false);
    });
  }, [agentName]);

  async function toggle() {
    setLoading(true);
    const data = await fetchJson(`/api/agents/${agentName}/cron/toggle`, { method: 'POST' });
    if (data.ok) setEnabled(data.enabled);
    setLoading(false);
  }

  if (loading && enabled === null) return <span className="loading">Loading cron...</span>;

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
        <div style={{ fontSize: '13px' }}>{enabled ? 'Cron enabled' : 'Cron disabled'}</div>
        {schedule && <div className="cron-info">{schedule}</div>}
      </div>
    </div>
  );
}
