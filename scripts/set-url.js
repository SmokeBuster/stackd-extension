// Usage: node scripts/set-url.js https://your-project.vercel.app
const fs = require('fs');
const path = require('path');
const url = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https:\/\/[a-z0-9.-]+$/i.test(url)) {
  console.error('Give the https address of your backend, e.g. https://stackd-api.vercel.app');
  process.exit(1);
}
const file = name => path.join(__dirname, '..', name);
const config = fs.readFileSync(file('config.js'), 'utf8').replace(/const STACKD_API = '.*';/, `const STACKD_API = '${url}';`);
fs.writeFileSync(file('config.js'), config);
const manifest = JSON.parse(fs.readFileSync(file('manifest.json'), 'utf8'));
manifest.host_permissions = [`${url}/*`];
fs.writeFileSync(file('manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Extension now points to ' + url);
