/** One file in the tar format, with no owner and no date. */
export function tarEntry(name: string, contents: Buffer): Buffer {
  if (Buffer.byteLength(name) > 100) throw new Error(`${name}: name too long`);
  const head = Buffer.alloc(512);
  const octal = (value: number, at: number, length: number) => head.write(value.toString(8).padStart(length - 1, '0'), at);
  head.write(name, 0);
  octal(0o644, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(contents.length, 124, 12);
  octal(0, 136, 12);
  head.fill(' ', 148, 156);
  head.write('0', 156);
  head.write('ustar\x0000', 257);
  head.write(`${head.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
  return Buffer.concat([head, contents, Buffer.alloc((512 - (contents.length % 512)) % 512)]);
}
