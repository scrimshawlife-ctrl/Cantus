// Approximate locations digitized from Álvarez-Morales et al., Fig. 1, scale bar.
// Local XY on paper rotates to XZ here. East is -Z. Heights are in metres.
const raw = [
    [494, 895],
    [475, 847],
    [476, 807],
    [510, 781],
    [459, 773],
    [435, 809],
    [450, 872],
    [468, 917],
    [423, 889],
    [400, 839],
    [529, 853],
];
export const microphones = raw.map(([u, v], i) => {
    const a = (u - 475) / 10.84,
        b = (v - 847) / 10.84,
        t = Math.atan2(6, 54);
    return {
        x: b * Math.cos(t) - a * Math.sin(t),
        y: 1.2,
        z: -a * Math.cos(t) - b * Math.sin(t),
        name: 'R' + String(i + 1).padStart(2, '0'),
        yaw: 0,
        pitch: 0.24,
    };
});
export const planPairs = [
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    [1, 4, 5, 6, 8, 9, 10, 11],
];
