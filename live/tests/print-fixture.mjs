// Single pitch measurement chart. Only ink geometry is generated.
// The ellipse and lines intentionally do not use the reader's masks.
export function target({
    width = 950,
    height = 240,
    step = -1,
    skew = 0,
    bend = 0,
    gap = 14,
    lines = 5,
    head = true,
    broken = false,
} = {}) {
    const gray = new Uint8Array(width * height).fill(255);
    for (let x = 32; x < width - 32; x++) {
        const dx = x - width / 2,
            y0 = height / 2 + skew * dx + bend * Math.pow((2 * dx) / width, 2);
        for (let y = 1; y < height; y++) {
            const dy = y - y0,
                hy = dy + (step * gap) / 2;
            const row = Math.round(dy / gap);
            const line =
                row >= -2 &&
                row < lines - 2 &&
                Math.abs(dy - row * gap) < 0.076 * gap &&
                !(broken && row === 0 && x > width * 0.35 && x < width * 0.65);
            const oval = ((dx + 0.45 * hy) / (0.57 * gap)) ** 2 + (hy / (0.48 * gap)) ** 2 < 1;
            const stem = dx >= 0.46 * gap && dx < 0.61 * gap && hy <= 0 && hy > -3.45 * gap;
            const ledger =
                Math.abs(step) >= 6 &&
                Math.abs(row) >= 3 &&
                Math.abs(row) <= Math.abs(step / 2) &&
                row * step < 0 &&
                Math.abs(dx) < 1.02 * gap &&
                Math.abs(dy - row * gap) < 1;
            if (line || (head && (oval || stem || ledger))) gray[y * width + x] = 15;
        }
    }
    return { gray, width, height };
}
// A real vector PDF, without fonts, external resources or a second PDF
// dependency. Paint the black runs as narrow rectangles in PDF user units.
export function pdfTarget(pages) {
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Count ' +
            pages.length +
            ' /Kids [' +
            pages.map((_, i) => 3 + 2 * i + ' 0 R').join(' ') +
            '] >>',
    ];
    for (const { gray, width, height } of pages) {
        let body = '0 g\n';
        for (let y = 0; y < height; y++) {
            let from = -1;
            for (let x = 0; x <= width; x++) {
                if (x < width && gray[width * y + x] < 128) {
                    if (from === -1) from = x;
                } else if (from !== -1) {
                    body += [from, height - 1 - y, x - from, 1].join(' ') + ' re\n';
                    from = -1;
                }
            }
        }
        body += 'f\n';
        objects.push(
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
                width +
                ' ' +
                height +
                '] /Resources << >> /Contents ' +
                (objects.length + 2) +
                ' 0 R >>',
            '<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream',
        );
    }
    let pdf = '%PDF-1.4\n',
        xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
    for (const [i, obj] of objects.entries()) {
        xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
        pdf += i + 1 + ' 0 obj\n' + obj + '\nendobj\n';
    }
    return Buffer.from(
        pdf +
            xref +
            'trailer\n<< /Size ' +
            (objects.length + 1) +
            ' /Root 1 0 R >>\nstartxref\n' +
            pdf.length +
            '\n%%EOF\n',
    );
}
