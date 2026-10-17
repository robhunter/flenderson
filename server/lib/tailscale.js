import { execFile } from 'child_process';

/**
 * The local URL tailscale serve should proxy to, given the address Flenderson
 * is bound to. Wildcard binds are reached via 127.0.0.1; a specific bind
 * address is used as-is, so a 127.0.0.1-only server isn't missed when
 * "localhost" resolves to ::1.
 */
export function serveTarget(host, port) {
  if (!host || host === '0.0.0.0' || host === '::') return `http://127.0.0.1:${port}`;
  return host.includes(':') ? `http://[${host}]:${port}` : `http://${host}:${port}`;
}

/**
 * Enable tailscale serve for a port.
 * Runs: sudo tailscale serve --bg --https <port> <serveTarget(host, port)>
 */
export function serveOn(port, host) {
  return new Promise((resolve, reject) => {
    execFile('sudo', [
      'tailscale', 'serve', '--bg', `--https=${port}`, serveTarget(host, port),
    ], { encoding: 'utf8', timeout: 15000 }, (err, stdout, stderr) => {
      if (err) {
        console.error(`[tailscale] Failed to enable serve on port ${port}: ${stderr.trim() || err.message}`);
        return resolve(false); // don't crash on failure
      }
      console.log(`[tailscale] Serving port ${port} via HTTPS`);
      resolve(true);
    });
  });
}

/**
 * Disable tailscale serve for a port.
 * Runs: sudo tailscale serve --https=<port> off
 */
export function serveOff(port) {
  return new Promise((resolve, reject) => {
    execFile('sudo', [
      'tailscale', 'serve', `--https=${port}`, 'off',
    ], { encoding: 'utf8', timeout: 15000 }, (err, stdout, stderr) => {
      if (err) {
        // "handler does not exist" just means nothing was serving — not an error
        if (!(stderr || '').includes('handler does not exist')) {
          console.error(`[tailscale] Failed to disable serve on port ${port}: ${stderr.trim() || err.message}`);
        }
        return resolve(false);
      }
      console.log(`[tailscale] Stopped serving port ${port}`);
      resolve(true);
    });
  });
}
