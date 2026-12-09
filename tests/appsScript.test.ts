import { describe, expect, it } from 'vitest';
import { loadScript } from './fakeAppsScript';

const SECRET = 'test-secret';

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  date: '2026-12-09',
  type: 'expense',
  category: 'Groceries',
  account: 'Credit card',
  accountType: 'Credit card',
  toAccount: '',
  amount: 12.5,
  description: 'Weekly shop',
  updatedAt: '2026-12-09T10:00:00.000Z',
  refundOf: '',
  ...over,
});

describe('Apps Script web app', () => {
  it('rejects a request with the wrong secret and writes nothing', () => {
    const script = loadScript(SECRET);
    const answer = script.post({ secret: 'nope', action: 'batch', ops: [{ op: 'upsert', row: row('a') }] });
    expect(answer.ok).toBe(false);
    expect(script.sheet.getLastRow()).toBe(0);
  });

  it('writes a header row and appends new transactions', () => {
    const script = loadScript(SECRET);
    const answer = script.post({
      secret: SECRET,
      action: 'batch',
      ops: [
        { op: 'upsert', row: row('a') },
        { op: 'upsert', row: row('b', { type: 'income', category: 'Salary', amount: 3000 }) },
      ],
    });
    expect(answer).toEqual({ ok: true, rows: 2 });
    expect(script.sheet.cells[0][0]).toBe('ID');
    expect(script.sheet.dataRows()).toEqual([
      ['a', '2026-12-09', 'Spending', 'Groceries', 'Credit card', 'Credit card', '', 12.5, -12.5, 'Weekly shop', '2026-12-09T10:00:00.000Z', ''],
      ['b', '2026-12-09', 'Income', 'Salary', 'Credit card', 'Credit card', '', 3000, 3000, 'Weekly shop', '2026-12-09T10:00:00.000Z', ''],
    ]);
  });

  it('updates an existing row in place instead of adding a second one', () => {
    const script = loadScript(SECRET);
    script.post({ secret: SECRET, action: 'batch', ops: [{ op: 'upsert', row: row('a') }, { op: 'upsert', row: row('b') }] });
    script.post({ secret: SECRET, action: 'batch', ops: [{ op: 'upsert', row: row('a', { amount: 20, description: 'Edited' }) }] });
    const rows = script.sheet.dataRows();
    expect(rows).toHaveLength(2);
    expect(rows[0][7]).toBe(20);
    expect(rows[0][9]).toBe('Edited');
  });

  it('deletes the right rows when a batch mixes deletes and new rows', () => {
    const script = loadScript(SECRET);
    script.post({
      secret: SECRET,
      action: 'batch',
      ops: ['a', 'b', 'c', 'd'].map((id) => ({ op: 'upsert', row: row(id) })),
    });
    script.post({
      secret: SECRET,
      action: 'batch',
      ops: [
        { op: 'delete', id: 'b' },
        { op: 'upsert', row: row('e') },
        { op: 'delete', id: 'd' },
        { op: 'delete', id: 'missing' },
      ],
    });
    expect(script.sheet.dataRows().map((r) => r[0])).toEqual(['a', 'c', 'e']);
  });

  it('drops a row that is added and deleted in the same batch', () => {
    const script = loadScript(SECRET);
    script.post({
      secret: SECRET,
      action: 'batch',
      ops: [{ op: 'upsert', row: row('a') }, { op: 'upsert', row: row('b') }, { op: 'delete', id: 'a' }],
    });
    expect(script.sheet.dataRows().map((r) => r[0])).toEqual(['b']);
  });

  it('replaces all rows, including when the new set is smaller', () => {
    const script = loadScript(SECRET);
    script.post({ secret: SECRET, action: 'replace', rows: [row('a'), row('b'), row('c')] });
    const answer = script.post({ secret: SECRET, action: 'replace', rows: [row('z')] });
    expect(answer.rows).toBe(1);
    expect(script.sheet.dataRows().map((r) => r[0])).toEqual(['z']);
  });

  it('lists rows in the shape the app sent them', () => {
    const script = loadScript(SECRET);
    const sent = [row('a'), row('b', { type: 'income', category: 'Salary', amount: 3000 })];
    script.post({ secret: SECRET, action: 'replace', rows: sent });
    expect(script.post({ secret: SECRET, action: 'list' }).rows).toEqual(sent);
  });

  it('writes a transfer with both accounts and a signed amount of zero', () => {
    const script = loadScript(SECRET);
    const transfer = row('t', { type: 'transfer', category: '', account: 'Bank account', accountType: 'Bank account', toAccount: 'Credit card', amount: 250, description: 'Card bill' });
    script.post({ secret: SECRET, action: 'batch', ops: [{ op: 'upsert', row: transfer }] });
    expect(script.sheet.dataRows()[0].slice(2, 10)).toEqual(['Transfer', '', 'Bank account', 'Bank account', 'Credit card', 250, 0, 'Card bill']);
    expect(script.post({ secret: SECRET, action: 'list' }).rows).toEqual([transfer]);
  });

  it('writes the spending a refund belongs to in the last column and lists it back', () => {
    const script = loadScript(SECRET);
    const refund = row('r', { type: 'income', category: 'Meal refunds', account: 'Bank account', accountType: 'Bank account', amount: 90, description: 'From Sam', refundOf: 'a' });
    script.post({ secret: SECRET, action: 'batch', ops: [{ op: 'upsert', row: row('a') }, { op: 'upsert', row: refund }] });
    expect(script.sheet.cells[0]).toHaveLength(12);
    expect(script.sheet.cells[0][11]).toBe('Refund of');
    expect(script.sheet.dataRows().map((r) => [r[2], r[8], r[11]])).toEqual([['Spending', -12.5, ''], ['Income', 90, 'a']]);
    expect(script.post({ secret: SECRET, action: 'list' }).rows[1]).toEqual(refund);
  });

  it('adds the "Refund of" header to a sheet created before the column existed', () => {
    const script = loadScript(SECRET);
    script.post({ secret: SECRET, action: 'replace', rows: [row('a')] });
    script.sheet.cells[0] = script.sheet.cells[0].slice(0, 11);
    script.post({ secret: SECRET, action: 'ping' });
    expect(script.sheet.cells[0][11]).toBe('Refund of');
    expect(script.sheet.dataRows()).toHaveLength(1);
  });

  it('reads a date that Sheets converted into a date cell', () => {
    const script = loadScript(SECRET);
    script.post({ secret: SECRET, action: 'replace', rows: [row('a')] });
    script.sheet.cells[1][1] = new Date('2026-12-09T00:00:00Z');
    expect(script.post({ secret: SECRET, action: 'list' }).rows[0].date).toBe('2026-12-09');
  });

  it('answers a ping with the row count', () => {
    const script = loadScript(SECRET);
    expect(script.post({ secret: SECRET, action: 'ping' })).toEqual({ ok: true, spreadsheet: 'Test spreadsheet', rows: 0 });
  });
});
