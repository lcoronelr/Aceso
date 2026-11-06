import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv.util.js';

describe('parseCsv', () => {
  it('parses a simple comma-separated file with a trailing newline', () => {
    expect(parseCsv('a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('handles quotes, escaped quotes, and delimiters or newlines inside quotes', () => {
    expect(parseCsv('name,note\n"Pérez, Ana","dijo ""hola""\nadiós"\n')).toEqual([
      ['name', 'note'],
      ['Pérez, Ana', 'dijo "hola"\nadiós'],
    ]);
  });

  it('accepts CRLF line endings, a UTF-8 BOM, and skips blank lines', () => {
    expect(parseCsv('\uFEFFa,b\r\n\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('detects semicolon-delimited exports from Spanish-locale spreadsheets', () => {
    expect(parseCsv('codigo;nombre\n12;Casa 12, frente\n')).toEqual([
      ['codigo', 'nombre'],
      ['12', 'Casa 12, frente'],
    ]);
  });

  it('keeps empty trailing fields', () => {
    expect(parseCsv('a,b,c\n1,,\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', ''],
    ]);
  });
});
