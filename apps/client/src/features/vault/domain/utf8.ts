/** Small strict UTF-8 codec so the Vault does not rely on optional JS globals. */
export function encodeUtf8(value: string): Uint8Array {
  if (typeof value !== "string") throw new Error("INVALID_TEXT");
  // A UTF-16 code unit needs at most three UTF-8 bytes, including a replaced surrogate.
  const bytes = new Uint8Array(value.length * 3);
  let offset = 0;
  try {
    for (const character of value) {
      let point = character.codePointAt(0)!;
      if (point >= 0xd800 && point <= 0xdfff) point = 0xfffd;
      if (point <= 0x7f) {
        bytes[offset++] = point;
      } else if (point <= 0x7ff) {
        bytes[offset++] = 0xc0 | (point >> 6);
        bytes[offset++] = 0x80 | (point & 0x3f);
      } else if (point <= 0xffff) {
        bytes[offset++] = 0xe0 | (point >> 12);
        bytes[offset++] = 0x80 | ((point >> 6) & 0x3f);
        bytes[offset++] = 0x80 | (point & 0x3f);
      } else {
        bytes[offset++] = 0xf0 | (point >> 18);
        bytes[offset++] = 0x80 | ((point >> 12) & 0x3f);
        bytes[offset++] = 0x80 | ((point >> 6) & 0x3f);
        bytes[offset++] = 0x80 | (point & 0x3f);
      }
    }
    return bytes.slice(0, offset);
  } finally {
    bytes.fill(0);
  }
}

export function decodeUtf8(bytes: Uint8Array): string {
  const points = new Uint32Array(Math.min(4096, bytes.length));
  let used = 0;
  let output = "";
  try {
    for (let i = 0; i < bytes.length;) {
      const first = bytes[i++];
      let point: number;
      let count: number;
      if (first <= 0x7f) { point = first; count = 0; }
      else if (first >= 0xc2 && first <= 0xdf) { point = first & 0x1f; count = 1; }
      else if (first >= 0xe0 && first <= 0xef) { point = first & 0x0f; count = 2; }
      else if (first >= 0xf0 && first <= 0xf4) { point = first & 0x07; count = 3; }
      else throw new Error("INVALID_UTF8");
      if (i + count > bytes.length) throw new Error("INVALID_UTF8");
      const second = count ? bytes[i] : 0;
      if ((first === 0xe0 && second < 0xa0) || (first === 0xed && second >= 0xa0)
        || (first === 0xf0 && second < 0x90) || (first === 0xf4 && second >= 0x90)) throw new Error("INVALID_UTF8");
      for (let j = 0; j < count; j += 1) {
        const continuation = bytes[i++];
        if ((continuation & 0xc0) !== 0x80) throw new Error("INVALID_UTF8");
        point = (point << 6) | (continuation & 0x3f);
      }
      points[used++] = point;
      if (used === points.length) {
        output += String.fromCodePoint(...points);
        used = 0;
      }
    }
    if (used) output += String.fromCodePoint(...points.subarray(0, used));
    return output;
  } finally {
    points.fill(0);
  }
}
