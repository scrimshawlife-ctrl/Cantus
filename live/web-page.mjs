import { readFileSync } from 'node:fs';
import { strataPlate } from './strata.mjs';

// Landing and not-found pages for the hosted site. They are plain documents:
// no scripts, no web fonts and no requests beyond this site's own image.
// The colors and type follow the application so the two read as one product.

export const site = 'https://cantus.zer0state.com';
export const source = 'https://github.com/scrimshawlife-ctrl/Cantus';
const studio = 'https://zer0state.com/';

const studioLinks = `<nav class="studio" aria-label="Zero State">
    <a class="wordmark" href="${studio}" aria-label="Zero State home">ZERØ STATE</a>
    <a href="${studio}work.html">Portfolio</a>
    <a href="${studio}#contact">Contact</a>
</nav>`;

const policy = [
    "default-src 'none'",
    "img-src 'self' data:",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
].join('; ');

const mark =
    '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M5 29V15a11 11 0 0 1 22 0v14M10 29V16a6 6 0 0 1 12 0v13M15 29V17a1 1 0 0 1 2 0v12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

const favicon =
    'data:image/svg+xml,' +
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0c1517"/><path d="M7 27V15a9 9 0 0 1 18 0v12M12 27V16a4 4 0 0 1 8 0v11" fill="none" stroke="#f3d39a" stroke-width="2" stroke-linecap="round"/></svg>',
    );

const escape = (text) =>
    String(text).replace(
        /[&<>"]/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
    );

export const megabytes = (bytes) => (bytes / 1048576).toFixed(1) + ' MB';

// Package-time only. The offline app and static page share the same declarations.
const mineralTokens = readFileSync(new URL('./style.css', import.meta.url), 'utf8')
    .match(/--bg:[^}]*?--line:[^;]+;/)[0];

