// @ts-check
// Architectural representation palettes for Cantus.
// Drives real-time TSL procedural PBR uniforms (`procedural-materials.mjs`)
// and standard material fallbacks (`materials.mjs`) with zero shader recompiles.

export const DEFAULT_REPRESENTATION_ID = 'travertine-bronze';

/**
 * @typedef {Object} RepresentationPalette
 * @property {string} id
 * @property {string} label
 * @property {string} shortLabel
 * @property {string} description
 * @property {string} swatchHex
 * @property {string} accentHex
 * @property {boolean} clayMode
 * @property {number} stoneStyle
 * @property {number} sssStrength
 * @property {number} stainedGlass
 * @property {number} bumpBoost
 * @property {string} stoneColor
 * @property {string} stoneVein
 * @property {string} mortarColor
 * @property {number} stoneRoughness
 * @property {string} floorColor
 * @property {number} floorRoughness
 * @property {string} timberColor
 * @property {string} timberEndgrainColor
 * @property {number} timberRoughness
 * @property {string} metalColor
 * @property {string} metalDeepColor
 * @property {number} metalMetalness
 * @property {number} metalRoughness
 * @property {string} plasterColor
 */

/** @type {readonly RepresentationPalette[]} */
export const REPRESENTATION_PALETTES = Object.freeze([
    Object.freeze({
        id: 'travertine-bronze',
        label: 'Roman Travertine & Bronze',
        shortLabel: 'Travertine',
        description: 'Warm coursed Roman travertine, oiled cedar timber, and burnished patinated bronze.',
        swatchHex: '#d9cbb3',
        accentHex: '#5c4632',
        clayMode: false,
        stoneStyle: 0,
        sssStrength: 0.0,
        stainedGlass: 0.0,
        bumpBoost: 1.35,
        stoneColor: '#dfd3be',
        stoneVein: '#b5a387',
        mortarColor: '#6e6353',
        stoneRoughness: 0.80,
        floorColor: '#d8ccb6',
        floorRoughness: 0.36,
        timberColor: '#724d33',
        timberEndgrainColor: '#5c3d28',
        timberRoughness: 0.46,
        metalColor: '#5a452e',
        metalDeepColor: '#36291b',
        metalMetalness: 0.88,
        metalRoughness: 0.28,
        plasterColor: '#e6e2da',
    }),
    Object.freeze({
        id: 'basalt-gold',
        label: 'Obsidian Basalt & Molten Gold',
        shortLabel: 'Basalt & Gold',
        description: 'Fractured volcanic basalt, smoked dark oak, wet-honed obsidian floors, and hammered 24k gold.',
        swatchHex: '#252930',
        accentHex: '#e2b24a',
        clayMode: false,
        stoneStyle: 1,
        sssStrength: 0.0,
        stainedGlass: 0.0,
        bumpBoost: 1.50,
        stoneColor: '#262b33',
        stoneVein: '#15181e',
        mortarColor: '#0c0e12',
        stoneRoughness: 0.62,
        floorColor: '#1f242c',
        floorRoughness: 0.22,
        timberColor: '#2b231d',
        timberEndgrainColor: '#1f1814',
        timberRoughness: 0.44,
        metalColor: '#e8b84b',
        metalDeepColor: '#9e741f',
        metalMetalness: 0.94,
        metalRoughness: 0.20,
        plasterColor: '#e6e2da',
    }),
    Object.freeze({
        id: 'alabaster-stained',
        label: 'Translucent Alabaster & Stained Glass',
        shortLabel: 'Alabaster',
        description: 'Backlit honey-veined ivory alabaster, gilded brass, and glowing leaded cathedral stained glass.',
        swatchHex: '#f0e2c6',
        accentHex: '#b8324a',
        clayMode: false,
        stoneStyle: 2,
        sssStrength: 0.65,
        stainedGlass: 1.0,
        bumpBoost: 1.25,
        stoneColor: '#efe3cc',
        stoneVein: '#d6ae6c',
        mortarColor: '#c4b59c',
        stoneRoughness: 0.50,
        floorColor: '#e6d8be',
        floorRoughness: 0.28,
        timberColor: '#9e8260',
        timberEndgrainColor: '#82694b',
        timberRoughness: 0.48,
        metalColor: '#c99c46',
        metalDeepColor: '#826124',
        metalMetalness: 0.88,
        metalRoughness: 0.26,
        plasterColor: '#e6e2da',
    }),
    Object.freeze({
        id: 'concrete-corten',
        label: 'Board-Formed Concrete & Corten',
        shortLabel: 'Concrete',
        description: 'Architectural board-formed concrete with tie-rod dimples, dark slate terrazzo, and weathered Corten steel.',
        swatchHex: '#8d8c88',
        accentHex: '#9e4722',
        clayMode: false,
        stoneStyle: 3,
        sssStrength: 0.0,
        stainedGlass: 0.0,
        bumpBoost: 1.55,
        stoneColor: '#92918c',
        stoneVein: '#73726e',
        mortarColor: '#4d4d4a',
        stoneRoughness: 0.84,
        floorColor: '#5e6166',
        floorRoughness: 0.32,
        timberColor: '#4b3d33',
        timberEndgrainColor: '#3a2f27',
        timberRoughness: 0.62,
        metalColor: '#9c431f',
        metalDeepColor: '#612710',
        metalMetalness: 0.45,
        metalRoughness: 0.74,
        plasterColor: '#e6e2da',
    }),
    Object.freeze({
        id: 'marble-lapis',
        label: 'Carrara Marble & Lapis Lazuli',
        shortLabel: 'Carrara',
        description: 'Book-matched Carrara white marble with dove-gray veining, champagne gilt, and ultramarine lapis lazuli.',
        swatchHex: '#eceef0',
        accentHex: '#1f4494',
        clayMode: false,
        stoneStyle: 4,
        sssStrength: 0.15,
        stainedGlass: 0.0,
        bumpBoost: 1.15,
        stoneColor: '#eceff2',
        stoneVein: '#8f9aa8',
        mortarColor: '#b6bcc4',
        stoneRoughness: 0.32,
        floorColor: '#e5e8ec',
        floorRoughness: 0.20,
        timberColor: '#b69b6c',
        timberEndgrainColor: '#967d52',
        timberRoughness: 0.38,
        metalColor: '#1c3e8f',
        metalDeepColor: '#102459',
        metalMetalness: 0.55,
        metalRoughness: 0.22,
        plasterColor: '#e6e2da',
    }),
    Object.freeze({
        id: 'basswood-model',
        label: 'Museum Basswood Maquette',
        shortLabel: 'Basswood',
        description: 'Laser-cut architectural basswood panels with charred seams, walnut accents, brass pins, and museum board.',
        swatchHex: '#d8b98c',
        accentHex: '#63472b',
        clayMode: false,
        stoneStyle: 5,
        sssStrength: 0.0,
        stainedGlass: 0.0,
        bumpBoost: 1.45,
        stoneColor: '#d9bc92',
        stoneVein: '#be9d70',
        mortarColor: '#5e4328',
        stoneRoughness: 0.74,
        floorColor: '#e5ded1',
        floorRoughness: 0.88,
        timberColor: '#876342',
        timberEndgrainColor: '#694b30',
        timberRoughness: 0.64,
        metalColor: '#b8944a',
        metalDeepColor: '#7a5f2b',
        metalMetalness: 0.72,
        metalRoughness: 0.38,
        plasterColor: '#e6e2da',
    }),
    Object.freeze({
        id: 'plaster-clay',
        label: 'Chiaroscuro Plaster Clay',
        shortLabel: 'Plaster Clay',
        description: 'Pure warm gallery gesso clay study emphasizing architectural form, daylight, and shadow.',
        swatchHex: '#e2ddd4',
        accentHex: '#a39c90',
        clayMode: true,
        stoneStyle: 0,
        sssStrength: 0.0,
        stainedGlass: 0.0,
        bumpBoost: 1.0,
        stoneColor: '#e2ddd4',
        stoneVein: '#d4cec4',
        mortarColor: '#c4beb3',
        stoneRoughness: 0.90,
        floorColor: '#e2ddd4',
        floorRoughness: 0.90,
        timberColor: '#dcd6cc',
        timberEndgrainColor: '#d2ccc2',
        timberRoughness: 0.90,
        metalColor: '#d6d0c6',
        metalDeepColor: '#bfb9ae',
        metalMetalness: 0.0,
        metalRoughness: 0.90,
        plasterColor: '#e2ddd4',
    }),
]);

/** @type {ReadonlyMap<string, RepresentationPalette>} */
const PALETTE_BY_ID = new Map(REPRESENTATION_PALETTES.map((p) => [p.id, p]));

export const REPRESENTATION_PALETTE_IDS = Object.freeze(REPRESENTATION_PALETTES.map((p) => p.id));

/**
 * Resolve an architectural representation palette by id, falling back to `DEFAULT_REPRESENTATION_ID`.
 * @param {string | RepresentationPalette | null | undefined} id
 * @returns {RepresentationPalette}
 */
export function getRepresentationPalette(id) {
    if (id && typeof id === 'object' && typeof id.id === 'string') {
        return PALETTE_BY_ID.get(id.id) || PALETTE_BY_ID.get(DEFAULT_REPRESENTATION_ID);
    }
    if (typeof id === 'string') {
        const key = id.trim().toLowerCase();
        const hit = PALETTE_BY_ID.get(key);
        if (hit) return hit;
    }
    return PALETTE_BY_ID.get(DEFAULT_REPRESENTATION_ID);
}
