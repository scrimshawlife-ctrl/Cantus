// @ts-check
// CAD, Orthographic Drawings, Developed Walk Section, Binary glTF 2.0 (.glb),
// Privacy-Safe Share Plate SVG, and Complete Project ZIP Exporter
// for Cantus BuildingModel (`cantus/architecture/2`).
//
// Single-source-of-truth coordinate convention:
//   Model / GLB: Metres (m), right-handed, +X East, +Y Up, -Z North.
//   DXF:         Millimetres (mm, $INSUNITS = 4, $MEASUREMENT = 1).
//                Plan: X = x*1000, Y = -z*1000 (+X East, -Z North -> +Y up).
//                Section A: X = x*1000, Y = y*1000.
//                Section B: X = -z*1000, Y = y*1000.
//                Developed Section: X = s*1000 (unfolded walk), Y = y*1000.

export { buildModelGLB, parseGLBBounds } from './exchange/glb.mjs';
export { buildModelDrawings, buildSharePlateSVG } from './exchange/svg.mjs';
export { buildModelExportPackage } from './exchange/zip.mjs';
export { buildModelIFC, inspectIFC, deterministicIfcGuid } from './exchange/ifc.mjs';
export {
    buildStudyModel,
    parseBinarySTL,
    computeSignedVolume,
    PRINTER_PRESETS,
    PRINT_SCALE_OPTIONS,
    resolvePrintScale,
    computePrintPreflight,
    buildCymaticPlateModel,
    writeWavefrontOBJ,
} from './exchange/study-model.mjs';
