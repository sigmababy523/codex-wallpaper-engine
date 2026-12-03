import { preflight } from '../server/connect.mjs';
const p = preflight();
console.log(JSON.stringify({ connected: p.connected, source: p.source, configured: p.configured, libs: p.libraries.slice(0, 4), uploadCount: p.uploadCount, uploadDir: p.uploadDir }, null, 2));
