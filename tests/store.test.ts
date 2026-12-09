import { describe, expect, it } from 'vitest';
import { Store, type KeyValueStorage } from '../src/lib/store';
import type { Transport } from '../src/lib/sheetsApi';
import { loadScript, type FakeScript } from './fakeAppsScript';

const URL = 'https://script.google.com/macros/s/abc123/exec';
const SECRET = 'test-secret';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
}

/** A transport that runs the real Apps Script code against a fake sheet. It can be switched offline. */
function scriptTransport(script: FakeScript) {
  const state = { offline: false, calls: 0 };
  const transport: Transport = async (config, payload) => {
    state.calls += 1;
    if (state.offline) throw new Error('offline');
    const answer = script.post({ ...payload, secret: config.secret });
    if (!answer.ok) throw new Error(answer.error);
    return answer;
  };
  return { transport, state };
}

const input = (over = {}) => ({
  date: '2026-12-09',
  type: 'expense' as const,
  categoryId: 'cat-food',
  accountId: 'acc-credit',
  amount: 1250,
  description: 'Lunch',
  ...over,
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function connected() {
  const script = loadScript(SECRET);
  const { transport, state } = scriptTransport(script);
  const storage = memoryStorage();
  const store = new Store(storage, transport);
  await store.connect(URL, SECRET);
  return { store, script, state, storage, transport };
}

describe('store without a sheet', () => {
  it('saves, edits and deletes transactions, and keeps them across a reload', () => {
    const storage = memoryStorage();
    const store = new Store(storage, async () => ({ ok: true }));
    const tx = store.saveTransaction(input());
    store.saveTransaction(input({ id: tx.id, amount: 2000 }));
    expect(store.getState().data.transactions).toHaveLength(1);
    expect(store.getState().data.transactions[0].amount).toBe(2000);
    expect(store.getState().sheets.outbox).toHaveLength(0);

    const reloaded = new Store(storage, async () => ({ ok: true }));
    expect(reloaded.getState().data.transactions[0].amount).toBe(2000);

    reloaded.deleteTransaction(tx.id);
    expect(reloaded.getState().data.transactions).toHaveLength(0);
  });

  it('refuses invalid transactions', () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    expect(() => store.saveTransaction(input({ amount: 0 }))).toThrow(/amount/i);
    expect(() => store.saveTransaction(input({ date: '2026-02-30' }))).toThrow(/date/i);
    expect(() => store.saveTransaction(input({ categoryId: 'cat-salary' }))).toThrow(/category/i);
    expect(() => store.saveTransaction(input({ accountId: 'nope' }))).toThrow(/account/i);
  });

  it('guards category and account names and deletion', () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    expect(() => store.addCategory('groceries', 'expense', '🛒')).toThrow(/already/);
    expect(() => store.addCategory('  ', 'expense', '')).toThrow(/name/);
    store.addCategory('Pets', 'expense', '🐾');
    expect(store.getState().data.categories.at(-1)).toMatchObject({ name: 'Pets', icon: '🐾' });
    store.addAccount('Travel card', 'credit');
    expect(() => store.addAccount('travel card', 'bank')).toThrow(/already/);

    store.saveTransaction(input());
    expect(() => store.deleteCategory('cat-food')).toThrow(/used by 1 transaction\./);
    expect(() => store.deleteAccount('acc-credit')).toThrow(/used by 1 transaction\./);
    store.deleteCategory('cat-travel');
    expect(store.getState().data.categories.some((c) => c.id === 'cat-travel')).toBe(false);
  });

  it('saves a transfer between two different accounts', () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    const transfer = input({ type: 'transfer' as const, categoryId: '', accountId: 'acc-bank', toAccountId: 'acc-credit', amount: 5000 });
    expect(store.saveTransaction(transfer)).toMatchObject({ type: 'transfer', categoryId: '', toAccountId: 'acc-credit' });
    expect(() => store.saveTransaction({ ...transfer, toAccountId: 'acc-bank' })).toThrow(/different/);
    expect(() => store.saveTransaction({ ...transfer, toAccountId: null })).toThrow(/goes to/);
    // The receiving account counts as in use.
    expect(() => store.deleteAccount('acc-credit')).toThrow(/used by 1 transaction\./);
    // Spending never keeps a receiving account.
    expect(store.saveTransaction(input({ toAccountId: 'acc-bank' })).toAccountId).toBeNull();
  });

  it('fills in fields missing from data saved by an earlier version', () => {
    const storage = memoryStorage();
    storage.setItem('expense-tracker:data', JSON.stringify({
      transactions: [{ id: 'old', date: '2026-12-09', type: 'expense', categoryId: 'cat-food', accountId: 'acc-cash', amount: 500, description: '', updatedAt: '' }],
      categories: [{ id: 'cat-food', name: 'Food and drink', type: 'expense' }, { id: 'custom', name: 'Pets', type: 'expense' }],
      accounts: [{ id: 'acc-cash', name: 'Cash', kind: 'cash' }],
      settings: { currency: 'SGD' },
    }));
    const { data } = new Store(storage, async () => ({ ok: true })).getState();
    expect(data.categories.map((c) => c.icon)).toEqual(['🍜', '🏷️']);
    expect(data.accounts[0].openingBalance).toBe(0);
    expect(data.transactions[0].toAccountId).toBeNull();
    expect(data.settings.currency).toBe('SGD');
  });

  it('sets, replaces and removes the budget from a month onward, and keeps it across a reload', () => {
    const storage = memoryStorage();
    const store = new Store(storage, async () => ({ ok: true }));
    store.setBudget('2026-01', 200000);
    store.setBudget('2026-07', 240000);
    store.setBudget('2026-07', 250000);
    expect(store.getState().data.budgets).toEqual([
      { from: '2026-01', amount: 200000 },
      { from: '2026-07', amount: 250000 },
    ]);
    store.setBudget('2026-10', null);
    const reloaded = new Store(storage, async () => ({ ok: true }));
    expect(reloaded.getState().data.budgets).toEqual([
      { from: '2026-01', amount: 200000 },
      { from: '2026-07', amount: 250000 },
      { from: '2026-10', amount: null },
    ]);
    // Removing a budget where none applies leaves nothing behind.
    const empty = new Store(memoryStorage(), async () => ({ ok: true }));
    empty.setBudget('2026-03', null);
    expect(empty.getState().data.budgets).toEqual([]);
  });

  it('refuses a budget that is not an amount above zero and keeps the old one', () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    store.setBudget('2026-01', 200000);
    expect(() => store.setBudget('2026-02', 0)).toThrow(/budget/i);
    expect(() => store.setBudget('2026-02', -500)).toThrow(/budget/i);
    expect(() => store.setBudget('2026-02', Number.NaN)).toThrow(/budget/i);
    expect(() => store.setBudget('December', 1000)).toThrow(/month/i);
    expect(store.getState().data.budgets).toEqual([{ from: '2026-01', amount: 200000 }]);
  });

  it('saves spending that goes over the budget', () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    store.setBudget('2026-12', 1000);
    expect(store.saveTransaction(input({ amount: 5000 })).amount).toBe(5000);
  });

  it('marks refund categories, and only income categories can be marked', () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    const marked = () => store.getState().data.categories.filter((c) => c.refund).map((c) => c.name);
    expect(marked()).toEqual(['Refund']);
    store.addCategory('Meal refunds', 'income', '🍽️', true);
    store.addCategory('Pets', 'expense', '🐾', true);
    expect(marked()).toEqual(['Refund', 'Meal refunds']);
    const salary = store.getState().data.categories.find((c) => c.id === 'cat-salary')!;
    store.updateCategory(salary.id, salary.name, salary.icon, true);
    store.updateCategory('cat-refund', 'Refund', '↩️', false);
    expect(marked()).toEqual(['Salary', 'Meal refunds']);
  });

  it('attaches a refund to one spending and refuses anything else', () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    const dinner = store.saveTransaction(input({ amount: 12000 }));
    const lunch = store.saveTransaction(input({ amount: 4000 }));
    const refund = input({ type: 'income' as const, categoryId: 'cat-refund', accountId: 'acc-bank', amount: 9000 });

    const saved = store.saveTransaction({ ...refund, refundOf: dinner.id });
    expect(saved.refundOf).toBe(dinner.id);
    // Attaching it to another spending replaces the first attachment.
    expect(store.saveTransaction({ ...refund, id: saved.id, refundOf: lunch.id }).refundOf).toBe(lunch.id);

    expect(() => store.saveTransaction({ ...refund, categoryId: 'cat-salary', refundOf: dinner.id })).toThrow(/refund category/i);
    expect(() => store.saveTransaction(input({ refundOf: dinner.id }))).toThrow(/refund category/i);
    expect(() => store.saveTransaction({ ...refund, refundOf: saved.id })).toThrow(/spending/i);
    expect(() => store.saveTransaction({ ...refund, refundOf: 'missing' })).toThrow(/spending/i);
  });

  it('keeps a refund and detaches it when its spending is deleted', () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    const dinner = store.saveTransaction(input({ amount: 12000 }));
    const refund = store.saveTransaction(
      input({ type: 'income' as const, categoryId: 'cat-refund', accountId: 'acc-bank', amount: 9000, refundOf: dinner.id }),
    );
    store.deleteTransaction(dinner.id);
    expect(store.getState().data.transactions).toMatchObject([{ id: refund.id, refundOf: null, amount: 9000 }]);
  });

  it('loads older data with no budget, no attachments and the Refund category marked', () => {
    const storage = memoryStorage();
    storage.setItem('expense-tracker:data', JSON.stringify({
      transactions: [{ id: 'old', date: '2026-12-09', type: 'income', categoryId: 'cat-refund', accountId: 'acc-cash', toAccountId: null, amount: 500, description: '', updatedAt: '' }],
      categories: [{ id: 'cat-refund', name: 'Refund', type: 'income', icon: '↩️' }, { id: 'cat-salary', name: 'Salary', type: 'income', icon: '💼' }],
      accounts: [{ id: 'acc-cash', name: 'Cash', kind: 'cash', openingBalance: 0 }],
      settings: { currency: 'USD' },
    }));
    const { data } = new Store(storage, async () => ({ ok: true })).getState();
    expect(data.budgets).toEqual([]);
    expect(data.transactions).toMatchObject([{ id: 'old', refundOf: null, amount: 500 }]);
    expect(data.categories.map((c) => c.refund)).toEqual([true, false]);
  });

  it('accepts only real currency codes', () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    store.setCurrency('sgd');
    expect(store.getState().data.settings.currency).toBe('SGD');
    expect(() => store.setCurrency('dollars')).toThrow();
  });
});

