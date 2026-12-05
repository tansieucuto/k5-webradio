// node test/run-all.mjs : runs every round-trip test
import { readdirSync } from 'fs';
import { execFileSync } from 'child_process';
for (const f of readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.test.mjs')).sort()) {
  console.log(`\n== ${f}`);
  console.log(execFileSync(process.execPath, [new URL(f, import.meta.url).pathname], { encoding: 'utf8' }).trim());
}