const style = `
* { box-sizing: border-box; }
:root {
    ${mineralTokens}
    --serif: Georgia, 'Times New Roman', serif;
    --sans: system-ui, 'Segoe UI', sans-serif;
    font-variant-numeric: tabular-nums;
    color-scheme: dark;
}
html { scroll-behavior: smooth; scroll-padding-top: 24px; }
body {
    margin: 0;
    background: var(--bg);
    color: var(--paper);
    font: 16px/24px var(--sans);
    -webkit-font-smoothing: antialiased;
}
p, li, dd { text-wrap: pretty; }
h1, h2, h3 { text-wrap: balance; font-family: var(--serif); font-weight: 400; margin: 0; }
a { color: var(--gold); text-underline-offset: 4px; }
a:focus-visible, .button:focus-visible, summary:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 4px;
    border-radius: 8px;
}
code { font: 14px/20px ui-monospace, 'SF Mono', Menlo, monospace; color: var(--muted); overflow-wrap: anywhere; }
.skip {
    position: absolute;
    left: 16px;
    top: -64px;
    padding: 8px 12px;
    background: var(--gold);
    color: var(--ink);
    border-radius: 8px;
    font-weight: 600;
    z-index: 2;
}
.skip:focus { top: 16px; }
.wrap { width: min(1270px, 100% - 48px); margin: 0 auto; }
header.top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 24px 0;
}
.brand {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    color: var(--paper);
    text-decoration: none;
    font: 18px/28px var(--serif);
    letter-spacing: 0.22em;
    text-transform: uppercase;
}
.brand svg { width: 32px; height: 32px; color: var(--gold); }
.top nav a { color: var(--paper); font-size: 14px; line-height: 20px; font-weight: 600; text-decoration: none; padding: 8px 12px; border-radius: 9999px; border: 1px solid var(--line); }
.top nav a:hover { background: #faf7ec14; border-color: #faf7ec4d; }
.hero { padding: 48px 0 64px; }
.eyebrow { color: var(--gold); font-size: 12px; line-height: 16px; letter-spacing: 0.16em; text-transform: uppercase; margin: 0 0 16px; }
.hero h1 {
    max-width: 680px;
    font-size: 60px;
    line-height: 1;
    letter-spacing: -.045em;
}
.lede { max-width: 680px; color: var(--muted); font-size: 18px; line-height: 28px; margin: 24px 0 32px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 24px; }
.button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-radius: 8px;
    background: var(--gold);
    color: var(--ink);
    font-size: 16px;
    line-height: 24px;
    font-weight: 600;
    text-decoration: none;
}
.button:hover { background: #f8e2b8; transform: translateY(-2px); }
.button:active { transform: scale(0.98); }
.button svg { width: 16px; height: 16px; }
.quiet { color: var(--paper); font-weight: 600; }
.shot { margin: 48px 0 0; border: 1px solid var(--line); }
.shot img { display: block; width: 100%; height: auto; }
section { padding: 64px 0; }
section > .wrap > h2 { font-size: 36px; line-height: 40px; max-width: 680px; }
.intro { color: var(--muted); max-width: 680px; margin: 16px 0 0; }
.steps { margin: 40px 0 0; padding: 0; list-style: none; counter-reset: step; }
.steps li { padding: 26px 0; display:grid; grid-template-columns: 3rem 2fr 3fr; gap: 16px; border-top: 1px solid var(--line); counter-increment: step; }
.steps li::before { content: counter(step, decimal-leading-zero); color: var(--gold); }
.steps h3 { font-size: 26px; line-height: 30px; }
.steps p { margin: 0; color: var(--muted); }
.tagline { padding: 96px 0; }
.tagline p { max-width: 900px; margin: 0; font: 48px/1 var(--serif); text-wrap: balance; }
.cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; margin: 40px 0 0; }
.card { border: 1px solid var(--line); border-radius: 16px; padding: 32px; background: var(--surface-raised); display: flex; flex-direction: column; gap: 16px; }
.card h3 { font-size: 24px; line-height: 32px; }
.card p { margin: 0; color: var(--muted); }
.card .button { align-self: flex-start; margin-top: 8px; }
.card dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 4px 16px; font-size: 14px; line-height: 20px; }
.card dt { color: var(--muted); }
.card dd { margin: 0; }
.note { color: var(--muted); font-size: 14px; line-height: 20px; margin: 24px 0 0; max-width: 780px; }
.faq { margin: 40px 0 0; display: grid; gap: 12px; max-width: 780px; }
.faq details { border: 1px solid var(--line); border-radius: 16px; background: var(--surface-raised); }
.faq summary { cursor: pointer; padding: 16px 24px; font-weight: 600; list-style: none; display: flex; justify-content: space-between; gap: 16px; }
.faq summary::-webkit-details-marker { display: none; }
.faq summary::after { content: '+'; color: var(--gold); font: 24px/24px var(--serif); }
.faq details[open] summary::after { transform: rotate(45deg); }
.faq details p { margin: 0; padding: 0 24px 24px; color: var(--muted); }
.final { text-align: center; }
.final h2 { margin: 0 auto; }
.final .actions { justify-content: center; margin-top: 32px; }
footer { border-top: 1px solid var(--line); padding: 32px 0 48px; color: var(--muted); font-size: 14px; line-height: 20px; }
footer p { margin: 0 0 8px; max-width: 780px; }
.studio { display: flex; flex-wrap: wrap; align-items: center; gap: 0 24px; }
.studio a { display: inline-flex; align-items: center; min-height: 44px; color: var(--paper); font-weight: 600; }
.studio a:hover { color: var(--gold); }
.studio .wordmark { margin-right: auto; font-size: 18px; letter-spacing: .16em; font-weight: 700; color: var(--gold); text-decoration: none; }
.studio .wordmark:hover { text-decoration: underline; }
.studio + p { border-top: 1px solid var(--line); max-width: none; margin-top: 16px; padding-top: 24px; }
@media (max-width: 480px) {
    .studio .wordmark { flex-basis: 100%; }
}
@media (max-width: 860px) {
    .hero h1 { font-size: 36px; line-height: 40px; }
    .steps, .cards { grid-template-columns: 1fr; }
    .tagline p { font-size: 30px; line-height: 36px; }
    section > .wrap > h2 { font-size: 30px; line-height: 36px; }
    .card { padding: 24px; }
}
header.top { border-bottom: 1px solid var(--line); }
.top nav a,.quiet,.button { display:inline-flex; min-height:44px; align-items:center; }
.button { padding:14px 20px; border-radius:4px; }
.hero.split { display:grid; grid-template-columns: 44fr 56fr; align-items:center; padding:clamp(40px,6vw,90px) 0; border-bottom:1px solid var(--line); }
.split h1 { font-size:clamp(54px,6.5vw,100px); line-height:1.01; }
.split em { color:var(--gold); }
.split .lede { max-width:37ch; }
.split .actions { gap:10px 22px; }
.split .quiet { font-size:15px; }
.plate { margin:0; padding-left:5%; border-left:1px solid var(--line); }
.strata-plate { display:block; width:100%; height:auto; }
.plate figcaption { display:flex; justify-content:space-between; gap:10px; color:var(--teal-hi); font:12px/18px monospace; text-transform:uppercase; letter-spacing:.09em; margin-top:20px; }
code,.card dl { font-variant-numeric:tabular-nums; }
.card, .card dd { min-width:0; }
@media(max-width:860px) {
    header.top { padding:12px 0; }
    .hero.split { grid-template-columns:1fr; gap:24px; padding:32px 0; }
    .split h1 { font-size:clamp(38px,11.8vw,66px); }
    .split .lede { margin:16px 0; font-size:16px; line-height:24px; }
    .split .actions { gap:6px 16px; }
    .split .button { padding:12px 14px; font-size:15px; }
    .plate { padding:20px 0 0; border:0; border-top:1px solid var(--line); max-width:520px; }
    .steps li { grid-template-columns:2rem 1fr; }
    .steps p { grid-column:2; }
    .card dl { grid-template-columns:1fr; }
}
@media (pointer: coarse) {
    .top nav a, .button, .quiet, summary { min-height:48px; }
}
@media(prefers-reduced-motion:reduce) {
    html { scroll-behavior:auto; }
    .button:hover,.button:active { transform:none; }
}
`;