describe('store with a connected sheet', () => {
  it('rejects a URL that is not an Apps Script web app', async () => {
    const store = new Store(memoryStorage(), async () => ({ ok: true }));
    await expect(store.connect('https://docs.google.com/spreadsheets/d/abc', SECRET)).rejects.toThrow(/exec/);
  });

  it('does not connect when the secret is wrong', async () => {
    const script = loadScript(SECRET);
    const store = new Store(memoryStorage(), scriptTransport(script).transport);
    await expect(store.connect(URL, 'wrong')).rejects.toThrow(/secret/i);
    expect(store.getState().sheets.status).toBe('off');
  });

  it('sends everything already in the app when it connects to an empty sheet', async () => {
    const script = loadScript(SECRET);
    const store = new Store(memoryStorage(), scriptTransport(script).transport);
    store.saveTransaction(input());
    store.saveTransaction(input({ date: '2026-12-01', amount: 500 }));
    await store.connect(URL, SECRET);
    expect(script.sheet.dataRows().map((r) => [r[1], r[7]])).toEqual([
      ['2026-12-01', 5],
      ['2026-12-09', 12.5],
    ]);
  });

  it('writes each add, edit and delete to the sheet', async () => {
    const { store, script } = await connected();
    const a = store.saveTransaction(input());
    const b = store.saveTransaction(input({ type: 'income', categoryId: 'cat-salary', accountId: 'acc-bank', amount: 300000, description: 'December pay' }));
    await settle();
    expect(script.sheet.dataRows()).toHaveLength(2);
    expect(script.sheet.dataRows()[1].slice(2, 10)).toEqual(['Income', 'Salary', 'Bank account', 'Bank account', '', 3000, 3000, 'December pay']);

    store.saveTransaction(input({ id: a.id, amount: 1999, description: 'Dinner' }));
    await settle();
    expect(script.sheet.dataRows()).toHaveLength(2);
    expect(script.sheet.dataRows()[0].slice(7, 10)).toEqual([19.99, -19.99, 'Dinner']);

    store.deleteTransaction(b.id);
    await settle();
    expect(script.sheet.dataRows().map((r) => r[0])).toEqual([a.id]);
    expect(store.getState().sheets).toMatchObject({ status: 'idle', outbox: [], error: null });
  });

  it('keeps changes made offline and sends them on the next try', async () => {
    const { store, script, state, storage, transport } = await connected();
    state.offline = true;
    const a = store.saveTransaction(input());
    store.saveTransaction(input({ id: a.id, amount: 3000 }));
    const b = store.saveTransaction(input({ amount: 700 }));
    store.deleteTransaction(b.id);
    await settle();
    expect(store.getState().sheets.status).toBe('error');
    expect(script.sheet.dataRows()).toHaveLength(0);
    // The two saves of the same transaction collapse into one waiting change.
    expect(store.getState().sheets.outbox.map((op) => op.op)).toEqual(['upsert', 'delete']);

    // The outbox survives a reload of the page.
    const reloaded = new Store(storage, transport);
    expect(reloaded.getState().sheets.outbox).toHaveLength(2);
    state.offline = false;
    await reloaded.flush();
    expect(script.sheet.dataRows().map((r) => [r[0], r[7]])).toEqual([[a.id, 30]]);
    expect(reloaded.getState().sheets.outbox).toHaveLength(0);
  });

  it('updates the sheet rows when a category or account is renamed', async () => {
    const { store, script } = await connected();
    store.saveTransaction(input());
    await settle();
    store.saveTransaction(input({ type: 'transfer' as const, categoryId: '', accountId: 'acc-bank', toAccountId: 'acc-credit', amount: 5000 }));
    await settle();
    store.updateCategory('cat-food', 'Eating out', '🍽️');
    store.updateAccount('acc-credit', 'Visa', 'credit');
    await settle();
    expect(script.sheet.dataRows()[0].slice(3, 6)).toEqual(['Eating out', 'Visa', 'Credit card']);
    // The transfer's receiving account is renamed too.
    expect(script.sheet.dataRows()[1].slice(4, 7)).toEqual(['Bank account', 'Bank account', 'Visa']);
  });

  it('loads transactions from the sheet, creating names it does not know', async () => {
    const { store, script } = await connected();
    store.saveTransaction(input());
    await settle();
    script.post({
      secret: SECRET,
      action: 'batch',
      ops: [{ op: 'upsert', row: { id: 'from-sheet', date: '2026-12-05', type: 'expense', category: 'Pets', account: 'Travel card', accountType: 'Credit card', toAccount: '', amount: 42, description: 'Vet', updatedAt: '' } }],
    });
    const result = await store.pullAll();
    expect(result).toEqual({ count: 2, skipped: 0 });
    const { data } = store.getState();
    const pulled = data.transactions.find((t) => t.id === 'from-sheet')!;
    expect(pulled.amount).toBe(4200);
    expect(data.categories.find((c) => c.id === pulled.categoryId)?.name).toBe('Pets');
    expect(data.accounts.find((a) => a.id === pulled.accountId)).toMatchObject({ name: 'Travel card', kind: 'credit' });
  });

  it('sends nothing to the sheet when the budget changes', async () => {
    const { store, state } = await connected();
    const calls = state.calls;
    store.setBudget('2026-12', 200000);
    store.setBudget('2026-12', null);
    await settle();
    expect(state.calls).toBe(calls);
    expect(store.getState().sheets.outbox).toHaveLength(0);
  });

  it('writes the attachment in a "Refund of" column and reads it back', async () => {
    const { store, script } = await connected();
    store.addCategory('Meal refunds', 'income', '🍽️', true);
    const meals = store.getState().data.categories.find((c) => c.name === 'Meal refunds')!;
    const dinner = store.saveTransaction(input({ amount: 12000, description: 'Dinner' }));
    store.saveTransaction(
      input({ type: 'income' as const, categoryId: meals.id, accountId: 'acc-bank', amount: 9000, description: 'From Sam and Jo', refundOf: dinner.id }),
    );
    store.setBudget('2026-12', 200000);
    await settle();
    expect(script.sheet.cells[0][11]).toBe('Refund of');
    expect(script.sheet.dataRows().map((r) => [r[2], r[3], r[11]])).toEqual([
      ['Spending', 'Food and drink', ''],
      ['Income', 'Meal refunds', dinner.id],
    ]);

    const before = store.getState().data;
    await store.pushAll();
    await store.pullAll();
    const after = store.getState().data;
    expect(after.transactions.find((t) => t.description === 'From Sam and Jo')?.refundOf).toBe(dinner.id);
    expect(after.budgets).toEqual(before.budgets);
    expect(after.categories.filter((c) => c.refund).map((c) => c.name)).toEqual(['Refund', 'Meal refunds']);
  });

  it('detaches refunds in the sheet when their spending is deleted', async () => {
    const { store, script } = await connected();
    const dinner = store.saveTransaction(input({ amount: 12000 }));
    store.saveTransaction(input({ type: 'income' as const, categoryId: 'cat-refund', accountId: 'acc-bank', amount: 9000, refundOf: dinner.id }));
    await settle();
    store.deleteTransaction(dinner.id);
    await settle();
    expect(script.sheet.dataRows().map((r) => [r[2], r[11]])).toEqual([['Income', '']]);
  });

  it('marks a category that holds an attached refund when loading on a device that does not know it', async () => {
    const { store, script } = await connected();
    script.post({
      secret: SECRET,
      action: 'replace',
      rows: [
        { id: 'dinner', date: '2026-12-05', type: 'expense', category: 'Food and drink', account: 'Credit card', accountType: 'Credit card', toAccount: '', amount: 120, description: 'Dinner', updatedAt: '', refundOf: '' },
        { id: 'repaid', date: '2026-12-08', type: 'income', category: 'Meal refunds', account: 'Bank account', accountType: 'Bank account', toAccount: '', amount: 90, description: 'From Sam', updatedAt: '', refundOf: 'dinner' },
        { id: 'stray', date: '2026-12-08', type: 'income', category: 'Refund', account: 'Bank account', accountType: 'Bank account', toAccount: '', amount: 5, description: '', updatedAt: '', refundOf: 'not-in-sheet' },
      ],
    });
    await store.pullAll();
    const { data } = store.getState();
    expect(data.categories.find((c) => c.name === 'Meal refunds')).toMatchObject({ type: 'income', refund: true });
    expect(data.transactions.find((t) => t.id === 'repaid')?.refundOf).toBe('dinner');
    expect(data.transactions.find((t) => t.id === 'stray')?.refundOf).toBeNull();
  });

  it('stops syncing after disconnecting', async () => {
    const { store, script, state } = await connected();
    store.disconnect();
    const calls = state.calls;
    store.saveTransaction(input());
    await settle();
    expect(state.calls).toBe(calls);
    expect(script.sheet.dataRows()).toHaveLength(0);
    expect(store.getState().sheets.status).toBe('off');
  });
});
