import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const launcher = resolve('Start Cantus.command');

test(
    'Classic launcher skips a python3 without Tk for a versioned Python with Tk',
    { skip: process.platform === 'win32' },
    async () => {
        const bin = await mkdtemp(join(tmpdir(), 'cantus-launcher-'));
        try {
            // Homebrew's default python3 cannot import tkinter.
            await writeFile(join(bin, 'python3'), '#!/bin/sh\nexit 1\n');
            // A second interpreter that has Tk reports how it was started.
            await writeFile(
                join(bin, 'python3.15'),
                '#!/bin/sh\nif [ "$1" = "-c" ]; then exit 0; fi\nprintf \'%s\\n\' "$0" "$@"\n',
            );
            await chmod(join(bin, 'python3'), 0o755);
            await chmod(join(bin, 'python3.15'), 0o755);
            const run = spawnSync('/bin/sh', [launcher], {
                env: { PATH: `${bin}:/usr/bin:/bin` },
                encoding: 'utf8',
            });
            assert.equal(run.status, 0, run.stderr);
            assert.deepEqual(run.stdout.trimEnd().split('\n'), [
                join(bin, 'python3.15'),
                '-B',
                join(resolve('.'), 'Cantus.pyw'),
            ]);
        } finally {
            await rm(bin, { recursive: true, force: true });
        }
    },
);
