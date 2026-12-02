const { spawnSync } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const vitest = path.join(path.dirname(require.resolve('vitest/package.json', { paths: [path.join(root, 'backend')] })), 'vitest.mjs');
const result = spawnSync(process.execPath, [vitest, 'run', '--config', 'vitest.config.mts'], { cwd: path.join(root, 'backend'), env: { ...process.env, RUN_DB_TESTS: '1', NODE_ENV: 'test' }, windowsHide: true, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
