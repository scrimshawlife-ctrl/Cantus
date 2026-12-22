import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const out = resolve('artifacts/cantus-2030/controls');
await mkdir(out,{recursive:true});
const browser = await chromium.launch({
    ...(process.env.CANTUS_CHROME ? { executablePath: process.env.CANTUS_CHROME } : { channel: 'chromium' }),
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio',
        ...(process.env.CANTUS_TEST_GL === 'software' ? ['--use-gl=angle', '--use-angle=swiftshader'] : [])],
});
const data = {pages:[],errors:[],network:[],touch:[]};
async function inspect(p,step,shot=true) {
    await p.waitForTimeout(120);
    const {width}=p.viewportSize();
    const state=await p.evaluate(async()=>{
        const audit=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}});
        const overflow=[...document.querySelectorAll('dialog[open],.cm-nav,.cm-main,.cx-drawer,.cx-hud-top,.cx-hud-bottom,.cx-drawer-triggers, .cx-score,#studio .aNav,#studio .aTop')]
            .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1)
            .map(el=>[el.id||el.className,el.clientWidth,el.scrollWidth]);
        const clipped=[...document.querySelectorAll('.cx-hud button,.cx-drawer button,dialog button,#studio .aTop button')].filter(el=>{
            if(!el.clientWidth || el.closest('[inert]') || getComputedStyle(el).visibility==='hidden')return false;
            const box=el.getBoundingClientRect();
            return box.x< -1 || box.right>innerWidth+1;
        }).map(el=>el.textContent.trim());
        return {overflow,clipped,issues:audit.violations.map(v=>({id:v.id,nodes:v.nodes.slice(0,5).map(n=>[n.target,n.failureSummary])}))};
    });
    const record={step,width,...state};
    data.pages.push(record);
    if(state.issues.length||state.overflow.length||state.clipped.length) console.log(JSON.stringify(record).slice(0,460));
    if(shot)await p.screenshot({path:join(out,step+'-'+width+'.jpg'),quality:86});
}
async function exercise(width,height) {
    const touch=width<900;
    const p=await browser.newPage({viewport:{width,height},hasTouch:touch,reducedMotion:width===320?'reduce':'no-preference'});
    p.on('pageerror',e=>data.errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')data.errors.push(m.text().slice(0,300))});
    p.on('request',r=>{if(/^https?:/.test(r.url()))data.network.push(r.url())});
    await p.addInitScript({path:createRequire(import.meta.url).resolve('axe-core/axe.min.js')});
    await p.context().setOffline(true);
    p.setDefaultTimeout(9000);
    await p.goto(pathToFileURL(resolve('Cantus.qa.html')).href+'#example');
    await p.evaluate(async()=>{await __cantusQA.worldView.ready});
    const act=async cmd=>p.locator('[data-cx="'+cmd+'"]:visible').first().click();
    const pose=()=>p.evaluate(()=>__cantusQA.worldView.getCameraPose());
    await inspect(p,'hall');
    if(touch) {
        const pad=p.locator('[data-step="forward"]');
        const box=await pad.boundingBox();
        assert.ok(box?.width>=44 && box.height>=44);
        const from=await pose();
        const session=await p.context().newCDPSession(p);
        await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+22,y:box.y+22}]});
        await p.waitForTimeout(350);
        await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await p.waitForTimeout(200);
        const to=await pose();
        const displacement=Math.hypot(to.x-from.x,to.z-from.z);
        data.touch.push({width,displacement});
        assert.ok(displacement>.03, 'Touch walker must advance');
    }
    await p.keyboard.press('h');
    assert.equal(await p.locator('.cx-hud-top').isVisible(),false);
    await p.keyboard.press('Escape');
    await p.locator('.cx-hud-top').waitFor();
    for(const key of ['sections','view','acoustics','inspect']) {
        await act('drawer:'+key);
        await inspect(p,key,width===390||width===1440);
        await act('close-drawer');
    }
    const input=p.locator('.cx-score [data-cx-seek]');
    await input.focus();
    await p.waitForTimeout(330);
    assert.ok(await input.evaluate(el=>el===document.activeElement));
    await input.press('Home');
    const original=await pose();
    await input.press('End');
    const end=await pose();
    assert.ok(Math.hypot(original.x-end.x,original.z-end.z)>1,'Scrubbing must move the listener');
    await act('create');
    await p.locator('#cm[open]').waitFor();
    await inspect(p,'creator');
    await p.locator('[data-cm=close]').click();
    await act('explore-buildings');
    await p.locator('#aName').waitFor();
    await inspect(p,'library',false);
    await p.close();
}
try {
    for (const dims of [[390,844],[320,700],[768,1024],[1440,900]]) await exercise(...dims);
    assert.deepEqual(data.errors,[]);
    assert.deepEqual(data.network,[]);
    assert.ok(data.pages.every(s=>!(s.issues.length+s.overflow.length+s.clipped.length)));
} catch(e) {
    data.failure=e.message;
    throw e;
} finally {
    await browser.close();
    await writeFile(join(out,'report.json'),JSON.stringify(data,null,2)+'\n');
    console.log(data.pages.length,'surfaces, touch',data.touch,'errors',data.errors.length,'network',data.network.length);
}
