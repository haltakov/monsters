// Run the migrations packaged with this release before opening any sockets.
const { spawn } = require('node:child_process');
const { join } = require('node:path');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const migration = spawn(process.execPath, [
  require.resolve('prisma/build/index.js'), 'migrate', 'deploy',
], { stdio: 'inherit', shell: false });
let stopping = false;
function stop(signal) {
  stopping = true;
  migration.kill(signal);
}
const term = () => stop('SIGTERM');
const interrupt = () => stop('SIGINT');
process.once('SIGTERM', term);
process.once('SIGINT', interrupt);
migration.once('error', () => {
  console.error('Unable to launch Prisma');
  process.exit(1);
});
migration.once('close', (code, signal) => {
  process.removeListener('SIGTERM', term);
  process.removeListener('SIGINT', interrupt);
  if (stopping || code !== 0 || signal) {
    console.error('Migration failed or interrupted. Startup cancelled.');
    process.exit(code || 1);
  }
  require(join(__dirname, 'dist/src/main.js'));
});
