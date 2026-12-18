// Concept plate. The exploded elevation illustrates the register key independently of project geometry.
function course(y, span, depth, height, [top, left, right]) {
    return `<g transform="translate(392 ${y})" stroke="#0c1517" stroke-width="1">
        <path fill="${top}" d="M0 -${depth} L${span} 0 0 ${depth} -${span} 0Z"/>
        <path fill="${left}" d="M-${span} 0 L0 ${depth} v${height} l-${span} -${depth}Z"/>
        <path fill="${right}" d="M${span} 0 L0 ${depth} v${height} l${span} -${depth}Z"/>
    </g>`;
}

const stone = ['#faf7ec', '#d6cdb7', '#7c8d8a'];
const bronze = ['#f3d39a', '#d6a466', '#8a6445'];
const base = ['#9bd7c7', '#55968c', '#315f5d'];

function colonnade(y, count, scale, colors) {
    const face = (sign, ink) => `<g transform="matrix(${sign * scale} ${scale * 0.38} 0 ${scale} ${392 - sign * count * 48 * scale} ${y})">
        ${Array.from({ length: count }, (_, index) => `<g transform="translate(${48 * index} 0)">
            <path fill="#243739" d="M0 0H48V88H33V36a14 14 0 0 0-28 0V88H0Z"/>
            <path fill="${ink}" d="M0 0H48V88H40V36a16 16 0 0 0-32 0V88H0Z"/>
            <path fill="none" stroke="#0c1517" stroke-width=".85" d="M0 5H48M0 9H48M0 36h8a16 16 0 0 1 32 0h8M0 39h9M39 39h9M0 82h8M40 82h8M4 40v41M44 40v41"/>
        </g>`).join('')}
    </g>`;
    return face(1, colors[1]) + face(-1, colors[2]);
}

function legend(y, x, voice, part, ink) {
    return `<g transform="translate(18 ${y})" fill="${ink}">
        <text y="-9" font-family="system-ui" font-size="21" letter-spacing="2">${voice}</text>
        <path d="M0 0H${x}" stroke="currentColor" opacity=".5"/>
        <circle cx="${x}" r="4"/>
        <text y="34" font-family="Georgia,serif" font-size="32" fill="#faf7ec">${part}</text>
    </g>`;
}

export const strataPlate = `<svg class="strata-plate" role="img" aria-label="Register study. Treble to lantern, mid to arcade, bass to plinth." viewBox="0 0 620 548" width="620" height="548">
    <g fill="none" stroke="#c0cac8" stroke-dasharray="3 7" opacity=".5">
        <path d="M392 0V542M200 159V470M584 159V470M296 60V260M488 60V260"/>
    </g>
    ${course(448, 210, 80, 14, base)}
    ${course(438, 203, 77, 13, base)}
    ${course(424, 196, 75, 15, base)}
    <g transform="matrix(1 .38 -1 .38 392 350)" fill="none" stroke="#315f5d">
        ${[10, 16, 34, 46, 49, 65].map(n => `<rect x="${n}" y="${n}" width="${196-2*n}" height="${196-2*n}"/>`).join('')}
        <circle cx="98" cy="98" r="28"/>
    </g>
    ${course(321, 196, 75, 8, stone)}
    ${colonnade(234, 4, 1, stone)}
    ${course(226, 198, 75, 10, stone)}
    ${course(219, 202, 77, 7, stone)}
    ${course(218, 139, 53, 2, ['#405753', '#d6cdb7', '#7c8d8a'])}
    ${course(134, 105, 40, 10, bronze)}
    ${colonnade(76, 3, 2/3, bronze)}
    ${course(70, 101, 39, 8, bronze)}
    <path fill="#f3d39a" d="M291 70 392 14 493 70 392 109Z"/>
    <path fill="#b37d47" d="M392 14 493 70 392 109Z"/>
    <path stroke="#644930" stroke-width="1.3" fill="none" d="M392 0V109M316 80 392 14 468 80M341 89 392 14 443 89M366 99 392 14 418 99"/>
    ${legend(108, 254, 'TREBLE', 'Lantern', bronze[0])}
    ${legend(269, 160, 'MID', 'Arcade', stone[0])}
    ${legend(432, 141, 'BASS', 'Plinth', base[0])}
</svg>`;
