export function encodeDetector(artifact) {
    const values = [];
    const header = new TextEncoder().encode(JSON.stringify(artifact, (_, value)=>{
        if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Detector parameters must be finite.');
        if (Array.isArray(value) && value.length && value.every((item)=>typeof item === 'number')) {
            const offset = values.length;
            for (const item of value){
                if (!Number.isFinite(Math.fround(item))) throw new Error('Detector parameters do not fit in float32.');
                values.push(item);
            }
            return {
                $f32: offset,
                n: value.length
            };
        }
        return value;
    }));
    const start = Math.ceil((4 + header.length) / 4) * 4;
    const output = new Uint8Array(start + values.length * 4), view = new DataView(output.buffer);
    view.setUint32(0, header.length, true);
    output.set(header, 4);
    const float = new DataView(new ArrayBuffer(4));
    values.forEach((value, i)=>{
        float.setFloat32(0, value, true);
        for(let byte = 0; byte < 4; byte++)output[start + byte * values.length + i] = float.getUint8(byte);
    });
    return output;
}
export function decodeDetector(data) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const headerLength = view.getUint32(0, true), start = Math.ceil((4 + headerLength) / 4) * 4;
    const count = (data.length - start) / 4;
    if (!Number.isInteger(count) || count < 0) throw new Error('Invalid detector payload length.');
    const raw = new Uint8Array(count * 4);
    for(let i = 0; i < count; i++)for(let b = 0; b < 4; b++)raw[i * 4 + b] = data[start + b * count + i];
    const little = new DataView(raw.buffer), floats = new Float32Array(count);
    for(let i = 0; i < count; i++)floats[i] = little.getFloat32(i * 4, true);
    return JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + headerLength)), (_, value)=>{
        if (!value || typeof value !== 'object' || !('$f32' in value)) return value;
        const { $f32: offset, n } = value;
        if (!Number.isInteger(offset) || !Number.isInteger(n) || offset < 0 || n < 0 || offset + n > count)
            throw new Error('Invalid detector tensor range.');
        const tensor = floats.subarray(offset, offset + n);
        if (!tensor.every(Number.isFinite)) throw new Error('Detector parameters must be finite.');
        return Array.from(tensor);
    });
}
