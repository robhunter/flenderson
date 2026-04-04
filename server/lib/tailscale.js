import { execFile } from 'child_process';

/**
 * Enable tailscale serve for a port.
 * Runs: sudo tailscale serve --bg --https <port> http://localhost:<port>
 */
export function serveOn(port) {
  return new Promise((resolve, reject) => {
    execFile('sudo', [
      'tailscale', 'serve', '--bg', `--https=${port}`, `http://localhost:${port}`,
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
