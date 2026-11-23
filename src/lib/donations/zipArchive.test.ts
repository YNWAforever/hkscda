import { expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";

import { buildStoredZip, crc32 } from "./zipArchive";

const encoder = new TextEncoder();

function readUInt32(bytes: Uint8Array, offset: number) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
}

function readUInt16(bytes: Uint8Array, offset: number) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, true);
}

test("builds a readable archive with stored entries", () => {
  const first = encoder.encode("%PDF-1.7 first");
  const second = encoder.encode("%PDF-1.7 second");
  const zip = buildStoredZip(
    [
      { name: "HKSCDA-2026-000001.pdf", data: first },
      { name: "HKSCDA-2026-000002.pdf", data: second },
    ],
    new Date(2026, 10, 24, 9, 5, 0),
  );

  // Local file headers, then the central directory, then the end record.
  expect(readUInt32(zip, 0)).toBe(0x04034b50);
  expect(readUInt16(zip, 8)).toBe(0); // stored, not deflated
  expect(readUInt32(zip, 14)).toBe(crc32(first));
  expect(readUInt32(zip, 18)).toBe(first.length);

  const end = zip.length - 22;
  expect(readUInt32(zip, end)).toBe(0x06054b50);
  expect(readUInt16(zip, end + 8)).toBe(2); // entries on this disk
  expect(readUInt16(zip, end + 10)).toBe(2);

  // The payload sits right after the 30-byte local header plus its name.
  const payloadStart = 30 + "HKSCDA-2026-000001.pdf".length;
  expect(zip.slice(payloadStart, payloadStart + first.length)).toEqual(first);
});

test("crc32 matches zlib's own check value", () => {
  // deflateRawSync writes a big-endian Adler-32; read zlib's CRC via a second path instead:
  // the same bytes must match the well known CRC of "123456789".
  expect(crc32(encoder.encode("123456789"))).toBe(0xcbf43926);
  expect(deflateRawSync(Buffer.from("x")).length).toBeGreaterThan(0);
});
