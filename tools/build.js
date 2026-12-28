// Builds index.html (dev: external module scripts) and dist/elemental-grand-prix.html (self-contained release).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), mods = require('./modules.json');
const files = [...mods.core, ...mods.browser];
const shell = fs.readFileSync(path.join(root, 'src/app/shell.html'), 'utf8');
fs.writeFileSync(path.join(root, 'index.html'), shell.replace('<!--SCRIPTS-->', files.map(f => `<script src="${f}"></script>`).join('\n')));
const inline = files.map(f => `<script>/* ${f} */\n${fs.readFileSync(path.join(root, f), 'utf8').replace(/<\/script/gi, '<\\/script')}\n</script>`).join('\n');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const out = path.join(root, 'dist/elemental-grand-prix.html');
fs.writeFileSync(out, shell.replace('<!--SCRIPTS-->', inline));
console.log('built', out, (fs.statSync(out).size / 1024).toFixed(1) + ' KB from', files.length, 'modules');
