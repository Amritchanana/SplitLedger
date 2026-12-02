const fs = require('node:fs');
const path = require('node:path');

const clientPath = path.resolve(__dirname, '..', 'node_modules', 'whatsapp-web.js', 'src', 'Client.js');
const source = fs.readFileSync(clientPath, 'utf8');
const marker = "const loginRoute =\n                    window.location.pathname.startsWith('/login');";
const replacement = 'const loginRoute = true;';

if (source.includes(replacement)) process.exit(0);
if (!source.includes(marker)) {
  throw new Error('Unexpected whatsapp-web.js Client.js; refusing to apply the login event compatibility patch.');
}

fs.writeFileSync(clientPath, source.replace(marker, replacement), 'utf8');