function head({ title, description, path, image }) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
${path ? `<link rel="canonical" href="${site}${path}">` : '<meta name="robots" content="noindex">'}
<link rel="icon" href="${favicon}">
<meta name="theme-color" content="#0c1517">
<meta property="og:type" content="website">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
${path ? `<meta property="og:url" content="${site}${path}">` : ''}
${image ? `<meta property="og:image" content="${site}${image}">\n<meta name="twitter:card" content="summary_large_image">` : ''}
<style>${style}</style>
</head>`;
}

const arrow =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const downArrow =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 2v10M4 8l4 4 4-4M3 14h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const faq = [
    [
        'Does Cantus upload my files?',
        'No. The application blocks every network connection, so scores and recordings are read inside your browser and nothing is sent anywhere. This site sets no cookies of its own and runs no analytics.',
    ],
    [
        'Which browsers work?',
        'Current Firefox, Chrome and Safari on a desktop computer. The walkable library needs WebGL 2. Without it, Create a building still offers a CPU preview and the full project download.',
    ],
    [
        'Safari says it cannot read my file. What now?',
        'Download the Mac kit and run Open File in Safari.command. It hands one file to Safari over your own computer’s loopback connection, then closes. Dropping a downloaded copy onto the designer also works.',
    ],
    [
        'Which files can it read?',
        'Printed or scanned scores as PDF, PNG, JPEG, WebP, BMP or AVIF, MusicXML and compressed MXL, and recordings as WAV, FLAC, MP3, M4A or OGG. Keep compressed audio to five minutes or less. Drop several images or PDF pages together to assemble one score.',
    ],
    [
        'What can I export?',
        'A project ZIP with the building as GLB, a blueprint as SVG, plan and section drawings as DXF, and a design file you can open in Cantus again. The desktop app in the Mac kit adds a Blender scene, an OBJ mesh and rendered images.',
    ],
    [
        'Can I build the result?',
        'No. These are idealized studies. Cantus models normalized waves and an approximate room response. It does not predict structural safety or how a real hall will sound.',
    ],
    [
        'Is Cantus open source?',
        'Yes. Cantus is free to use, change and share under the MIT License. The source code, including the desktop app and these pages, is on GitHub.',
    ],
    [
        'Is there a version for Windows or Linux?',
        'Use the offline page. It is one HTML file that runs in Firefox or Chrome on any desktop system, with or without a connection. The Mac kit adds launchers that only run on macOS.',
    ],
];

export function landingPage({ version, commit, mac, page }) {
    const download = (file, label, kind) => `
                <a class="button" href="/download/${file.path}" download="${escape(file.name)}">${downArrow}${label}</a>
                <dl>
                    <dt>File</dt><dd><code>${escape(file.name)}</code></dd>
                    <dt>Size</dt><dd>${kind} · ${megabytes(file.bytes)}</dd>
                    <dt>Checksum</dt><dd><code>${file.sha256}</code></dd>
                </dl>`;
    return `${head({
        title: 'Cantus · Turn a score into a hall you can walk through',
        description:
            'Cantus reads a printed score, MusicXML or a recording and grows an idealized hall you can walk, hear and export. It runs in your browser and never uploads your files.',
        path: '/',
        image: '/assets/cathedral.jpg',
    })}
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="wrap">
    <header class="top">
        <a class="brand" href="/" aria-current="page">${mark}Cantus</a>
        <nav aria-label="Site"><a href="#download">Download</a></nav>
    </header>
