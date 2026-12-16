// Literature observations and plan constraints, independent of the solver.
// The validation runner preserves the reported metric and the scope of each campaign.
import { observed } from './catalog.mjs';
const temple = 'https://doi.org/10.1121/10.0036033';
const channelMean = (rows) =>
    rows[0].map((_, i) => rows.reduce((x, row) => x + row[i], 0) / rows.length);
// Kanheri Table 3. The four capsules belong to a single A-format recorder.
export const caveChannels = [
    [6.495, 3.308, 2.844, 1.782, 1.042, 0.628],
    [7.477, 3.84, 2.68, 1.781, 1.212, 0.791],
    [7.157, 3.39, 2.616, 1.629, 1.043, 0.662],
    [7.896, 3.83, 2.759, 1.736, 1.246, 0.779],
];
const indian = (index) => {
    const { t30, edt, c80 } = observed.records[index];
    return { t30, edt, c80 };
};
export const surveys = {
    pattadakal: {
        scope: 'Virupaksha interior · unoccupied',
        category: 'Spatial mean',
        measurements: indian(0),
        metric: 't30',
        note: '36 published pairs at 1.5 m. Cantus samples the hall, vestibule and ambulatory. The exterior pavilion is excluded from the volume. Hall height is inferred. The survey reports 1,186 ± 3 m³. At 125 Hz the reported SNR is only 37.95 dB.',
        sources: [
            ['Temple survey · Table 1', temple],
            [
                'ASI · plan and elevations',
                'https://www.asidharwadcircle.in/the-virupaksha-temple-the-great-virupaksha-temple-in-use-pattadakal-district-bagalkote/',
            ],
            ['Four-by-four hall diagram', 'https://ignca.gov.in/Asi_data/3676.pdf#page=25'],
            [
                'Historic plan · fig. 204',
                'https://en.wikisource.org/wiki/Page:History_of_Indian_and_Eastern_Architecture_Vol_1.djvu/401',
            ],
        ],
    },
    hampi: {
        mode: 'survey',
        scope: 'Vittala · enclosed interior proxy',
        category: 'Volume proxy',
        measurements: indian(1),
        metric: 't30',
        note: '29 published pairs at 1.5 m. The 1,061 ± 3 m³ volume constrains an inferred granite hall, passage and shrine. The 2.82 m² missing panel, proportions and station positions are assumptions. The open pavilion is a different space.',
        sources: [
            ['Interior survey · Table 1', temple],
            [
                'ASI · Hampi',
                'https://artsandculture.google.com/story/hampi-poetry-in-stone-archaeological-survey-of-india/YAVBpOAahkw2LQ?hl=en',
            ],
            ['Pillar study', 'https://pubmed.ncbi.nlm.nih.gov/18681583/'],
        ],
    },
    karnak: {
        scope: 'Great Hypostyle Hall · reconstructed roof',
        category: 'Material only',
        note: 'Photogrammetry constrains 134 columns and both heights. The nave roof is set at 24 m with 5.4 m capitals. The grille fraction and regular array are inferred. Density and porosity at the separate Ramesses III temple are sensitivity inputs only. Ultrasonic transit times on loose stone test transfer from M1-3615 to three other blocks. The sample includes damaged stone. No velocity was converted to a room absorption coefficient. No matched airborne measurement was identified.',
        sources: [
            ['ISPRS · p. 2', 'https://www.isprs.org/proceedings/XXXV/congress/comm5/papers/582.pdf'],
            ['Memphis · central capitals', 'https://www.memphis.edu/hypostyle/about_hall/'],
            [
                'Ramesses III temple · samples',
                'https://mkaq.journals.ekb.eg/article_162914_39663f316209267a580b35297db34405.pdf#page=13',
            ],
            ['Digital Karnak', 'https://digitalkarnak.ucsc.edu/Hypostyle-Hall/'],
            ['Sandstone study · Table 3', 'https://www.mdpi.com/2571-9408/8/8/320'],
        ],
    },
    rome: {
        scope: 'Pantheon · rotunda with open oculus',
        category: 'Secondary graph',
        metric: 'rt',
        measurements: { rt: [null, 9, 9.2, 9, 8.3, 6.8] },
        note: 'Approximate readings of curve B, interpolated on the log-frequency axis. Allow at least 0.3 s for reading the curve. The decay interval, receiver set, doors and attendance are unspecified. Compare T30 as an indicator only. The reference has an 8.9 m oculus and 4.45 × 7.53 m doors. The 8.3 m alternative and door states are sensitivity cases. Thirteen of sixteen portico shafts use individual surveyed radii. The others use mean radii. The 2012 CATT study provides effective surface properties. Coarse recess geometry, visitor coverage and the actual room state remain uncertain.',
        sources: [
            [
                'Portico shafts · Table 1',
                'https://www.topoi.org/wp-content/uploads/2014/07/Decoding-the-Pantheon-Columns.pdf',
            ],
            [
                '2012 model · Table 1 and Figs. 3, 6',
                'https://www.sea-acustica.es/archivo/publicaciones/60.pdf',
            ],
            [
                'Bern laser survey archive',
                'https://repository.edition-topoi.org/collection/BDPP/overview',
            ],
            [
                'Door dimensions · Royal Collection',
                'https://www.rct.uk/collection/910414/bronze-doors-of-the-pantheon-rome',
            ],
            ['Dome and oculus', 'https://pantheon.museum/the-pantheon/dome-and-oculus/'],
            [
                '8.9 m convention · Degodetz',
                'https://gilles.montambaux.com/files/misc/How%20the%20sun%20illuminates%20the%20Pantheon.pdf',
            ],
            [
                'Berardi et al. · Fig. 3 curve B',
                'https://awc.caa-aca.ca/index.php/AWC/AWC20/paper/downloadSuppFile/693/75',
            ],
        ],
    },
    athens: {
        scope: 'Parthenon · two-room reconstruction',
        category: 'Vibration only',
        note: 'Stylobate, interior spans, corner contraction and entablature follow published dimensions. In situ microtremor observations cover surviving colonnades. New ultrasonic measurements distinguish two stone directions. The ancient timber roof and enclosed room response remain hypothetical.',
        sources: [
            [
                'Dimensions · Appendix B',
                'https://www.degruyterbrill.com/document/doi/10.1515/9781438468433-012/html',
            ],
            [
                'Greece 2025 · Table 2',
                'https://ege2025lesvos.gr/wp-content/uploads/2025/08/07_ABSTRACTS_151-200_NEW_18_08_2025_1.pdf#page=48',
            ],
            ['Acropolis survey', 'https://parthenonalive.culture.gov.gr/exhibit/parthenon'],
            [
                'Ohmura et al. · Figs. 3–5',
                'https://www.witpress.com/Secure/elibrary/papers/SU12/SU12030FU1.pdf',
            ],
        ],
    },
    kanheri: {
        scope: 'Cave 3 · single receiver',
        category: 'Local sample',
        metric: 't10',
        measurements: {
            t10: channelMean(caveChannels),
            edt: channelMean([
                [5.852, 2.984, 2.41, 1.149, 0.57, 0.286],
                [6.472, 3.975, 2.934, 1.844, 1.072, 0.679],
                [4.973, 2.863, 2.058, 1.003, 0.584, 0.268],
                [6.061, 3.544, 2.36, 1.337, 0.754, 0.497],
            ]),
            d50: channelMean([
                [10.64, 32.69, 39.95, 65.01, 82.22, 90.54],
                [6.212, 19.83, 13.62, 30.59, 53.01, 70.26],
                [21.58, 37.71, 41.64, 66.81, 83.12, 90.83],
                [14.16, 34.75, 39.36, 57.52, 74.87, 85.09],
            ]).map((x) => x / 100),
        },
        note: 'Table 3, mean of four channels at one position. Balloon source near the stupa. Receiver coordinates are unresolved, so sixteen scenarios sample the axis, aisles and apse at two heights. These are possible positions only. The inventory gives 25.60 m length, while the acoustic study gives 86.5 ft (26.37 m). The three doors have inferred widths. Two descriptions disagree on stupa height. Both are tested. T10 uses −5 to −15 dB.',
        sources: [
            [
                'Inventory · Cave 3',
                'https://www.mmrhcs.org.in/images/Location_PDFS/233_Kanheri_Caves_Borivali.pdf',
            ],
            [
                'Greater Bombay Gazetteer · Cave 3',
                'https://www.gazetteers.maharashtra.gov.in/cultural.maharashtra.gov.in/english/gazetteer/greater_bombay/places.html',
            ],
            ['Buddhist Monuments · p. 167', 'https://ignca.gov.in/Asi_data/50352.pdf#page=176'],
            ['Kail and Cousens · Cave 3', 'https://puratattva.in/kanheri-cave-complex/'],
            ['Field study · Table 3', 'https://www.techscience.com/sv/v56n2/47134/html'],
            [
                'Heritage inventory · pillars',
                'https://mmrhcs.org.in/images/documents/projects/Heritage-awareness-of-caves.pdf',
            ],
        ],
    },
    nara: {
        scope: 'Hōryū-ji · five-storey pagoda',
        category: 'Vibration only',
        note: 'Figure 2 controls the pagoda and its additional lower eave. Measured bay lengths define all five cores and the five-by-four-bay main hall. The surrounding court and roof details remain schematic. Measured periods describe building motion. No corresponding room response was identified.',
        sources: [
            [
                'Plan, section and periods · Fig. 2, Table 1',
                'https://www.iitk.ac.in/nicee/wcee/article/1229.pdf',
            ],
            [
                'Historical Metrology · Table 1',
                'https://dl.ndl.go.jp/view/prepareDownload?contentNo=1&itemId=info%3Andljp%2Fpid%2F10632053#page=2',
            ],
            ['Kondō · cultural register', 'https://api.online.bunka.go.jp/heritages/detail/146378'],
            [
                'Equivalent weights · Table 3',
                'https://www.jtccm.or.jp/sites/default/files/books_pdf/2005/Vol41%2CNo12%2C2005.pdf',
            ],
            [
                'Nabunken · p. 35, Fig. 4',
                'https://repository.nabunken.go.jp/dspace/bitstream/11177/2773/1/AN00181387_1999_%E2%85%A0_34_35.pdf',
            ],
            ['Temple guide', 'https://www.horyuji.or.jp/assets/images/pdf/english.pdf'],
        ],
    },
    cordoba: {
        mode: 'survey',
        scope: 'Mosque–Cathedral · mihrab source',
        category: 'Spatial mean',
        metric: 't30',
        measurements: { t30: [4.2, 4.4, 4.5, 4, 3.2, 2.3], d50: [0.24, 0.23, 0.23, 0.23, 0.24, 0.38] },
        note: 'Eight receivers in the empty later building. Black markers in Fig. 4, read to about 0.1 s and 0.02 D50. Axis positions follow Fig. 3 approximately. The inserted crossing is simplified. Early phases are excluded. Table 2 includes fitted material values.',
        sources: [
            [
                'The mihrab chamber',
                'https://mezquita-catedraldecordoba.es/en/descubre-el-monumento/el-edificio/mihrab/',
            ],
            ['Laser survey · Table 1', 'https://doi.org/10.1007/s00004-022-00622-y'],
            [
                'Measured curves · Figs. 3–4',
                'https://idus.us.es/server/api/core/bitstreams/c52c2f66-d642-45bc-bac2-48fd8b3f5bb1/content',
            ],
            [
                'Earlier campaign · Table 1',
                'https://idus.us.es/server/api/core/bitstreams/a47916db-f2f0-4252-a37a-5a37c775cdf6/content',
            ],
        ],
    },
    istanbul: {
        scope: 'Hagia Sophia · museum floor, 2014',
        category: 'Spatial mean',
        metric: 't30',
        measurements: { t30: [8.7, 9.8, 9.6, 8.2, 6.3, 4.5] },
        note: 'METU swept-sine series in Fig. 10. Table II supplies separate single-slope checks for sources by the apse and in the aisle. Upper finish coefficients at 250 Hz and 1 kHz come from a calibrated diffusion model. Approximate plan coordinates, six coupled zones including both narthexes. Excludes the carpeted state.',
        sources: [
            ['Museum measurements · Fig. 10', 'https://doi.org/10.3390/acoustics1030028'],
            [
                'Plan, material model and field decays · pp. 321–325',
                'https://publications.bilkent.edu.tr/pdf/files/15199.pdf',
            ],
        ],
    },
    paris: {
        scope: 'Notre-Dame · 2015 pre-fire',
        category: 'Spatial mean',
        metric: 't20',
        measurements: { t20: [null, 8.4, 7.4, 6.1, 4.6, 3.1] },
        note: 'Red 2015 T20 markers in Fig. 4a, read to about 0.1 s. There is no usable 125 Hz observation. Sampled nave, crossing, choir and aisles. High suspended microphones, post-concert furnishings and exact room fittings are only approximated. Excludes 1987 and post-fire conditions.',
        sources: [
            ['Plans and elevations', 'https://www.notredamedeparis.fr/comprendre/architecture/plans/'],
            ['Katz & Weber · Figs. 1 and 4', 'https://doi.org/10.3390/acoustics2040044'],
            [
                'Laser-based model · Fig. 3',
                'https://documentacion.sea-acustica.es/publicaciones/Oporto16/6.pdf',
            ],
        ],
    },
    epidaurus: {
        scope: 'Epidaurus · unoccupied cavea',
        category: 'Outdoor field',
        note: 'S1 at the orchestra centre. Ten Patras positions use a studio monitor with an unknown polar response. The revised plan uses the 45° R10 bearing from Table I. A separate offset source S2 tests transfer after freezing predictions. A separate campaign supplies estimated values from a published map. The later 264-position survey gives an S1 mean T20 of 1.3 ± 0.2 s. Its all-position clarity is 11.5 ± 3.0 dB. Spread is spatial SD. A separate 48-point synthetic grid uses two rakes and concentric arcs. Edge diffraction remains approximate.',
        sources: [
            ['Plan and seating', 'https://etheses.whiterose.ac.uk/id/eprint/14905/2/443879_vol2.pdf'],
            [
                'Orchestra and tiers',
                'https://www.nt-archive.gr/collections/screen/programs/Y1962MPL01-08-12-15-19PR1.pdf',
            ],
            ['Seat periodicity', 'https://doi.org/10.1121/1.2709842'],
            ['Theatre archive', 'https://diazoma.gr/en/theaters/theatre-of-epidavrus/'],
            ['Patras S1 · archive', 'https://ancientacoustics2011.upatras.gr/extra.html'],
            ['Receiver distances · Table 1', 'https://doi.org/10.3813/AAA.918585'],
            [
                'Van Loenen et al. · Fig. 8',
                'https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf',
            ],
            [
                'Rees and James · Figs. 4, 6',
                'https://www.adrianjamesacoustics.com/wp-content/uploads/2023/10/Rees-James-Auditorium-Acoustics-2023-How-did-Epidaurus-sound-when-it-was-full.pdf',
            ],
            [
                'Finite surfaces · Rindel',
                'https://strutt.arup.com/help/Auditorium_Acoustics/Reflector.htm',
            ],
            [
                'Patras · pp. 2–3',
                'https://www.ancientacoustics2011.upatras.gr/Files/Vassilantonopoulos%20et%20al._Epidauros%20Measurements.pdf',
            ],
            [
                'Hoekstra et al. · section 3.2',
                'https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf',
            ],
        ],
    },
};
