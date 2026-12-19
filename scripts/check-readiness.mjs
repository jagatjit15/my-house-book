// Use a dedicated local emulator. The rules test replaces its demo-hk policy.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const tests = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'tests/*.test.js'], {
  cwd, encoding: 'utf8',
  env: { ...process.env, FIRESTORE_EMULATOR_HOST: '127.0.0.1:8198' }
});
process.stdout.write(tests.stdout || '');
process.stderr.write(tests.stderr || '');
if (tests.status !== 0 || !/^# skipped 0\s*$/m.test(tests.stdout) ||
    !/^ok \d+ - household boundaries/m.test(tests.stdout)) {
  console.error('Tests failed, skipped or missing. Check the demo-hk emulator on port 8198.');
  process.exit(1);
}

for (const command of ['npm run lint', 'npm run build', 'npm audit --omit=dev --audit-level=high']) {
  const result = spawnSync(command, { cwd, stdio: 'inherit', shell: true });
  if (result.status !== 0) {
    console.error('Readiness check failed:', command);
    process.exit(1);
  }
}
console.log('Automated checks passed. Complete the manual checks in PRODUCTION_READINESS.md.');
