// Publish an explicit allowlist, never firmware, pairing keys, or the local bridge.
const fs = require('node:fs');
const path = require('node:path');
const out = path.join(__dirname, 'public');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(__dirname, 'index.html'), path.join(out, 'index.html'));
console.log('Built static dashboard: public/index.html');