</div>
<main id="main">
    <div class="wrap hero split">
        <div>
            <p class="eyebrow">Cantus Live ${escape(version)}</p>
            <h1>Walk inside<br><em>your music.</em></h1>
            <p class="lede">Drop a score or recording into Cantus. Its pitches shape a hall you can walk through, listen to and export. Your files stay on this device.</p>
            <div class="actions">
                <a class="button" href="/live/#create">Create a hall${arrow}</a>
                <a class="quiet" href="/live/#example">Try the example</a>
            </div>
        </div>
        <figure class="plate">
            ${strataPlate}
            <figcaption><span>Fig. 01</span><span>Voices in section</span></figcaption>
        </figure>
    </div>
    <section aria-labelledby="how">
        <div class="wrap">
            <h2 id="how">From notes to a building in three steps</h2>
            <ol class="steps">
                <li><h3>Bring a score or recording</h3><p>Choose a PDF or image scan, MusicXML, MXL or an audio file. Start with the sample scan in the Mac kit if you have nothing to hand.</p></li>
                <li><h3>Cantus reads it locally</h3><p>It finds the staves and notes, or measures the pitches in a recording, and shows what it detected so you can correct it.</p></li>
                <li><h3>Walk, listen and export</h3><p>Explore the hall, run a wave check, then save a project with the model, blueprint and drawings.</p></li>
            </ol>
        </div>
    </section>

    <section class="tagline" aria-label="Library">
        <div class="wrap">
            <p>Visit twelve surveyed buildings and eight sound studies.</p>
            <a class="quiet" href="/live/">Explore buildings →</a>
            <figure class="shot">
                <img src="/assets/cathedral.jpg" width="1440" height="900" decoding="async" alt="A ribbed nave lit by a rose window in the Cathedral of Harmonics study">
            </figure>
        </div>
    </section>
    <section id="download" aria-labelledby="take">
        <div class="wrap">
            <h2 id="take">Take Cantus offline</h2>
            <p class="intro">Both downloads contain the same Cantus Live you can open above. Once saved, they work without a connection.</p>
            <div class="cards">
                <article class="card">
                    <h3>Cantus for Mac</h3>
                    <p>Cantus Live, two Safari launchers, the classic desktop app and three sample files to try first. Open Cantus Live.html in Firefox or Chrome. The desktop app also needs Python 3 with Tk and Blender.</p>${download(mac, 'Download for Mac', 'ZIP')}
                </article>
                <article class="card">
                    <h3>Cantus Live, offline page</h3>
                    <p>One HTML file for Windows, Linux or Mac. Save it anywhere and open it in Firefox or Chrome, even without a connection.</p>${download(page, 'Download the page', 'HTML')}
                </article>
            </div>
            <p class="note">To check a download, compare its checksum with the value above: run <code>shasum -a 256</code> on Mac or Linux, or <code>certutil -hashfile &lt;file&gt; SHA256</code> on Windows. Both values are also in <a href="/download/SHA256SUMS.txt">SHA256SUMS.txt</a>. After extracting the Mac kit, <code>shasum -a 256 -c SHA256SUMS.txt</code> checks every file inside it.</p>
        </div>
    </section>

    <section aria-labelledby="questions">
        <div class="wrap">
            <h2 id="questions">Questions</h2>
            <div class="faq">${faq
                .map(
                    ([q, a]) => `
                <details><summary>${escape(q)}</summary><p>${escape(a)}</p></details>`,
                )
                .join('')}
            </div>
        </div>
    </section>

    <section class="final" aria-labelledby="start">
        <div class="wrap">
            <h2 id="start">Hear what your score would build</h2>
            <div class="actions">
                <a class="button" href="/live/">Open Cantus Live${arrow}</a>
            </div>
        </div>
    </section>
</main>
<footer>
    <div class="wrap">
        ${studioLinks}
        <p>Cantus ${escape(version)} · build <code>${escape(commit)}</code> · open source under the <a href="${source}/blob/main/LICENSE">MIT License</a> · <a href="${source}">source code on GitHub</a></p>
        <p>Privacy: this site serves static files only. The pages set no cookies of their own, run no analytics and cannot send your files anywhere.</p>
        <p>Cantus Live includes Three.js (MIT License) and PDF.js (Apache License 2.0). Their notices are inside the application.</p>
    </div>
</footer>
</body>
</html>
`;
}

export function notFoundPage() {
    return `${head({
        title: 'Page not found · Cantus',
        description: 'This address does not exist on the Cantus site.',
        path: null,
    })}
<body>
<div class="wrap">
    <header class="top">
        <a class="brand" href="/">${mark}Cantus</a>
    </header>
</div>
<main id="main" class="wrap hero">
    <p class="eyebrow">Error 404</p>
    <h1>This page does not exist</h1>
    <p class="lede">The address may be mistyped, or the file may have moved. Cantus Live and the downloads are one click away.</p>
    <div class="actions">
        <a class="button" href="/live/">Open Cantus Live${arrow}</a>
        <a class="quiet" href="/#download">See the downloads</a>
    </div>
</main>
<footer><div class="wrap">${studioLinks}</div></footer>
</body>
</html>
`;
}
