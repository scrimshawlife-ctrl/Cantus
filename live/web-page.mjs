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

export const megabytes = (bytes) => (bytes / 1048576).toFixed(1) + '\u00a0MB';

// Package-time only. The offline app and static page share the same declarations.
const mineralTokens = readFileSync(new URL('./style.css', import.meta.url), 'utf8')
    .match(/--bg:[^}]*?--line:[^;]+;/)[0];

const style = `/* Hallmark · v2.0.0 · genre: atmospheric · theme: brand · redesign: full · nav: edge-aligned · footer: mast · hero: Stage · job: try · signature: exploded isometric register plate */
/* Hallmark · pre-emit critique: P5 H5 E5 S5 R5 V4 · weakest: V, dark mineral split hero; moved every section below into distinct monograph compositions (full-bleed showcase, split rows, raised download band, hairline FAQ) */
/* Hallmark · answered F6 · tabular-nums declared on :root for all figures and checksums */
* { box-sizing: border-box; }
:root {
    ${mineralTokens}
    --gold-hover: #f8e2b8;
    --paper-wash: #faf7ec14;
    --paper-line: #faf7ec4d;
    --serif: Georgia, 'Times New Roman', serif;
    --sans: system-ui, 'Segoe UI', sans-serif;
    --mono: ui-monospace, 'SF Mono', Menlo, monospace;
    --container: 1312px;
    --space-xs: 8px;
    --space-sm: 12px;
    --space-md: 16px;
    --space-lg: 24px;
    --space-xl: 32px;
    --space-2xl: 48px;
    --space-3xl: 64px;
    --gap-col: 32px;
    --section-gap-s: 120px;
    --section-gap: 144px;
    --section-gap-l: 176px;
    --radius-sm: 4px;
    --radius-md: 8px;
    --radius-lg: 12px;
    --radius-pill: 9999px;
    --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
    --dur-micro: 120ms;
    --dur-short: 220ms;
    font-variant-numeric: tabular-nums;
    color-scheme: dark;
    scrollbar-color: var(--paper-line) var(--bg);
}
::selection { background: var(--gold); color: var(--ink); }
html {
    overflow-x: clip;
    scroll-behavior: smooth;
    scroll-padding-top: var(--space-lg);
}
body {
    overflow-x: clip;
    margin: 0;
    background: var(--bg);
    color: var(--paper);
    font: 16px/1.6 var(--sans);
    caret-color: var(--gold);
    -webkit-font-smoothing: antialiased;
}
p, li, dd { text-wrap: pretty; }
h1, h2, h3 {
    text-wrap: balance;
    font-family: var(--serif);
    font-weight: 400;
    margin: 0;
    overflow-wrap: break-word;
    min-width: 0;
}
a { color: var(--gold); text-underline-offset: 4px; }
a:focus-visible, .button:focus-visible, summary:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 4px;
    border-radius: var(--radius-sm);
}
code {
    font: 14px/20px var(--mono);
    color: var(--muted);
    overflow-wrap: anywhere;
}
.skip {
    position: absolute;
    left: var(--space-md);
    top: -64px;
    padding: var(--space-xs) var(--space-sm);
    background: var(--gold);
    color: var(--ink);
    border-radius: var(--radius-sm);
    font-weight: 600;
    z-index: 2;
}
.skip:focus { top: var(--space-md); }
.wrap { width: min(var(--container), 100% - var(--space-2xl)); margin: 0 auto; }

header.top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 72px;
    padding: var(--space-md) 0;
    border-bottom: 1px solid var(--line);
}
.brand {
    display: inline-flex;
    align-items: center;
    gap: var(--space-sm);
    color: var(--paper);
    text-decoration: none;
    font: 18px/28px var(--serif);
    letter-spacing: 0.14em;
    text-transform: uppercase;
}
.brand svg { width: 32px; height: 32px; color: var(--gold); flex-shrink: 0; }
.top nav {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
}
.top nav a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--paper);
    font-size: 14px;
    line-height: 20px;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
    padding: var(--space-xs) var(--space-md);
    border-radius: var(--radius-pill);
    border: 1px solid var(--line);
    transition: background-color var(--dur-short) var(--ease-out), border-color var(--dur-short) var(--ease-out), color var(--dur-short) var(--ease-out);
}
.top nav a:hover { background: var(--paper-wash); border-color: var(--paper-line); }
.top nav a.nav-link {
    border-color: transparent;
    padding: var(--space-xs) var(--space-sm);
    color: var(--muted);
}
.top nav a.nav-link:hover {
    background: transparent;
    border-color: transparent;
    color: var(--gold);
}

.hero-band {
    border-bottom: 1px solid var(--line);
}
.hero.split {
    display: grid;
    grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    align-items: center;
    gap: var(--space-3xl);
    min-height: calc(100svh - 80px);
    padding: var(--space-2xl) 0 var(--space-3xl);
}
.copy { min-width: 0; }
.hero h1 {
    max-width: 14ch;
    font-size: clamp(52px, 6vw, 84px);
    line-height: 1.02;
    letter-spacing: -0.03em;
}
.lede {
    max-width: 40ch;
    color: var(--muted);
    font-size: 20px;
    line-height: 1.5;
    margin: var(--space-lg) 0 var(--space-xl);
}
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-md) var(--space-lg); }
.button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
    min-height: 44px;
    padding: var(--space-sm) var(--space-lg);
    border-radius: var(--radius-sm);
    background: var(--gold);
    color: var(--ink);
    font-size: 16px;
    line-height: 24px;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
    transition: background-color var(--dur-short) var(--ease-out), transform var(--dur-micro) var(--ease-out);
}
.button:hover { background: var(--gold-hover); transform: translateY(-2px); }
.button:active { transform: scale(0.98); }
.button svg { width: 16px; height: 16px; flex-shrink: 0; }
.quiet {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--paper);
    font-size: 16px;
    font-weight: 600;
    white-space: nowrap;
}
.quiet:hover { color: var(--gold); }

.plate {
    margin: 0;
    padding-left: var(--space-2xl);
    border-left: 1px solid var(--line);
    min-width: 0;
}
.strata-plate { display: block; width: 100%; height: auto; max-height: 70svh; }
.plate figcaption {
    display: flex;
    justify-content: space-between;
    gap: var(--space-md);
    color: var(--teal-hi);
    font: 14px/20px var(--sans);
    margin-top: var(--space-md);
}

.section-showcase { padding: var(--section-gap) 0 0; }
.section-rows { padding: var(--section-gap-l) 0 var(--section-gap); }
.section-band {
    padding: var(--section-gap-s) 0;
    background: var(--surface-raised);
    color: var(--paper);
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
}
.section-faq { padding: var(--section-gap) 0 var(--section-gap-s); }

.section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--space-lg);
}
.section-head h2, .split-section h2, .section-band h2 {
    font-size: clamp(36px, 3.8vw, 52px);
    line-height: 1.08;
    letter-spacing: -0.02em;
    max-width: 22ch;
}
.intro {
    color: var(--muted);
    font-size: 18px;
    line-height: 1.55;
    max-width: 58ch;
    margin: var(--space-md) 0 0;
}

.shot {
    margin: var(--space-2xl) 0 0;
    border: 1px solid var(--line);
    background: var(--surface-raised);
}
.shot img { display: block; width: 100%; height: auto; }

.split-section {
    display: grid;
    grid-template-columns: minmax(0, 4fr) minmax(0, 8fr);
    gap: var(--space-2xl) var(--gap-col);
    align-items: start;
}
.steps {
    margin: 0;
    padding: 0;
    list-style: none;
    counter-reset: step;
}
.steps li {
    padding: var(--space-lg) 0;
    display: grid;
    grid-template-columns: 3rem minmax(0, 5fr) minmax(0, 7fr);
    gap: var(--space-md) var(--gap-col);
    border-top: 1px solid var(--line);
    counter-increment: step;
    align-items: baseline;
}
.steps li:last-child { border-bottom: 1px solid var(--line); }
.steps li::before {
    content: counter(step, decimal-leading-zero);
    color: var(--gold);
    font-size: 14px;
}
.steps h3 { font-size: 24px; line-height: 1.25; }
.steps p { margin: 0; color: var(--muted); max-width: 52ch; }

.cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--gap-col);
    margin: var(--space-2xl) 0 0;
}
.card {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: var(--space-xl);
    background: var(--bg);
    color: var(--paper);
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    min-width: 0;
}
.card h3 { font-size: 26px; line-height: 1.25; }
.card p { margin: 0; color: var(--muted); max-width: 52ch; }
.card .button { align-self: flex-start; margin-top: var(--space-xs); }
.card dl {
    margin: var(--space-xs) 0 0;
    padding-top: var(--space-md);
    border-top: 1px solid var(--line);
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--space-xs) var(--space-md);
    font-size: 14px;
    line-height: 20px;
}
.card dt { color: var(--muted); }
.card dd { margin: 0; min-width: 0; }
.note {
    color: var(--muted);
    font-size: 14px;
    line-height: 1.6;
    margin: var(--space-lg) 0 0;
    max-width: 65ch;
}

.faq { display: flex; flex-direction: column; }
.faq details { border-top: 1px solid var(--line); }
.faq details:last-child { border-bottom: 1px solid var(--line); }
.faq summary {
    cursor: pointer;
    padding: var(--space-md) 0;
    font-size: 18px;
    line-height: 1.4;
    font-weight: 600;
    color: var(--paper);
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
}
.faq summary::-webkit-details-marker { display: none; }
.faq summary::after {
    content: '+';
    color: var(--gold);
    font: 24px/24px var(--serif);
    flex-shrink: 0;
    transition: transform var(--dur-micro) var(--ease-out);
}
.faq details[open] summary::after { transform: rotate(45deg); }
.faq details p {
    margin: 0;
    padding: 0 0 var(--space-lg);
    color: var(--muted);
    max-width: 62ch;
}

footer {
    border-top: 1px solid var(--line);
    padding: var(--space-2xl) 0 var(--space-3xl);
    color: var(--muted);
    font-size: 14px;
    line-height: 1.6;
}
footer p { margin: 0 0 var(--space-xs); max-width: 68ch; }
.studio { display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--space-lg); }
.studio a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--paper);
    font-weight: 600;
    white-space: nowrap;
}
.studio a:hover { color: var(--gold); }
.studio .wordmark {
    margin-right: auto;
    font-size: 18px;
    letter-spacing: 0.16em;
    font-weight: 700;
    color: var(--gold);
    text-decoration: none;
}
.studio .wordmark:hover { text-decoration: underline; }
.studio + p {
    border-top: 1px solid var(--line);
    max-width: none;
    margin-top: var(--space-md);
    padding-top: var(--space-lg);
}

.error-hero {
    padding: var(--space-3xl) 0 var(--section-gap-s);
}
.error-hero h1 {
    font-size: clamp(40px, 5vw, 68px);
    line-height: 1.05;
    max-width: 18ch;
}

@media (max-width: 960px) {
    .hero.split {
        grid-template-columns: minmax(0, 1fr);
        min-height: 0;
        gap: var(--space-xl);
        padding: var(--space-xl) 0;
    }
    .plate {
        padding: var(--space-lg) 0 0;
        border-left: 0;
        border-top: 1px solid var(--line);
        max-width: 560px;
    }
    .split-section, .cards { grid-template-columns: minmax(0, 1fr); }
    .steps li { grid-template-columns: 2.5rem minmax(0, 1fr); }
    .steps p { grid-column: 2; }
}
@media (max-width: 600px) {
    .wrap { width: min(var(--container), 100% - var(--space-xl)); }
    .hero h1 { font-size: clamp(36px, 11vw, 56px); }
    .lede { font-size: 16px; margin: var(--space-md) 0 var(--space-lg); }
    .button { padding: var(--space-sm) var(--space-md); font-size: 15px; }
    .card { padding: var(--space-lg); }
    .card dl { grid-template-columns: minmax(0, 1fr); }
    .studio .wordmark { flex-basis: 100%; }
}
@media (pointer: coarse) {
    .top nav a, .button, .quiet, summary { min-height: 48px; }
}
@media (prefers-reduced-motion: reduce) {
    html { scroll-behavior: auto; }
    .button, .top nav a, .faq summary::after { transition: none; }
    .button:hover, .button:active { transform: none; }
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

const downArrow =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 2v10M4 8l4 4 4-4M3 14h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const faq = [
    [
        'Does Cantus upload my files?',
        'No. The application blocks every network request, reads files locally in your browser, sets no cookies and runs no analytics.',
    ],
    [
        'Which music files can it read?',
        'Scanned scores (PDF, PNG, JPEG, WebP, AVIF), symbolic notation (MusicXML, MXL, MIDI, ABC), and audio recordings (WAV, FLAC, MP3, M4A, OGG).',
    ],
    [
        'What can I export?',
        'A project ZIP with GLB, SVG, DXF and reusable Design.json, plus optional IFC 4.3, 1:100/1:200 3MF/STL study models, laser-cut SVG and WebGPU stills.',
    ],
    [
        'Which browsers and systems work?',
        'Current Chrome, Firefox and Safari on desktop. Native WebGPU runs patch radiosity and path-traced stills; WebGL 2 and CPU fallback run everywhere.',
    ],
    [
        'Can I build the result, and is it open source?',
        'These are idealized acoustic and spatial studies, not structural engineering. Cantus is free and open source under the MIT License on GitHub.',
    ],
];

export function landingPage({ version, commit, mac, page }) {
    const download = (file, label, kind) => `
                <a class="button" href="/download/${file.path}" download="${escape(file.name)}">${downArrow}${label}</a>
                <dl>
                    <dt>File</dt><dd><code>${escape(file.name)}</code></dd>
                    <dt>Size</dt><dd>${kind}, ${megabytes(file.bytes)}</dd>
                    <dt>Checksum</dt><dd><code>${file.sha256}</code></dd>
                </dl>`;
    return `${head({
        title: 'Cantus: Turn a score into a hall you can walk through',
        description:
            'Cantus reads a score, MIDI, ABC or audio recording locally and builds a conceptual hall you can walk, hear and export offline.',
        path: '/',
        image: '/assets/cathedral.jpg',
    })}
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="wrap">
    <header class="top">
        <a class="brand" href="/" aria-current="page">${mark}Cantus</a>
        <nav aria-label="Site"><a class="nav-link" href="/live/">Library</a><a href="#download">Download</a></nav>
    </header>
