import { expect, test } from 'vitest';
import { tarEntry } from '../scripts/tar.ts';

const text = (b: Buffer, from: number, length: number) => b.toString('latin1', from, from + length).replace(/\0.*$/s, '');

test('a packed file has its name, size and contents, padded to whole blocks', () => {
  const entry = tarEntry('data/a.bin', Buffer.from('hello'));
  expect(entry.length).toBe(1024);
  expect(text(entry, 0, 100)).toBe('data/a.bin');
  expect(parseInt(text(entry, 124, 12), 8)).toBe(5);
  expect(text(entry, 257, 5)).toBe('ustar');
  expect(text(entry, 512, 5)).toBe('hello');
});

test('the checksum is the sum of the header with its own field blank', () => {
  const head = tarEntry('data/a.bin', Buffer.from('hello')).subarray(0, 512);
  const stated = parseInt(text(head, 148, 8), 8);
  const blank = Buffer.from(head);
  blank.fill(' ', 148, 156);
  expect(stated).toBe(blank.reduce((a, b) => a + b, 0));
});

test('nothing about the computer is recorded: no owner names, no times', () => {
  const entry = tarEntry('data/a.bin', Buffer.from('hello'));
  expect(text(entry, 265, 32)).toBe('');
  expect(text(entry, 297, 32)).toBe('');
  expect(parseInt(text(entry, 136, 12), 8)).toBe(0);
});

test('a name too long for the format is refused, not cut short', () => {
  expect(() => tarEntry('a'.repeat(101), Buffer.alloc(0))).toThrow('too long');
});
