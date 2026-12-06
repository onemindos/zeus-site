// Design mode: a second copy of the website on its own loopback port that restarts
// whenever a file in web/ changes. It reads the same running CMS as the main preview.
//   node --watch-path=web web/dev.mjs /absolute/runtime [port]
// Edit style.css or lib.mjs, refresh the browser, see the change. Nothing is written to the CMS.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createSite } from './server.mjs';
const folder = path.resolve(process.argv[2] || '');
const port = Number(process.argv[3] || 4321);
const filename = path.join(folder, 'web-private.json');
if (!process.argv[2] || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Usage: node --watch-path=web web/dev.mjs /absolute/runtime [port]');
if (statSync(filename).mode & 0o077) throw new Error('Runtime configuration must be private (mode 0600)');
const config = { ...JSON.parse(readFileSync(filename, 'utf8')), siteUrl: `http://127.0.0.1:${port}` };
createSite(config).listen(port, '127.0.0.1', () => console.log(`Design mode: http://127.0.0.1:${port} (restarts on every change in web/)`));
