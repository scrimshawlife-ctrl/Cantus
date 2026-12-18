// Some Mac drivers return a context even though shader queries cannot run.
// Avoid requesting a second unusable context when opening the designer.
let unavailable = false;
export function graphicsContext(canvas, options) {
    if (unavailable) return null;
    const gl = canvas.getContext('webgl2', options);
    if (usableContext(gl)) return gl;
    unavailable = true;
    return null;
}

export function usableContext(gl) {
    return Boolean(
        gl &&
        !gl.isContextLost() &&
        gl.getShaderPrecisionFormat(gl.VERTEX_SHADER, gl.HIGH_FLOAT)?.precision &&
        gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision
    );
}
