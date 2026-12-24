// Rebuild the checked-in Rust/Wasm artifact with the pinned offline toolchain.
// Normal site builds consume rust/artifacts/cantus_zip.wasm and do not need
// Cargo. Contributors can run this script after changing rust/ sources.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const rustRoot = resolve(here, '../rust');
const artifact = resolve(rustRoot, 'artifacts/cantus_zip.wasm');
const built = resolve(rustRoot, 'target/wasm32-unknown-unknown/release/cantus_wasm.wasm');
const cargo = process.env.CARGO || 'cargo';
const result = spawnSync(cargo, ['build', '--release', '--offline', '--locked', '-p', 'cantus-wasm'], {
    cwd: rustRoot,
    env: process.env,
    stdio: 'inherit',
});
if (result.error) {
    console.error(`Could not run ${cargo}: ${result.error.message}`);
    console.error('Install Rust 1.100.1 with the wasm32-unknown-unknown target, or put Cargo on PATH.');
    process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);

const bytes = readFileSync(built);
if (bytes.length < 8 || bytes.readUInt32LE(0) !== 0x6d736100) throw Error('Cargo did not emit a Wasm module');
mkdirSync(dirname(artifact), { recursive: true });
copyFileSync(built, artifact);
const sha256 = createHash('sha256').update(bytes).digest('hex');
writeFileSync(artifact + '.sha256', `${sha256}  cantus_zip.wasm\n`);
console.log(`Updated ${artifact}: ${statSync(artifact).size} bytes, sha256 ${sha256}`);
