// Render loss-independent motion at 30 ticks/s, then record the browser's
// actual stereo return along the same camera and source timeline.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
const seconds = 36,
    rate = 30;
await mkdir('reports', { recursive: true });
const browser = await chromium.launch({
    executablePath: process.env.CANTUS_CHROME || undefined,
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-networking'],
});
const fail = [];
const encoder = (args) =>
    spawn('ffmpeg', ['-nostdin', '-y', '-hide_banner', '-loglevel', 'error', ...args], {
        windowsHide: true,
        stdio: ['pipe', 'inherit', 'inherit'],
    });
let ff;
try {
    const p = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    p.on('pageerror', (e) => fail.push(e.message));
    await p.goto(pathToFileURL(path.resolve('Cantus.qa.html')).href + '?studies');
    await p.waitForSelector('#loading', { state: 'hidden' });
    await p.evaluate((duration) => {
        const a = window.cantus;
        a.changeStudy(1, { profile: 'high', volume: 0.9 }, 0);
        a.prefs.volume = 0.9;
        window.walk = (t) => {
            const u = Math.min(1, t / duration),
                s = u * u * (3 - 2 * u),
                sweep = Math.sin(Math.PI * s);
            Object.assign(a.pose, {
                x: -1.12 * Math.sin(2 * Math.PI * s),
                y: 1.82 + sweep * 0.63,
                z: -1.7 - 31.7 * s,
                pitch: 0.035 + 0.43 * s + 0.22 * Math.sin(s * Math.PI * 1.12),
                yaw: -0.132 * Math.sin(2 * Math.PI * s),
            });
            if (!a.sim.hall.walkable(a.pose.x, a.pose.z)) throw Error('Camera outside hall');
        };
    }, seconds);
    await p.waitForFunction(() => !cantus.queue.busy);
    ff = encoder([
        '-framerate',
        String(rate),
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-i',
        'pipe:0',
        '-an',
        '-vf',
        'scale=1600:900:flags=lanczos:out_color_matrix=bt709,format=yuv420p',
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-threads',
        '6',
        '-crf',
        '16',
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        'reports/take.mp4',
    ]);
    const encoded = once(ff, 'close');
    for (let i = 0; i < seconds * rate; i++) {
        const frame = await p.evaluate((i) => {
            const a = window.cantus,
                c = a.sim;
            if (i) c.step();
            window.walk(i / 30);
            a.view3d.setGeometry(a.meshHall(c.hall, c.config));
            a.view3d.draw(c, a.pose, a.prefs, 1.2);
            return a.view3d.canvas.toDataURL('image/jpeg', 0.965).split(',')[1];
        }, i);
        if (!ff.stdin.write(Buffer.from(frame, 'base64'))) await once(ff.stdin, 'drain');
        if (i % 180 === 0) console.log('Frames', i, 'of', seconds * rate);
    }
    ff.stdin.end();
    assert.equal((await encoded)[0], 0);
    ff = null;
    const result = await p.evaluate(async (seconds) => {
        const a = window.cantus;
        a.changeStudy(1, { profile: 'high', volume: 0.9 }, 0);
        a.prefs.volume = 0.9;
        window.walk(0);
        const engine = a.audio;
        // Warm the audio device under a silent transport and connect the capture tap.
        engine.connectWebAudio();
        await engine.ctx.resume();
        const tap = engine.ctx.createMediaStreamDestination();
        engine.output.connect(tap);
        const media = new MediaRecorder(tap.stream, {
            mimeType: 'audio/webm;codecs=opus',
            audioBitsPerSecond: 192000,
        });
        const chunks = [];
        media.ondataavailable = (e) => chunks.push(e.data);
        const end = new Promise((resolve) => (media.onstop = resolve));
        engine.update(a.sim.config, a.sim.acousticRoom(a.pose), a.pose);
        media.start();
        if (!(await engine.play(a.sim.config, 0))) throw Error(engine.error);
        let previous = 0,
            worstGap = 0;
        while (engine.position() < seconds) {
            const t = engine.position();
            worstGap = Math.max(worstGap, t - previous);
            previous = t;
            while (a.sim.tick < Math.floor(t * 30)) a.sim.step();
            window.walk(t);
            engine.update(a.sim.config, a.sim.acousticRoom(a.pose), a.pose);
            await new Promise((r) => setTimeout(r, 32));
        }
        media.stop();
        await end;
        const stats = engine.ctx.playbackStats?.underrunEvents ?? null;
        engine.pause();
        const data = new Uint8Array(await new Blob(chunks).arrayBuffer());
        let binary = '';
        for (let i = 0; i < data.length; i += 8192)
            binary += String.fromCharCode(...data.subarray(i, i + 8192));
        return { data: btoa(binary), stats, worstGap };
    }, seconds);
    await writeFile('reports/take.webm', Buffer.from(result.data, 'base64'));
    console.log('Room updates, longest gap (s)', result.worstGap, 'underruns', result.stats);
    const join = encoder([
        '-i',
        'reports/take.mp4',
        '-i',
        'reports/take.webm',
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-af',
        'afade=t=out:st=34:d=1.9',
        '-t',
        String(seconds),
        '-movflags',
        '+faststart',
        '-metadata',
        'title=Cantus | Cathedral of Harmonics',
        '-metadata',
        'comment=J. S. Bach, BWV 846. Cantus adaptation of Franz Kroll’s 1866 edition.',
        'reports/Cantus.mp4',
    ]);
    assert.equal((await once(join, 'close'))[0], 0);
    assert.deepEqual(fail, []);
} finally {
    if (ff) ff.stdin.end();
    await browser.close();
}
