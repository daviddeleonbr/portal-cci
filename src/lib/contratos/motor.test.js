// Liga o teste do motor de cláusulas (motor.test.mjs, Node puro com mini-assert
// próprio) ao `npm test`. Antes ele ficava fora do include do Vitest
// (src/**/*.test.js) e só rodava à mão. O script continua rodando sozinho:
//   node src/lib/contratos/motor.test.mjs
import { test, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

test('motor de cláusulas: cenários A–K (motor.test.mjs)', () => {
  const script = fileURLToPath(new URL('./motor.test.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  if (r.status !== 0) console.error(r.stdout, r.stderr);
  expect(r.status).toBe(0);
  expect(r.stdout).toMatch(/Todos os cenários passaram/);
});
