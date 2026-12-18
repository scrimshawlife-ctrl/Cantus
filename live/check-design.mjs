import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';

const surfaces = ['web-page.mjs','layout.html','style.css','maker/designer.css','maker/experience.css','atlas/studio.css'];
const ref = process.argv[2];
const label = process.argv[3] || 'after';
const files = await Promise.all(surfaces.map(async name => {
    const path = 'live/' + name;
    return ref ? execFileSync('git',['show', ref+':'+path],{encoding:'utf8'}) : readFile(path,'utf8');
}));
const all = files.join('\n');
const [page,layout,style,creator,world,atlas] = files;
const calls = page.match(/<div class="actions">([\s\S]+?)<\/div>/)?.[1] ?? '';
const tokens = ['--bg','--surface-raised','--surface-elevated','--paper','--muted','--ink','--gold','--teal','--teal-hi','--line'];
const rules = [
    ['critical','Solid headline',!/-?background-clip:\s*text/i.test(page)],
    ['critical','Single primary action in hero',(calls.match(/class="button"/g)||[]).length===1],
    ['critical','Steps avoid a three-column card grid',!/\bsteps\s*\{[^}]*repeat\(\s*3\s*,/.test(page)],
    ['critical','Dark creator matches shell',!/#f7f6f0|#f8f7f1/i.test(creator) && /var\(--(?:bg|surface-raised)\)/.test(creator)],
    ['major','Shared palette', [page,style].every(s=>tokens.every(key=>s.includes(key+':'))||/mineralTokens/.test(s)) &&
        [creator,world,atlas].every(s=>s.includes('var(--paper)'))],
    ['major','No pure white or black UI literals',!/#(?:f{3}|f{6}|0{3}|0{6})\b|:\s*(?:white|black)\s*;/i.test(all)],
    ['major','No blur reveal',!/animation-timeline:|filter:\s*blur\(/.test(page)],
    ['major','No backdrop blur',!/backdrop-filter\s*:/.test(all)],
    ['major','No diffuse shadows',!/(?:text|box)-shadow:\s*(?!inset)[^;{}]*?\d+px\s+(?:[4-9]|\d{2,})px\b/i.test(all)],
    ['major','Keyboard focus and touch', [page,style,creator,world,atlas].every(s=>s.includes(':focus-visible')) &&
        [page,style].every(s=>/pointer:\s*coarse/.test(s))],
    ['minor','Tabular numerals',[page,style].every(s=>/font-variant-numeric:\s*tabular-nums/.test(s))],
    ['minor','Container sizing',!/\b100vw/.test(all)],
    ['minor','Reduced motion',[page,style].every(s=>s.includes('prefers-reduced-motion'))],
];
const counts=Object.fromEntries(['critical','major','minor'].map(severity=>[severity,rules.filter(([s,,ok])=>s===severity&&!ok).length]));
const report = {scope:'Cantus brief, source checks only. See the rendered checks for interaction and accessibility.',surfaces,counts,rules};
const dir=join('artifacts/cantus-2030',label);
await mkdir(dir,{recursive:true});
await writeFile(join(dir,'design.json'),JSON.stringify(report,null,2)+'\n');
console.log(label, counts, rules.filter(([, ,ok])=>!ok).map(([,name])=>name).join(', '));
if(!ref && Object.values(counts).some(Boolean)) process.exitCode=1;
