const fs = require('node:fs');
const path = require('node:path');

const backendUrl = (process.env.SENTRY_API_URL || '').trim();
if (!backendUrl) {
  throw new Error('Set SENTRY_API_URL in the Netlify environment to the Render HTTPS URL.');
}

let parsedUrl;
try {
  parsedUrl = new URL(backendUrl);
} catch {
  throw new Error('SENTRY_API_URL must be a valid HTTPS URL.');
}

if (
  parsedUrl.protocol !== 'https:' ||
  parsedUrl.username ||
  parsedUrl.password ||
  parsedUrl.pathname !== '/' ||
  parsedUrl.search ||
  parsedUrl.hash
) {
  throw new Error('SENTRY_API_URL must be an HTTPS origin without paths or credentials.');
}

const frontendDirectory = path.join(
  __dirname,
  'crowd-anomaly-detection (1)',
  'crowd-anomaly-detection',
  'frontend',
);
const runtimeConfig = path.join(frontendDirectory, 'runtime-config.js');
fs.writeFileSync(
  runtimeConfig,
  `window.SENTRY_API_URL = ${JSON.stringify(parsedUrl.origin)};\n`,
  'utf8',
);
