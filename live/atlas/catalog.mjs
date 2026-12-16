// Documented precedents and literature data are kept distinct from design parameters.
export const places = [
    {
        id: 'pattadakal',
        title: 'Virupaksha Temple',
        type: 'Pillared temple',
        site: 'Pattadakal · India',
        evidence: 'Site study',
        shape: 'Hall, narrow vestibule, ambulatory',
        structure:
            'Three porches serve a pillared hall. A narrow vestibule leads to the sanctuary, with a passage around it. A separate Nandi pavilion stands in front.',
        test: 'Move the receiver from the forecourt to the hall and the vestibule. Compare first arrival, early clarity and low-frequency decay at matched survey positions.',
        refs: [
            [
                'Archaeological Survey of India',
                'https://www.asidharwadcircle.in/the-virupaksha-temple-the-great-virupaksha-temple-in-use-pattadakal-district-bagalkote/',
            ],
            ['Temple acoustic study, 2025', 'https://doi.org/10.1121/10.0036033'],
        ],
    },
    {
        id: 'hampi',
        title: 'Vijaya Vittala Temple',
        site: 'Hampi · India',
        type: 'Open pavilion',
        evidence: 'Site study',
        shape: 'Roofed platform, permeable edge',
        structure:
            'The open maha-mandapa has 40 outer piers and 16 in the centre. Its roof returns sound overhead while energy escapes laterally. Survey interior opens a separate, volume-constrained model of the enclosed rooms.',
        test: 'Compare a central listener with one near an open edge. Check overhead arrival, outward loss and low-frequency peak widths against the correct measurement locations.',
        refs: [
            [
                'Vijayanagara architecture',
                'https://smarthistory.org/art-and-architecture-of-vijayanagara-empire/',
            ],
            ['Temple acoustic study, 2025', 'https://doi.org/10.1121/10.0036033'],
            ['Research on the pillars', 'https://pubmed.ncbi.nlm.nih.gov/18681583/'],
        ],
    },
    {
        id: 'york',
        title: 'York Minster Chapter House',
        site: 'York · England',
        type: 'Octagonal chamber',
        evidence: 'Measured and simulated responses',
        shape: 'Free centre, eight sides, turning entry',
        structure:
            'A nearly regular octagon has a timber-supported vault without a central pier. An L-shaped vestibule connects the room to the cathedral. The published maximum interior height is 20.3 m.',
        test: 'Recreate the measured source positions at the east side and centre. Compare octave-band decay, direction and early energy at unseen receivers.',
        refs: [
            ['Survey · Tables 1, 2 and 4', 'https://www.mdpi.com/2624-599X/2/1/3'],
            ['Response archive and terms', 'https://zenodo.org/records/4040994'],
        ],
    },
    {
        id: 'karnak',
        title: 'Great Hypostyle Hall',
        site: 'Karnak · Egypt',
        type: 'Hypostyle hall',
        evidence: 'Architecture documented',
        shape: 'Tall central aisle, dense lateral supports',
        structure:
            'The historical hall carried its roof on 134 columns. Twelve taller columns line the central nave. Clerestory openings separated the high central roof from lower lateral roofs.',
        test: 'Compare equal-distance paths along the main axis and across the columns. Test occlusion, lateral scattering, the clerestory and loss through missing roof segments.',
        refs: [
            ['Memphis Hypostyle project', 'https://www.memphis.edu/hypostyle/about-architecture/'],
            ['Different site · Dendera', 'https://ieeexplore.ieee.org/abstract/document/9610973'],
        ],
    },
    {
        id: 'rome',
        title: 'Pantheon',
        site: 'Rome · Italy',
        type: 'Domed rotunda',
        evidence: 'Laser survey available',
        shape: 'Portico, round drum, open crown',
        structure:
            'The circular interior has a span and internal height of about 43.3 m. The dome and open oculus demand a different enclosure model from Cantus’s long nave.',
        test: 'Check the centre and off-axis receivers. Compare early reflection clusters across surface resolutions and verify candidate focusing with an independent wave model.',
        refs: [
            ['Italian Ministry of Culture', 'https://direzionemuseiroma.cultura.gov.it/en/pantheon/'],
            ['Bern Digital Pantheon', 'https://repository.edition-topoi.org/collection/BDPP/overview'],
        ],
    },
    {
        id: 'athens',
        title: 'Parthenon',
        site: 'Athens · Greece',
        type: 'Peripteral temple',
        evidence: 'Restoration documentation',
        shape: 'Perimeter colonnade, enclosed inner rooms',
        structure:
            'Eight columns span the short ends and seventeen the long sides of the outer colonnade. A cross wall separated the two unequal rooms of the cella.',
        test: 'Move from an exterior corner to a sheltered porch and a modeled inner room. Check acoustic transmission through actual openings and sound escaping between columns.',
        refs: [
            ['Acropolis Restoration Service', 'https://www.ysma.gr/en/monuments/parthenon/'],
            [
                'Restoration record',
                'https://www.ysma.gr/en/monuments/parthenon/completed-interventions/',
            ],
        ],
    },
    {
        id: 'kanheri',
        title: 'Kanheri Cave 3',
        site: 'Mumbai · India',
        type: 'Rock-cut chaitya',
        evidence: 'Limited acoustic sample',
        shape: 'Excavated hall, side routes, stupa',
        structure:
            'The rock-cut Buddhist prayer hall contains a stupa. The enclosing rock and the internal volume are more useful geometric primitives here than assembled stone ribs.',
        test: 'Use the reported position as one local check. Propose a new survey along the axis, sides and rear to distinguish local effects from room-wide behavior.',
        refs: [['Kanheri field study', 'https://www.techscience.com/sv/v56n2/47134/html']],
    },
    {
        id: 'nara',
        title: 'Hōryū-ji Western Precinct',
        site: 'Ikaruga · Japan',
        type: 'Timber precinct',
        evidence: 'Architectural reference',
        shape: 'Cloister surrounding distinct buildings',
        structure:
            'The main hall and five-storey pagoda stand side by side inside the precinct. A visitor experiences enclosed and open parts of a connected site.',
        test: 'Follow a source from beneath the eaves through the court toward the second building. Verify roof reflections and exterior leakage separately.',
        refs: [
            ['Hōryū-ji main hall', 'https://www.horyuji.or.jp/en/garan/kondo/'],
            ['Temple guide', 'https://www.horyuji.or.jp/assets/images/pdf/english.pdf'],
        ],
    },
    {
        id: 'cordoba',
        title: 'Mosque–Cathedral of Córdoba',
        site: 'Córdoba · Spain',
        type: 'Arcaded prayer hall',
        evidence: 'Measurements and reconstructions',
        shape: 'Repeating aisles, court, phased extensions',
        structure:
            'Successive expansions changed the mosque’s spatial organization. Present-day measurements have supported research into earlier hypostyle configurations.',
        test: 'Compare early lateral energy and spatial decay along and across the rows. Use present-day receivers to test the present-day model before interpreting an earlier phase.',
        refs: [
            [
                'Monument history',
                'https://mezquita-catedraldecordoba.es/en/descubre-el-monumento/la-historia/',
            ],
            [
                'Virtual reconstruction study',
                'https://www.sciencedirect.com/science/article/pii/S0003682X18302196',
            ],
        ],
    },
    {
        id: 'istanbul',
        title: 'Hagia Sophia',
        site: 'Istanbul · Türkiye',
        type: 'Domed basilica',
        evidence: 'Measured and modeled states',
        shape: 'Central dome, half-domes, galleries',
        structure:
            'The central volume connects to half-domes, aisles and galleries. The use of the building and the acoustic finishes have changed over time.',
        test: 'Fit a single decay and a multi-slope model to the same decay curves. Check whether the added model predicts unseen receiver positions better.',
        refs: [
            ['Architectural history', 'https://smarthistory.org/hagia-sophia-istanbul/'],
            ['Room coupling research', 'https://pubmed.ncbi.nlm.nih.gov/33514180/'],
        ],
    },
    {
        id: 'paris',
        title: 'Notre-Dame de Paris',
        site: 'Paris · France',
        type: 'Gothic cathedral',
        evidence: 'Dated acoustic surveys',
        shape: 'Nave, aisles, transept, choir and apse',
        structure:
            'Double aisles flank the nave. A transept crosses the long axis before the choir and ambulatory. The comparison uses pre-fire measurements from 2015.',
        test: 'At a fixed source compare direct arrival, measured T20 and early clarity in the nave, aisle and crossing. Report where receiver coverage differs between dates.',
        refs: [
            ['Pre- and post-fire survey', 'https://doi.org/10.3390/acoustics2040044'],
            ['Historic source locations', 'https://www.mdpi.com/2571-9408/7/12/306'],
        ],
    },
    {
        id: 'epidaurus',
        title: 'Theatre of Epidaurus',
        site: 'Epidaurus · Greece',
        type: 'Open-air theatre',
        evidence: 'Field and scattering studies',
        shape: 'Raked seating around an open orchestra',
        structure:
            'Tiered seating surrounds the performance area. The open sky and repeated edges provide a useful test of a solver built for enclosed spaces.',
        test: 'Compare level versus distance, arrival spectrum and early reflections at multiple tiers. Test edge diffraction against a smooth-rake control.',
        refs: [
            ['Seat-row diffraction', 'https://pubmed.ncbi.nlm.nih.gov/17471718/'],
            [
                'Field measurements',
                'https://www.ancientacoustics2011.upatras.gr/Files/Vassilantonopoulos%20et%20al._Epidauros%20Measurements.pdf',
            ],
        ],
    },
];
export const observed = {
    description:
        'Published spatial averages for unoccupied survey conditions, grouped by octave-band centre. These values do not represent individual receivers or the conceptual plans. Null denotes a value omitted from this extract. Decimal values reflect the articles’ reporting precision.',
    bandsHz: [125, 250, 500, 1000, 2000, 4000],
    records: [
        {
            id: 'pattadakal',
            label: 'Pattadakal',
            source: 'Aswathanarayana & Boren (2025), Table 1',
            url: 'https://doi.org/10.1121/10.0036033',
            pairs: 36,
            t30: [2.94, 2, 2, 2.1, 1.79, 1.61],
            edt: [1.75, 1.94, 1.95, 1.87, 1.7, 1.41],
            c80: [0.49, -0.67, -0.52, -0.69, 0.12, 1.3],
            sdT30: null,
        },
        {
            id: 'hampi',
            label: 'Hampi',
            source: 'Aswathanarayana & Boren (2025), Table 1',
            url: 'https://doi.org/10.1121/10.0036033',
            pairs: 29,
            t30: [2.8, 2.7, 2.5, 2.45, 2.1, 1.78],
            edt: [2.66, 2.47, 2.42, 2.35, 1.98, 1.62],
            c80: [-1.7, -1.61, -1.53, -1.03, -0.48, 0.71],
            sdT30: null,
        },
        {
            id: 'york',
            label: 'York',
            source: 'Álvarez-Morales, Lopez & Álvarez-Corbacho (2020), Tables 2 and 4',
            url: 'https://www.mdpi.com/2624-599X/2/1/3',
            pairs: 18,
            t30: [5, 5.17, 5.56, 5.24, 4.19, 2.82],
            edt: [4.97, 4.94, 5.45, 5.04, 3.92, 2.36],
            sdT30: [0.13, 0.13, 0.06, 0.05, 0.03, 0.02],
        },
    ],
    units: 'All T30 and EDT estimates and the spatial SD of T30 are given in seconds. C80 is in dB.',
};
export const bands = observed.bandsHz;
export const typeName = (place, interior) =>
    interior ? (place.id === 'hampi' ? 'Enclosed temple study' : 'Mosque and cathedral') : place.type;
