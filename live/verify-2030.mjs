import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';

const artifacts = resolve('artifacts/cantus-2030');
const candidate = process.argv[2] || 'after';
const full = candidate === 'after';
const folder = join(artifacts, candidate);
const base = resolve(process.argv[3] || '.', 'dist/web');
await mkdir(folder, {recursive:true});
const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/favicon.ico') return res.writeHead(204).end();
    const file = resolve(base, '.' + path + (path.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(base + sep)) return res.writeHead(403).end();
    const type = { '.jpg':'image/jpeg', '.html':'text/html; charset=utf-8' }[extname(file)];
    try {
        const data = await readFile(file);
        res.writeHead(200, {'Content-Type': type || 'application/octet-stream'}).end(data);
    } catch {
        res.writeHead(404).end();
    }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const bytes = await readFile(join(base,'live/index.html'));
const html = bytes.toString();
const policy = /http-equiv="Content-Security-Policy" content="([^"]+)/.exec(html)?.[1];
const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
const hash = createHash('sha256').update(script || '').digest('base64');
const result = {candidate, bytes:bytes.length, sha256:createHash('sha256').update(bytes).digest('hex'),
    policy, hashOK: !!script && policy?.includes("'sha256-"+hash+"'") &&
        (!full || policy?.includes("script-src-elem 'sha256-"+hash+"' blob:")), pages:[]};
const args = ['--mute-audio','--enable-gpu','--ignore-gpu-blocklist','--disable-background-networking'];
const browser = await chromium.launch({channel:'chromium',args});
result.chromium = browser.version();
function install() {
    const events = {cls:0, violations:[],draws:0,submits:0};
    window.audit2030 = events;
    new PerformanceObserver(list=>{
        for(const entry of list.getEntries()) if(!entry.hadRecentInput) events.cls += entry.value;
    }).observe({type:'layout-shift',buffered:true});
    document.addEventListener('securitypolicyviolation', e=>events.violations.push([e.effectiveDirective,e.blockedURI.slice(0,40)]));
    for (const [klass, names] of [[window.WebGL2RenderingContext,['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']], [window.GPURenderPassEncoder,['draw','drawIndexed','drawIndirect','drawIndexedIndirect']]]) {
        if (!klass) continue;
        for (const name of names) {
            const old = klass.prototype[name];
            if (!old) continue;
            klass.prototype[name] = function(...a) {
                events.draws++;
                return old.apply(this,a);
            };
        }
    }
}
async function measure(p) {
    return p.evaluate(async () => {
        const frames = [];
        const next = () => new Promise(r=>requestAnimationFrame(r));
        let last = await next(), start = last, n = audit2030.draws;
        while (last-start<1200 || frames.length<8) {
            const t = await next(), draws = audit2030.draws;
            frames.push({dt:t-last,draws:draws-n});
            n = draws;
            last = t;
            if(last-start>6000) break;
        }
        const sorted = frames.map(f=>f.dt).sort((a,b)=>a-b);
        const active = frames.filter(f=>f.draws>0);
        return {frames:frames.length, rendered:active.length, ms:+(last-start).toFixed(2),
            rafFPS:+(frames.length*1000/(last-start)).toFixed(2),
            renderedFPS:+(active.length*1000/(last-start)).toFixed(2),
            p95ms:+sorted[Math.ceil(.95*frames.length)-1].toFixed(2),
            drawsPerActiveFrame:active.length ? +(active.reduce((n,f)=>n+f.draws,0)/active.length).toFixed(2):0};
    });
}
async function visit(route, width, height, zoom=1) {
    const live = route.includes('live') || route.startsWith('file:');
    const file = route.startsWith('file:');
    const id = (file?'offline':live?'live':'home')+'-'+width+(zoom===1?'':'-zoom200');
    const viewport = {width:width/zoom,height:height/zoom};
    const p = await browser.newPage({viewport,deviceScaleFactor:zoom,hasTouch:width<=768});
    const row = {id,viewport,zoom,errors:[],external:[],requests:[]};
    result.pages.push(row);
    p.setDefaultTimeout(18000);
    p.on('console',m=>{if(m.type()==='error')row.errors.push('console '+m.text().slice(0,300))});
    p.on('pageerror',e=>row.errors.push('page '+e.message));
    p.on('request',r=>{
        const url = r.url();
        if (/^https?:/.test(url)) {
            if (file || new URL(url).origin!==origin) row.external.push(url);
            else row.requests.push(new URL(url).pathname);
        }
    });
    await p.addInitScript(install);
    if(full && !live) await p.addInitScript({path:createRequire(import.meta.url).resolve('axe-core/axe.min.js')});
    try {
        if(file) await p.context().setOffline(true);
        const started=performance.now();
        await p.goto(file?route:origin+route);
        if(live) await p.locator('#loading').waitFor({state:'hidden'});
        await p.evaluate(()=>document.fonts.ready);
        row.loadMs=Math.round(performance.now()-started);
        await p.waitForTimeout(live?850:250);
        Object.assign(row,await p.evaluate(()=>{
            const c=document.querySelector('#hall');
            const gl=c?.getContext('webgl2'), debug=gl?.getExtension('WEBGL_debug_renderer_info');
            const d=document.documentElement;
            return {width:d.clientWidth,scrollWidth:d.scrollWidth,deviceScale:devicePixelRatio,
                overflow:d.scrollWidth>d.clientWidth, badImages:[...document.images].filter(i=>!i.naturalWidth).length,
                gpu:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null,
                cls:audit2030.cls,violations:audit2030.violations};
        }));
        await p.screenshot({path:join(folder,id+'.jpg'),quality:90});
        if(full && !live) {
            const issues=await p.evaluate(async()=> (await axe.run(document,{
                runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}
            })).violations.map(v=>[v.id,v.nodes.slice(0,3).map(n=>n.target)]));
            row.accessibility=issues;
            if(issues.length)row.errors.push('Accessibility '+JSON.stringify(issues));
        }
        if(live && !file && (width===1440 || !full)) {
            await p.keyboard.down('w');
            row.pacing=await measure(p);
            await p.keyboard.up('w');
        }
    } catch(e) {row.errors.push(String(e).slice(0,500))}
    finally {await p.close()}
    console.log(JSON.stringify(row));
}
try {
    for(const [w,h,z] of (full?[[320,700],[390,844],[768,1024],[1440,900],[1440,900,2]]:[[1440,900],[390,844]])) {
        for(const route of ['/','/live/']) await visit(route,w,h,z);
    }
    if(full) await visit(pathToFileURL(join(base,'live/index.html')).href,1440,900);
} finally {
    await browser.close();
    server.close();
    await writeFile(join(folder,'capture.json'), JSON.stringify(result,null,2)+'\n');
}
console.log(JSON.stringify({bytes:result.bytes,policy,hashOK:result.hashOK}));
if (!result.hashOK || !["default-src 'none'","connect-src 'none'",'worker-src blob:'].every(s=>policy.includes(s)) ||
    result.pages.some(r=>r.errors.length||r.external.length||r.violations?.length||r.overflow||r.badImages)) process.exitCode=1;
