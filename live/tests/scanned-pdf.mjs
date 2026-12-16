import { deflateSync } from 'node:zlib';

// Synthetic single-image PDF. Odd dimensions force a fractional magnification.
export function scannedPDF({ gray, width, height }) {
    const chunks = [Buffer.from('%PDF-1.4\n')];
    const offsets = [0];
    function add(body, stream) {
        offsets.push(Buffer.concat(chunks).length);
        chunks.push(
            Buffer.from(
                offsets.length -
                    1 +
                    ' 0 obj\n<< ' +
                    body +
                    (stream ? ' /Length ' + stream.length : '') +
                    ' >>\n',
            ),
        );
        if (stream) chunks.push(Buffer.from('stream\n'), stream, Buffer.from('\nendstream\n'));
        chunks.push(Buffer.from('endobj\n'));
    }
    add('/Type /Catalog /Pages 2 0 R');
    add('/Type /Pages /Count 1 /Kids [3 0 R]');
    add(
        `/Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Page 4 0 R >> >> /Contents 5 0 R`,
    );
    add(
        `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`,
        deflateSync(gray),
    );
    add('', Buffer.from(`q ${width} 0 0 ${height} 0 0 cm /Page Do Q`));
    const end = Buffer.concat(chunks).length;
    const rows = offsets
        .slice(1)
        .map((n) => String(n).padStart(10, '0') + ' 00000 n \n')
        .join('');
    chunks.push(
        Buffer.from(
            'xref\n0 6\n0000000000 65535 f \n' +
                rows +
                'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' +
                end +
                '\n%%EOF\n',
        ),
    );
    return Buffer.concat(chunks);
}
