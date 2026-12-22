// Run from the checkout with the fixture directory as the last argument.
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { krollExcerpt } from './score-source.mjs';

const folder = resolve('artifacts/cantus-2030/walk');
const source = resolve(process.argv[2] || 'reports/fixtures');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
await mkdir(folder, { recursive:true });
const [html,scan,pdf,wav,court] = await Promise.all(['Cantus Live.html', join(source,'loc-2.png'),
    join(source,'loc.pdf'),join(source,'pink.wav'),join(source,'court.wav')].map(path=>readFile(path)));
const server = createServer((req,res) => {
    if(req.url === '/favicon.ico') return res.writeHead(204).end();
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(html);
});
server.listen(0, '127.0.0.1');
await once(server,'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
    ...(process.env.CANTUS_CHROME ? { executablePath: process.env.CANTUS_CHROME } : { channel: 'chromium' }),
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-background-networking',
        ...(process.env.CANTUS_TEST_GL === 'software' ? ['--use-gl=angle', '--use-angle=swiftshader'] : [])],
});
const report = {browser:browser.version(),sha256:digest(html),cases:[]};
function tap() {
    window.samples2030 = {channels:[],processors:[],draws:0,paints:0,violations:[]};
    const a = samples2030;
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(other,...args) {
        if(other===this.context.destination) {
            // Tap both channels of the actual output, following the limiter.
            const splitter = this.context.createChannelSplitter(2);
            connect.call(this,splitter);
            a.channels = [0,1].map(i=>{
                const meter = this.context.createAnalyser();
                meter.fftSize = 4096;
                connect.call(splitter,meter,i);
                return meter;
            });
        }
        if (this instanceof AudioWorkletNode || this instanceof ScriptProcessorNode) a.processors.push(this.constructor.name);
        return connect.call(this,other,...args);
    };
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function(...args) {
        const v = draw.apply(this,args);
        if(this.canvas.id==='world-canvas') {
            if(document.querySelector('#world-experience').hidden) return v;
            if(!a.paints) a.readyMs = performance.now() - a.start;
            a.paints++;
        }
        return v;
    };
    for (const [type,methods] of [[window.GPURenderPassEncoder,['draw','drawIndexed','drawIndirect','drawIndexedIndirect']],
        [window.WebGL2RenderingContext,['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']]]) {
        if(!type) continue;
        for (const name of methods) {
            const original=type.prototype[name];
            if(original) type.prototype[name]=function(...args) {a.draws++;return original.apply(this,args)};
        }
    }
    document.addEventListener('securitypolicyviolation',e=>a.violations.push(e.effectiveDirective));
}
async function measure(page) {
    return page.evaluate(async()=>{
        const a=samples2030, next=()=>new Promise(r=>requestAnimationFrame(r));
        let last=await next(), draws=a.draws, shown=a.paints;
        const start=last;
        const frames=[];
        while(last-start<1800){
            const time=await next();
            frames.push(time-last);
            last=time;
        }
        const count=a.paints-shown;
        const calls=a.draws-draws;
        return {painted:count, drawCalls:calls, drawsPerFrame:+(calls/count).toFixed(2), ms:+(last-start).toFixed(2),
            fps:+(count*1000/(last-start)).toFixed(2),p95ms:+frames.sort((a,b)=>a-b)[Math.ceil(.95*frames.length)-1].toFixed(2)};
    });
}
async function walk(name, mime, bytes, mode='native') {
    const id = (name==='Pink.wav' ? 'steady' : name.split('.')[1])+'-'+mode;
    const local = mode==='file';
    const p=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
    p.setDefaultTimeout(20000);
    const row={id,source:name,sourceSha256:digest(bytes),mode,errors:[],requests:[],external:[],waypoints:[]};
    report.cases.push(row);
    p.on('console',m=>{if(m.type()==='error')row.errors.push('console '+m.text().slice(0,300))});
    p.on('pageerror',e=>row.errors.push('page '+e.message));
    p.on('request',r=>{
        if(!/^https?:/.test(r.url()))return;
        if (local || new URL(r.url()).origin!==origin)row.external.push(r.url());
        else row.requests.push(new URL(r.url()).pathname);
    });
    try {
        if(local) await p.context().setOffline(true);
        if(mode==='webgl') await p.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined}));
        await p.addInitScript(tap);
        await p.goto(local ? pathToFileURL(resolve('Cantus Live.html')).href : origin+'/live/');
        await p.locator('#aName').waitFor();
        // Create a real File from bytes delivered by the test runner. No URL
        // for score or recording data is exposed to the application.
        const transfer=await p.evaluateHandle(([name,type,encoded])=>{
            const data=new DataTransfer();
            data.items.add(new File([Uint8Array.fromBase64(encoded)],name,{type}));
            return data;
        },[name,mime,bytes.toString('base64')]);
        await p.evaluate(()=>{
            const a=samples2030;
            window.addEventListener('drop',()=>{
                a.start=performance.now();
                requestAnimationFrame(()=>{if(!document.querySelector('#drop-hint').hidden)a.feedbackMs=performance.now()-a.start});
            },{once:true,capture:true});
        });
        await p.locator('#hall').dispatchEvent('drop',{dataTransfer:transfer});
        await p.waitForFunction(()=>samples2030.paints>=2 || document.querySelector('#cm[open] #cm-status.error'));
        const info = await p.evaluate(()=>{
            const a=samples2030;
            return {paintMs:Math.round(a.readyMs), feedbackMs:Math.round(a.feedbackMs),
                title:document.querySelector('.cx-source-title')?.textContent,
                importDetails:document.querySelector('#cm-info')?.textContent, status:document.querySelector('#cm-status')?.textContent};
        });
        Object.assign(row,info);
        if(row.title!==name || !Number.isFinite(row.paintMs))throw Error('Missing hall for '+name+': '+row.status);
        const shot = label=>p.screenshot({path:join(folder,id+'-'+label+'.jpg'),quality:88});
        await shot('entry');
        const action = key=>p.locator('[data-cx="'+key+'"]').first().click();
        const panel = key=>action('drawer:'+key);
        if(name.endsWith('.wav')) {
            row.audition='Imported PCM';
        } else {
            // Inspect the imported model with the built-in 1866 reference.
            // The audition does not purport to reproduce the scan.
            row.audition='BWV 846 reference, Kroll 1866';
            await panel('acoustics');
            await action('audio-source:bwv-846');
            await action('close-drawer');
        }
        await action('audio-toggle');
        await p.waitForFunction(()=>samples2030.channels.length===2);
        const select = p.locator('[data-cx-stop]');
        const options = await select.locator('option').allTextContents();
        for (const station of ['South Paired Gallery','North Bright Crossing','West Lantern Reveal']) {
            if(!options.includes(station))throw Error('Station absent: '+station);
            await select.selectOption({label:station});
            await p.waitForTimeout(580);
            const receipt=await p.evaluate(()=>{
                const a=samples2030;
                const channels=a.channels.map(m=>{
                    const pcm = new Float32Array(m.fftSize);
                    m.getFloatTimeDomainData(pcm);
                    return {samples:pcm.length,finite:pcm.every(Number.isFinite),
                        rms:Math.sqrt(pcm.reduce((total,x)=>total+x*x,0)/pcm.length),
                        peak:Math.max(...pcm.map(Math.abs))};
                });
                return {room:document.querySelector('.cx-room-name').textContent,
                    position:document.querySelector('.cx-score input').valueAsNumber,
                    processor:a.processors.at(-1),channels};
            });
            row.waypoints.push({station,...receipt});
            if(name==='Court.wav' && mode==='native')await shot(station.split(' ')[0]);
        }
        if (name==='Court.wav') {
            if (!row.waypoints[2].room.includes('West Lantern')) row.errors.push('West lantern absent');
            await select.selectOption({label:'South Paired Gallery'});
            await p.waitForTimeout(250);
            await action('mode:follow-piece');
            row.pacing=await measure(p);
            await action('mode:free-walk');
            await action('here');
            await p.waitForTimeout(100);
            row.reversePosition=await p.locator('.cx-score input').evaluate(el=>el.valueAsNumber);
            if(!Number.isFinite(row.reversePosition) || row.reversePosition<=0)row.errors.push('No reverse seek');
            await panel('view');
            if(mode==='native'){
                await action('overlay:radiance');
                await p.waitForTimeout(250);
                await shot('radiance');
                await action('overlay:chladni');
                await p.waitForTimeout(250);
                await shot('relief');
                await action('overlay:none');
                const waiting = p.waitForEvent('download');
                await action('studio-still');
                const still=await waiting;
                const png=await readFile(await still.path());
                if(png.readUInt32BE()!==0x89504e47) throw Error('Missing PNG signature');
                row.still={width:png.readUInt32BE(16),height:png.readUInt32BE(20),bytes:png.length};
                await still.saveAs(join(folder,'Studio Still.png'));
            }
            await action('close-drawer');
        }
        await action('audio-toggle');
        const waiting = p.waitForEvent('download');
        await action('save-project');
        const download=await waiting;
        const zip=await readFile(await download.path());
        const files=unzipSync(zip), project=JSON.parse(new TextDecoder().decode(files['Design.json']));
        row.project={bytes:zip.length,entries:Object.keys(files),title:project.model.title,
            sourceKind:project.analysis.source.kind,groups:project.analysis.groups.length,voices:project.analysis.strata?.voices?.length,
            glbBytes:files['Building.glb'].length,sha256:digest(zip)};
        if (name.endsWith('.png')) {
            await action('create');
            await p.locator('[data-cm=review]').click();
            await p.locator('#cs[open]').waitFor();
            await shot('review');
        }
        if (row.paintMs>=3000 || !(row.feedbackMs<400)) row.errors.push('Drop exceeds time budget');
        if (!row.waypoints.every(w=>w.processor===(local?'ScriptProcessorNode':'AudioWorkletNode') &&
                w.channels.every(c=>c.finite && c.rms>0 && c.peak<=1)))row.errors.push('Audio or backend');
        if (new Set(row.waypoints.map(w=>w.room)).size!==3)row.errors.push('Missing room change');
        if (row.pacing && !(row.pacing.fps>=60)) row.errors.push('Below 60 rendered fps');
    } catch(error) {
        row.errors.push(error.message.slice(0,350));
        await p.screenshot({path:join(folder,id+'-error.jpg')}).catch(()=>{});
    } finally {
        const extra=await p.evaluate(()=>({violations:samples2030.violations})).catch(()=>({violations:['unreadable']}));
        Object.assign(row,extra);
        console.log(id,row.paintMs,row.feedbackMs,row.waypoints.map(w=>[w.processor,w.room,w.channels[0].rms]),row.pacing,row.errors,row.external,row.violations);
        await p.close();
        await writeFile(join(folder,'report.json'),JSON.stringify(report,null,2)+'\n');
    }
}
try {
    await walk('Kroll.musicxml','application/vnd.recordare.musicxml+xml',Buffer.from(krollExcerpt()));
    await walk('Bishop.png','image/png',scan);
    await walk('Bishop.pdf','application/pdf',pdf);
    await walk('Pink.wav','audio/wav',wav);
    for(const mode of ['native','webgl','file'])await walk('Court.wav','audio/wav',court,mode);
} finally {
    await browser.close();server.close();
}
if(report.cases.some(r=>r.errors.length||r.external.length||r.violations.length))process.exitCode=1;
