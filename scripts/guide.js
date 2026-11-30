/** Génère docs/GUIDE.md (Ronins) et docs/GUIDE-STAFF.md (staff) à partir des commandes du bot : npm run guide */
process.env.RONIN_DATA_DIR ??= require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'ronin-guide-'));
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'docs');
fs.mkdirSync(dir, { recursive: true });
const guide = require('../src/guide');
for (const [file, audience] of [['GUIDE.md', 'member'], ['GUIDE-STAFF.md', 'staff']]) {
  fs.writeFileSync(path.join(dir, file), guide.markdown(audience));
  console.log(`📖 docs/${file} généré`);
}
process.exit(0);
