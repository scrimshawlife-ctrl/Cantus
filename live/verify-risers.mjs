// Keep the memory-intensive dense runs sequential. No archive download.
import { execFileSync } from 'node:child_process';
const run = (script, ...args) =>
    execFileSync(process.execPath, ['live/' + script + '.mjs', ...args, '--check'], {
        stdio: 'inherit',
    });
const quick = process.argv.includes('--summary-only');
const finite = process.argv.includes('--finite');
for (const method of finite ? [['--finite']] : [[], ['--refined'], ['--ensemble']]) {
    if (!quick) {
        for (const source of ['s1', 's2']) {
            for (const size of [[], ['--repeat'], ['--dense']]) {
                run('directional-predict', source, ...method, ...size);
            }
        }
        run('directional-predict', 'other', ...method);
    }
    run('directional-check', ...method);
}
if (!quick)
    for (const source of ['s1', 's2'])
        for (const mode of finite ? ['finite'] : ['aperture', 'directional', 'edges', 'ensemble'])
            run('reciprocity-check', source, mode);
