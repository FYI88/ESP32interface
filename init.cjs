const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const filename = path.join(__dirname, 'GuardianWiFi', 'Pairing.h')
const key = crypto.randomBytes(32).toString('hex')
if (fs.existsSync(filename)) {
  console.log('Keeping existing Pairing.h. No credentials changed.')
} else {
  fs.writeFileSync(filename, 'static const char PAIR[]="' + key + '";\n', {flag:'wx', mode:0o600})
  console.log('Pairing.h created. Keep it private and compile the sketch from this folder.')
}