export const labels = {
    pattadakal: [
        'Hall width',
        'Passage length',
        'Porch opening',
        'Porch screens',
        'Sandstone, three porches, vestibule and ambulatory. Hall clearance inferred from the reported 1,186 m³ interior.',
    ],
    hampi: [
        'Column spacing',
        'Roof height',
        'Overhang',
        'Partial canopy loss',
        'Open maha-mandapa with 56 main piers on a recessed 30.5 m platform. Choose Survey interior to study the enclosed volume.',
    ],
    york: [
        'Across flats',
        'Vault rise',
        'Entry width',
        'Timber ceiling lining',
        'Regularized 6.95 m sides, 20.3 m crown, entry bend and clear centre. Survey area about 240 m². Recesses simplified.',
    ],
    karnak: [
        'Side spans',
        'Clerestory height',
        'Doorway',
        'Fragmentary roof',
        '134 sandstone supports including 12 high central columns. Roofed reconstruction. Grilles and column locations idealized.',
    ],
    rome: [
        'Drum diameter',
        'Dome rise',
        'Oculus',
        'Sealed oculus experiment',
        '43.3 m span and virtual crown. Five rings of 28 coffers. Portico and recess profiles simplified.',
    ],
    athens: [
        'Outer width',
        'Roof rise',
        'Inner door',
        'Roof removed',
        'Eight by seventeen peristyle, two unequal rooms. Reconstructed roof. Stylobate curvature omitted. Shaft taper approximated.',
    ],
    kanheri: [
        'Cave width',
        'Vault rise',
        'Entrance',
        'Timber lining',
        'Excavated apsidal hall and 4.88 m stupa. One published receiver cannot validate the whole route.',
    ],
    nara: [
        'Court width',
        'Eave height',
        'Hall opening',
        'Closed screens',
        'Asymmetric western precinct with a five-storey pagoda. Roof and bracket members idealized.',
    ],
    cordoba: [
        'Aisle pitch',
        'Upper arch rise',
        'Court opening',
        'Al-Mansur phase',
        'Early mosque study with a repeating two-tier arcade. Switch to the survey interior for the later cathedral insertion.',
    ],
    istanbul: [
        'Dome span',
        'Dome rise',
        'Aisle span',
        'Carpeted floor',
        'Central pendentive study with two half-domes, flanking aisles and galleries. Piers and windows idealized.',
    ],
    paris: [
        'Nave width',
        'Vault rise',
        'Transept span',
        'Timber nave floor',
        'Gothic nave, double aisles, crossing, choir and apse. Bay spacing and vault web geometry idealized.',
    ],
    epidaurus: [
        'Seat pitch',
        'Riser height',
        'Stage width',
        'Stage backdrop',
        'Open theatre with 34 lower and 21 upper rows. Seating, radial aisles and stage are abstractions.',
    ],
};
// Coefficients are effective octave-band absorption and a mid-band scattering fraction.
// York entries follow Table 3. Other stone / wood / finish values are engineering priors.
import { rotunda } from './pantheon.mjs';
const make = (name, color, alpha, scatter, rho, E, loss, kind = 0) => ({
    name,
    color,
    alpha,
    scatter,
    rho,
    E: E * 1e9,
    loss,
    kind,
});
export const materials = {
    ...Object.fromEntries(
        Object.entries({
            bronzeLeaf: ['Bronze doors', 0x876241, 8500, 100],
            vaultLower: ['Concrete · lower shell', 0xb6a38a, 1750, 14],
            vaultUpper: ['Light aggregate · upper shell', 0xc5b8a1, 1350, 11],
            shaftRome: ['Rotunda columns', 0xe1d7c1, 2700, 63],
            drumRome: ['Painted marble drum', 0xdac8a9, 2700, 63],
            floorRome: ['Polished marble paving', 0xc7b496, 2700, 63],
            recessRome: ['Painted recesses', 0xb59676, 1750, 14],
        }).map(([key, [name, color, rho, modulus]]) => {
            const [, alpha, scattering] = rotunda[key];
            return [
                key,
                { ...make(name, color, alpha, scattering[2], rho, modulus, 0.02), scattering },
            ];
        }),
    ),
    // Córdoba Table 2, model inputs. Density, stiffness and damping remain priors.
    andstone: make(
        'Córdoba masonry',
        0xe3cea8,
        [0.02, 0.02, 0.03, 0.03, 0.04, 0.05],
        0.1,
        2450,
        42,
        0.022,
    ),
    arteson: make(
        'Timber ceiling boards',
        0x875237,
        [0.15, 0.11, 0.1, 0.07, 0.06, 0.07],
        0.25,
        480,
        10,
        0.045,
        1,
    ),
    andvault: make(
        'Córdoba stone vault',
        0xe7d8c1,
        [0.12, 0.14, 0.16, 0.16, 0.16, 0.16],
        0.4,
        2450,
        42,
        0.022,
    ),
    // Hard masonry and tesserae, distinct from the lightweight plaster in York.
    mosaic: make(
        'Hagia Sophia upper finishes',
        0xd7b679,
        [0.075, 0.075, 0.084, 0.094, 0.098, 0.1],
        0.16,
        2050,
        19,
        0.03,
    ),
    sandstone: make(
        'Karnak sandstone',
        0xd5a873,
        [0.025, 0.035, 0.045, 0.055, 0.065, 0.075],
        0.22,
        2200,
        12,
        0.032,
    ),
    paving: make(
        'Polished marble slabs',
        0xe0d2bd,
        [0.01, 0.01, 0.01, 0.01, 0.02, 0.02],
        0.05,
        2700,
        63,
        0.015,
    ),
    earth: make(
        'Compacted earth',
        0xb99572,
        [0.06, 0.08, 0.12, 0.18, 0.23, 0.29],
        0.12,
        1800,
        0.35,
        0.08,
    ),
    clay: make(
        'Fired roof tiles',
        0x505660,
        [0.025, 0.035, 0.04, 0.055, 0.06, 0.075],
        0.28,
        2050,
        21,
        0.02,
    ),

    // The riser is narrow relative to a wavelength at low frequencies.
    // Effective scattering includes unresolved edge redirection. No phase diffraction is implied.
    tierFace: {
        ...make(
            'Porous limestone riser',
            0xd7c5a6,
            [0.018, 0.018, 0.02, 0.025, 0.035, 0.045],
            0.2,
            2350,
            37,
            0.022,
        ),
        scattering: [0.68, 0.46, 0.28, 0.16, 0.13, 0.17],
    },
    tierTop: {
        ...make(
            'Limestone tread',
            0xdac8a9,
            [0.018, 0.018, 0.02, 0.025, 0.035, 0.045],
            0.13,
            2350,
            37,
            0.022,
        ),
        scattering: [0.1, 0.1, 0.11, 0.14, 0.18, 0.24],
    },
    stone: make('Limestone', 0xdac8a9, [0.02, 0.02, 0.03, 0.04, 0.05, 0.05], 0.05, 2450, 42, 0.022),
    sand: make(
        'Red sandstone',
        0xc88459,
        [0.035, 0.045, 0.055, 0.065, 0.08, 0.09],
        0.19,
        2250,
        24,
        0.032,
    ),
    granite: make('Granite', 0xae9c86, [0.01, 0.012, 0.015, 0.02, 0.025, 0.03], 0.13, 2700, 60, 0.016),
    marble: make('Marble', 0xe1d7c1, [0.01, 0.01, 0.01, 0.02, 0.02, 0.02], 0.1, 2700, 63, 0.015),
    rock: make(
        'Excavated basalt',
        0x887365,
        [0.025, 0.04, 0.055, 0.065, 0.08, 0.095],
        0.31,
        2850,
        68,
        0.025,
    ),
    wood: make(
        'Structural timber',
        0x89462b,
        [0.14, 0.1, 0.06, 0.08, 0.1, 0.2],
        0.2,
        480,
        10,
        0.045,
        1,
    ),
    cedar: make('Cedar lining', 0xc17542, [0.2, 0.16, 0.12, 0.09, 0.1, 0.13], 0.13, 415, 8, 0.045, 1),
    brick: make(
        'Brick masonry',
        0xaa4e34,
        [0.025, 0.03, 0.04, 0.05, 0.06, 0.07],
        0.14,
        1820,
        13,
        0.035,
    ),
    roman: make(
        'Lime concrete',
        0xb6a38a,
        [0.018, 0.021, 0.033, 0.039, 0.055, 0.062],
        0.17,
        1750,
        14,
        0.036,
    ),
    tile: make('Tiled floor', 0xc7b496, [0.01, 0.01, 0.01, 0.02, 0.02, 0.02], 0.05, 2300, 40, 0.02, 2),
    glass: make('Stained glass', 0x69adb8, [0.25, 0.2, 0.14, 0.1, 0.05, 0.05], 0.15, 2500, 65, 0.02, 3),
    plaster: make(
        'Lath and plaster',
        0xf2dfbc,
        [0.16, 0.16, 0.16, 0.17, 0.24, 0.24],
        0.35,
        1250,
        4,
        0.05,
    ),
    carpet: make(
        'Textile on stone',
        0x8b4031,
        [0.02, 0.06, 0.14, 0.37, 0.6, 0.65],
        0.09,
        350,
        0.01,
        0.15,
        4,
    ),
    trim: make(
        'Carved limestone',
        0xedcf90,
        [0.03, 0.04, 0.05, 0.05, 0.065, 0.065],
        0.35,
        2450,
        42,
        0.022,
    ),
    gilt: make(
        'Gilded detail',
        0xd7a249,
        [0.02, 0.02, 0.03, 0.04, 0.05, 0.05],
        0.28,
        2450,
        42,
        0.022,
        5,
    ),
    slate: make(
        'Roof tile',
        0x495457,
        [0.015, 0.02, 0.025, 0.03, 0.045, 0.05],
        0.2,
        2400,
        45,
        0.023,
        2,
    ),
    soil: make('Earth', 0xa29a71, [0.1, 0.18, 0.3, 0.42, 0.55, 0.66], 0.29, 1500, 0.1, 0.2, 4),
};
export const defaults = {
    campaign: 'patras',
    visitors: 0,
    stupa: 'low',
    recess: 'effective',
    id: 'pattadakal',
    mode: 'reference',
    probe: -1,
    surveyBase: false,
    width: 1,
    rise: 1,
    opening: 1,
    finish: 'original',
    support: 'original',
    ceiling: 'original',
    temp: 20,
    rh: 50,
    door: 1,
    absorption: 1,
    orientation: 0,
    pattern: 'omni',
    outdoor: 'transport',
    sampling: 'single',
    airModel: 'reference',
    beamOrder: 2,
    source: 1,
    station: 0,
    level: 0.6,
    returnGain: 0.8,
    growth: 0.25,
    seed: 846,
};
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const seq = (n) => Array.from({ length: n }, (_, i) => i);
export const TAU = 2 * Math.PI;
export const rand32 = (seed) => () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
export function settings(user = {}) {
    const cfg = { ...defaults };
    for (const [key, lo, hi] of [
        ['probe', -1, 227],
        ['beamOrder', 0, 4],
        ['visitors', 0, 1],
        ['width', 0.8, 1.2],
        ['rise', 0.74, 1.26],
        ['opening', 0.55, 1.45],
        ['door', 0, 1],
        ['temp', 0, 40],
        ['rh', 10, 95],
        ['absorption', 0.3, 4],
        ['orientation', -180, 180],
        ['source', 0, 2],
        ['station', 0, 2],
        ['level', 0, 1],
        ['returnGain', 0, 1],
        ['growth', 0, 1],
        ['seed', 0, 999999],
    ]) {
        if (Number.isFinite(user[key])) cfg[key] = clamp(user[key], lo, hi);
    }
    for (const k of ['source', 'station', 'seed', 'probe']) cfg[k] = Math.floor(cfg[k]);
    for (const [k, list] of Object.entries({
        id: places.map((p) => p.id),
        mode: ['reference', 'survey', 'hypothesis', 'living', 'custom'],
        support: ['original', 'wood', 'granite', 'stone', 'marble', 'sand', 'brick'],
        ceiling: ['original', 'granite', 'plaster', 'wood', 'cedar', 'stone', 'brick', 'roman'],
        finish: ['original', 'tile', 'carpet', 'wood', 'marble'],
        pattern: ['omni', 'cardioid', 'monitor'],
        campaign: ['patras', 's1', 's2'],
        outdoor: ['transport', 'rc3'],
        sampling: [
            'single',
            'pooled',
            'aperture',
            'dense',
            'calibrated',
            'directional',
            'edges',
            'ensemble',
            'finite',
        ],
        airModel: ['reference', 'pink', 'white', 'falling'],
        recess: ['effective', 'mesh'],
        stupa: ['low', 'tall'],
    }))
        if (list.includes(user[k])) cfg[k] = user[k];
    if (!['rome', 'kanheri'].includes(cfg.id)) cfg.airModel = 'reference';
    if (cfg.id !== 'epidaurus' || cfg.mode !== 'reference') cfg.campaign = 'patras';
    if (
        ['directional', 'edges', 'ensemble', 'finite'].includes(cfg.sampling) &&
        (cfg.id !== 'epidaurus' || cfg.outdoor !== 'transport')
    )
        cfg.sampling = 'aperture';
    if (cfg.id !== 'epidaurus' && cfg.pattern === 'monitor') cfg.pattern = 'omni';
    if (cfg.mode === 'survey' && !['hampi', 'cordoba'].includes(cfg.id)) cfg.mode = 'reference';
    cfg.surveyBase =
        cfg.mode === 'survey' ||
        (user.surveyBase === true &&
            ['custom', 'living'].includes(cfg.mode) &&
            ['cordoba', 'hampi'].includes(cfg.id));
    if (!['reference', 'survey'].includes(cfg.mode)) cfg.probe = -1;
    if (['reference', 'survey', 'hypothesis'].includes(cfg.mode))
        Object.assign(cfg, {
            width: 1,
            rise: 1,
            opening: 1,
            finish: 'original',
            support: 'original',
            ceiling: 'original',
            door: 1,
        });
    if (
        cfg.sampling === 'calibrated' &&
        (cfg.campaign === 'patras' ||
            cfg.probe < 0 ||
            cfg.temp !== 14 ||
            cfg.rh !== 86 ||
            cfg.pattern !== 'omni' ||
            cfg.absorption !== 1 ||
            cfg.seed !== 846 ||
            cfg.outdoor !== 'transport' ||
            cfg.beamOrder !== 2)
    )
        cfg.sampling = 'aperture';
    return cfg;
}
