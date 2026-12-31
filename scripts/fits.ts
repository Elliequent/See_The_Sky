/** Reads tables in FITS files, the format of the Hubble archive. */
const BLOCK = 2880;
const SIZES: Record<string, number> = { D: 8, E: 4, J: 4, I: 2, B: 1, L: 1 };

export interface Table {
  /** Bytes from the start of the file to the first row, and in each row. */
  start: number;
  width: number;
  rows: number;
  columns: Map<string, { at: number; type: string }>;
}

/** Works out the layout from the beginning of a file whose first table is the one wanted. */
export function tableOf(file: Buffer): Table {
  const headers: Map<string, string>[] = [];
  let at = 0;
  while (headers.length < 2) {
    const cards = new Map<string, string>();
    for (;; at += 80) {
      if (at + 80 > file.length) throw new Error('The header of the file is cut off');
      const card = file.toString('latin1', at, at + 80);
      const name = card.slice(0, 8).trim();
      if (name === 'END') break;
      if (card[8] === '=') cards.set(name, /^'/.test(card.slice(10).trim()) ? card.slice(10).trim().slice(1).split("'")[0].trim() : card.slice(10).split('/')[0].trim());
    }
    at = Math.ceil((at + 80) / BLOCK) * BLOCK;
    headers.push(cards);
  }
  const h = headers[1];
  const columns: Table['columns'] = new Map();
  let offset = 0;
  for (let k = 1; k <= Number(h.get('TFIELDS')); k++) {
    const [, count, type] = /^(\d*)([A-Z])/.exec(h.get(`TFORM${k}`) ?? '') ?? [];
    if (!(type in SIZES)) throw new Error(`The table has a kind of column this can't read: ${h.get(`TFORM${k}`)}`);
    columns.set(h.get(`TTYPE${k}`)!, { at: offset, type });
    offset += SIZES[type] * Number(count || 1);
  }
  const width = Number(h.get('NAXIS1'));
  if (offset !== width) throw new Error('The header of the file does not add up');
  return { start: at, width, rows: Number(h.get('NAXIS2')), columns };
}

/** The wanted columns of some whole rows. True is 1 and false is 0. */
export function rowsOf(t: Table, data: Buffer, wanted: string[]): number[][] {
  if (data.length % t.width) throw new Error('The data is cut off');
  const columns = wanted.map((name) => {
    const c = t.columns.get(name);
    if (!c) throw new Error(`The table has no column ${name}`);
    return c;
  });
  return Array.from({ length: data.length / t.width }, (_, i) => columns.map(({ at, type }) => {
    const from = i * t.width + at;
    if (type === 'D') return data.readDoubleBE(from);
    if (type === 'E') return data.readFloatBE(from);
    if (type === 'J') return data.readInt32BE(from);
    if (type === 'I') return data.readInt16BE(from);
    return type === 'L' ? (data[from] === 84 ? 1 : 0) : data[from];
  }));
}