</div>
<main id="main">
    <section class="hero-band" aria-label="Introduction">
        <div class="wrap hero split">
            <div class="copy">
                <h1>Walk inside<br>your music.</h1>
                <p class="lede">Drop a score, MIDI, ABC or recording; walk, hear and export locally.</p>
                <div class="actions">
                    <a class="button" href="/live/#create">Create a hall</a>
                    <a class="quiet" href="/live/#example">Try the example</a>
                </div>
            </div>
            <figure class="plate">
                ${strataPlate}
                <figcaption><span>Figure 01</span><span>Voices in section</span></figcaption>
            </figure>
        </div>
    </section>

    <section class="section-showcase" aria-labelledby="library">
        <div class="wrap">
            <div class="section-head">
                <div>
                    <h2 id="library">Five generative halls and twelve historical precedents</h2>
                    <p class="intro">Eight classic sound studies sit alongside them inside the same offline document.</p>
                </div>
                <a class="quiet" href="/live/">Explore buildings</a>
            </div>
            <figure class="shot">
                <img src="assets/cathedral.jpg" width="1440" height="900" decoding="async" alt="The Returning Court courtyard gallery inside Cantus Live, showing limestone masonry, timber soffits, and daylight across the open court">
            </figure>
        </div>
    </section>

    <section class="section-rows" aria-labelledby="how">
        <div class="wrap split-section">
            <div>
                <h2 id="how">Score to walkable hall</h2>
                <p class="intro">Every parser, acoustic solver and exporter runs locally inside one offline document.</p>
            </div>
            <ol class="steps">
                <li><h3>Bring music</h3><p>Open a PDF or image scan, MusicXML, MXL, MIDI, ABC or audio recording.</p></li>
                <li><h3>Read and shape</h3><p>Local OMR, Spiral Array harmony and Adaptive Grammar generate conceptual rooms.</p></li>
                <li><h3>Walk and export</h3><p>Audition binaural acoustics, render WebGPU stills and export GLB, DXF, SVG, IFC 4.3 or 3MF study models.</p></li>
            </ol>
        </div>
    </section>

    <section id="download" class="section-band" aria-labelledby="take">
        <div class="wrap">
            <h2 id="take">Take Cantus offline</h2>
            <p class="intro">Both packages contain the exact Cantus Live application above and work without a network connection.</p>
            <div class="cards">
                <article class="card">
                    <h3>Cantus for Mac</h3>
                    <p>Offline Cantus Live, Safari loopback launchers, classic desktop app and three sample files.</p>${download(mac, 'Download Mac kit', 'ZIP')}
                </article>
                <article class="card">
                    <h3>Cantus Live, offline page</h3>
                    <p>One self-contained HTML file for Windows, Linux or macOS that opens in any desktop browser.</p>${download(page, 'Download HTML', 'HTML')}
                </article>
            </div>
            <p class="note">Verify either file with <code>shasum -a 256</code> on macOS or Linux, or <code>certutil -hashfile</code> on Windows. Both digests are listed in <a href="/download/SHA256SUMS.txt">SHA256SUMS.txt</a>.</p>
        </div>
    </section>

    <section class="section-faq" aria-labelledby="questions">
        <div class="wrap split-section">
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
</main>
<footer>
    <div class="wrap">
        ${studioLinks}
        <p>Cantus Live ${escape(version)}, build <code>${escape(commit)}</code>. Open source under the <a href="${source}/blob/main/LICENSE">MIT License</a> on <a href="${source}">GitHub</a>.</p>
        <p>Static files only: no cookies, no analytics and no file uploads. Includes Three.js (MIT) and PDF.js (Apache 2.0).</p>
    </div>
</footer>
</body>
</html>
`;
}

export function notFoundPage() {
    return `${head({
        title: 'Page not found: Cantus',
        description: 'This address does not exist on the Cantus site.',
        path: null,
    })}
<body>
<div class="wrap">
    <header class="top">
        <a class="brand" href="/">${mark}Cantus</a>
    </header>
</div>
<main id="main" class="wrap error-hero">
    <h1>Page 404: this address does not exist.</h1>
    <p class="lede">The address may be mistyped, or the file may have moved. Cantus Live and the offline downloads are below.</p>
    <div class="actions">
        <a class="button" href="/live/">Open Cantus Live</a>
        <a class="quiet" href="/#download">See the downloads</a>
    </div>
</main>
<footer><div class="wrap">${studioLinks}</div></footer>
</body>
</html>
`;
}
