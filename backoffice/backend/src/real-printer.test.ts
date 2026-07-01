const { sanitizeText, chunkBytes } = require('../../../shared/real-printer.js');

describe('shared real printer adapter', () => {
  test('normalizes unsupported thermal-printer characters', () => {
    expect(sanitizeText('Nasi — “pedas” café')).toBe('Nasi - "pedas" cafe');
  });

  test('chunks bytes for constrained Bluetooth writes without losing data', () => {
    const source = new Uint8Array(53).map((_, index) => index);
    const chunks = chunkBytes(source, 20);
    expect(chunks.map((chunk: Uint8Array) => chunk.length)).toEqual([20, 20, 13]);
    expect(Array.from(chunks.flatMap((chunk: Uint8Array) => Array.from(chunk)))).toEqual(Array.from(source));
  });
});
