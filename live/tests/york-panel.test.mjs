import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from '../atlas/buildings.mjs';
import { details } from '../atlas/interface.mjs';
import { microphones } from '../atlas/york.mjs';

function selected(markup, key) {
    const select = markup.split('data-key="' + key + '"')[1].split('</select>')[0];
    const matches = [...select.matchAll(/<option value="(-?\d+)" selected/g)];
    assert.equal(matches.length, 1, key);
    return Number(matches[0][1]);
}

test('York station and microphone labels follow the three-dimensional listener position', () => {
    const g = build({ id: 'york', station: 1 }, false);
    const s = { g, c: g.c, pane: 'physics', pose: g.pose(1) };
    assert.equal(s.pose.name, 'Centre');
    assert.equal(s.pose.y, 1.6);
    assert.equal(selected(details(s), 'survey'), -1, 'Centre is above R02');
    for (const [index, mic] of microphones.entries()) {
        for (const delta of [0, -0.4, 0.4]) {
            const pose = { ...mic, y: mic.y + delta };
            const html = details({ ...s, pose });
            assert.equal(selected(html, 'survey'), delta === 0 ? index : -1, mic.name);
            if (delta === 0) {
                for (const pane of ['walk', 'physics']) {
                    const content = details({ ...s, pose, pane });
                    assert.equal(selected(content, 'station'), -1);
                    assert.ok(content.includes(mic.name));
                }
            }
        }
    }
});
