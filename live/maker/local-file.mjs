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
                        'The browser could not read this file. Select a local copy or try Firefox.',
                        { cause: reader.error },
                    ),
                );
            reader.readAsArrayBuffer(blob.slice(0, blob.size, blob.type));
        });
    }
}
export const localBytes = (blob) => read(blob, false);
export const localText = (file) => read(file, true);
