// Keep file access inside the browser. Retry only the WebKit read failure,
// never cancellation, format errors or access denials.
async function read(blob, asText) {
    try {
        return asText ? await blob.text() : await blob.arrayBuffer();
    } catch (error) {
        if (error.name !== 'NotReadableError' || typeof FileReader === 'undefined') throw error;
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                if (reader.result.byteLength !== blob.size)
                    reject(Error('Incomplete read. Select a local copy of the file.'));
                else resolve(asText ? new TextDecoder().decode(reader.result) : reader.result);
            };
            reader.onabort = () => reject(reader.error || error);
            reader.onerror = () =>
                reject(
                    Error(
                        'The browser could not read this file. Drop a downloaded copy into the designer or use Open File in Safari.command on Mac.',
                        { cause: reader.error },
                    ),
                );
            reader.readAsArrayBuffer(blob.slice(0, blob.size, blob.type));
        });
    }
}
export const localBytes = (blob) => read(blob, false);
export const localText = (file) => read(file, true);

// The optional Finder launcher sends one selected input in the document.
// Consume it once without requesting a browser file handle or a second URL.
export function takeSelection() {
    const node = document.querySelector('template#cantus-input');
    if (!node || location.hostname !== '127.0.0.1') return;
    node.remove();
    const name = node.dataset.name;
    const data = node.content.textContent;
    const bytes = Uint8Array.fromBase64
        ? Uint8Array.fromBase64(data)
        : Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    return {
        name,
        size: bytes.byteLength,
        arrayBuffer: async () => bytes.buffer,
        text: async () => new TextDecoder().decode(bytes),
        imageData: data,
    };
}
