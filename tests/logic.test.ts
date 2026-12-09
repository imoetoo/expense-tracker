import { describe, expect, it } from 'vitest';
import { addDays, addMonths, isValidISO, monthGrid, withMonth } from '../src/lib/dates';
import { formatCompact, parseAmount } from '../src/lib/money';
import {
  balances,
  budgetFor,
  budgetSummary,
  byCategory,
  byDescription,
  byKind,
  groupByDay,
  inMonth,
  refundsBySpending,
  search,
  totals,
  totalsBy,
} from '../src/lib/summary';
import { fromRows, toRow } from '../src/lib/sheetRows';
import { defaultData } from '../src/lib/defaults';
import type { AppData, BudgetChange, Transaction } from '../src/types';

const tx = (over: Partial<Transaction>): Transaction => ({
  id: over.id ?? Math.random().toString(36).slice(2),
  date: '2026-12-09',
  type: 'expense',
  categoryId: 'cat-food',
  accountId: 'acc-credit',
  toAccountId: null,
  refundOf: null,
  amount: 1000,
  description: '',
  updatedAt: '2026-12-09T10:00:00.000Z',
  ...over,
});

describe('dates', () => {
  it('crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('clamps the day when the target month is shorter', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(withMonth('2026-05-31', '2026-06')).toBe('2026-06-30');
  });

  it('rejects dates that do not exist', () => {
    expect(isValidISO('2026-02-30')).toBe(false);
    expect(isValidISO('2026-2-3')).toBe(false);
    expect(isValidISO('2026-02-28')).toBe(true);
  });

  it('lays a month out in whole weeks starting on Monday', () => {
    // 1 December 2026 is a Tuesday.
    const grid = monthGrid('2026-12');
    expect(grid.length % 7).toBe(0);
    expect(grid.slice(0, 3)).toEqual([null, '2026-12-01', '2026-12-02']);
    expect(grid.filter(Boolean)).toHaveLength(31);
    // 1 February 2027 is a Monday, so there is no padding in front.
    expect(monthGrid('2027-02')[0]).toBe('2027-02-01');
  });
});

describe('money', () => {
  it('reads typed amounts into cents', () => {
    expect(parseAmount('12')).toBe(1200);
    expect(parseAmount('12.5')).toBe(1250);
    expect(parseAmount('12,50')).toBe(1250);
    expect(parseAmount('1,234.56')).toBe(123456);
    expect(parseAmount('1.234,56')).toBe(123456);
    expect(parseAmount('1,234')).toBe(123400);
    expect(parseAmount(' 0.07 ')).toBe(7);
    expect(parseAmount('19.99')).toBe(1999);
  });

  it('rejects text that is not a positive amount', () => {
    for (const bad of ['', '0', '0.00', '-5', 'abc', '1.234', '1..2', '12.']) {
      expect(parseAmount(bad)).toBeNull();
    }
  });

  it('shortens amounts for calendar cells', () => {
    expect(formatCompact(1250)).toMatch(/^12[.,]50$/);
    expect(formatCompact(123456)).toMatch(/^1[.,\s]?235$/);
  });
});

describe('summary', () => {
  const data = defaultData();
  const list = [
    tx({ id: 'a', amount: 1250, categoryId: 'cat-food', accountId: 'acc-credit' }),
    tx({ id: 'b', amount: 4000, categoryId: 'cat-groceries', accountId: 'acc-bank', date: '2026-12-08' }),
    tx({ id: 'c', amount: 750, categoryId: 'cat-food', accountId: 'acc-cash', date: '2026-12-08' }),
    tx({ id: 'd', type: 'income', amount: 300000, categoryId: 'cat-salary', accountId: 'acc-bank', date: '2026-12-01' }),
    tx({ id: 'e', amount: 9900, categoryId: 'cat-travel', accountId: 'acc-credit', date: '2026-11-30' }),
  ];
  const cardBill = tx({ id: 't', type: 'transfer', categoryId: '', accountId: 'acc-bank', toAccountId: 'acc-credit', amount: 5000, description: 'Card bill' });

  it('adds income and spending separately', () => {
    expect(totals(inMonth(list, '2026-12'))).toEqual({ income: 300000, expense: 6000, net: 294000, count: 4 });
    expect(totals([])).toEqual({ income: 0, expense: 0, net: 0, count: 0 });
  });

  it('groups totals by day and by month', () => {
    expect(totalsBy(list, 10).get('2026-12-08')).toMatchObject({ expense: 4750, count: 2 });
    expect(totalsBy(list, 7).get('2026-11')).toMatchObject({ expense: 9900, income: 0 });
  });

  it('ranks categories of one type with their share', () => {
    const shares = byCategory(inMonth(list, '2026-12'), data.categories, 'expense');
    expect(shares.map((s) => [s.name, s.total])).toEqual([
      ['Groceries', 4000],
      ['Food and drink', 2000],
    ]);
    expect(shares[0].share).toBeCloseTo(4000 / 6000);
    expect(byCategory(list, data.categories, 'income')).toHaveLength(1);
  });

  it('leaves transfers out of income and spending', () => {
    expect(totals([...inMonth(list, '2026-12'), cardBill])).toEqual({ income: 300000, expense: 6000, net: 294000, count: 5 });
    expect(byCategory([cardBill], data.categories, 'expense')).toEqual([]);
  });

  it('splits income and spending per type of account', () => {
    expect(byKind([...inMonth(list, '2026-12'), cardBill], data.accounts)).toEqual([
      { kind: 'bank', income: 300000, expense: 4000 },
      { kind: 'credit', income: 0, expense: 1250 },
      { kind: 'cash', income: 0, expense: 750 },
    ]);
  });

  it('works out account balances from opening balances, activity and transfers', () => {
    const accounts = data.accounts.map((a) => (a.id === 'acc-cash' ? { ...a, openingBalance: 10000 } : a));
    const result = balances([...list, cardBill], accounts);
    // Bank: +3000.00 salary, -40.00 groceries, -50.00 moved to the card.
    expect(result.get('acc-bank')).toBe(300000 - 4000 - 5000);
    // Card: -12.50 and -99.00 spent, +50.00 paid off.
    expect(result.get('acc-credit')).toBe(-1250 - 9900 + 5000);
    // Cash: 100.00 to start, -7.50 spent.
    expect(result.get('acc-cash')).toBe(10000 - 750);
  });

  it('groups transactions that share a description, ignoring case', () => {
    const groups = byDescription([
      tx({ id: '1', description: 'Weekly shop', amount: 6000 }),
      tx({ id: '2', description: 'weekly shop ', amount: 5000 }),
      tx({ id: '3', description: 'Coffee', amount: 400 }),
      tx({ id: '4', description: '', amount: 100 }),
      tx({ id: '5', description: '', amount: 100 }),
      tx({ id: '6', description: '', amount: 100 }),
    ]);
    expect(groups.map((g) => [g.label, g.count, g.net])).toEqual([
      ['Weekly shop', 2, -11000],
      ['Coffee', 1, -400],
      // Transactions without a description come last, however many there are.
      ['', 3, -300],
    ]);
  });

  it('searches descriptions, categories and accounts', () => {
    const items = [
      tx({ id: '1', description: 'Lunch with Sam' }),
      tx({ id: '2', description: '', categoryId: 'cat-groceries' }),
      cardBill,
    ];
    const ids = (query: string) => search(items, query, data.categories, data.accounts).map((t) => t.id);
    expect(ids('sam')).toEqual(['1']);
    expect(ids('grocer')).toEqual(['2']);
    expect(ids('bank')).toEqual(['t']);
    expect(ids('credit')).toEqual(['1', '2', 't']);
    expect(ids('  ')).toEqual(['1', '2', 't']);
  });

  it('groups transactions by day, newest day first', () => {
    expect(groupByDay(list).map((g) => [g.date, g.items.length])).toEqual([
      ['2026-12-09', 1],
      ['2026-12-08', 2],
      ['2026-12-01', 1],
      ['2026-11-30', 1],
    ]);
  });
});

describe('sheet rows', () => {
  const data = defaultData();

  it('writes names and a decimal amount', () => {
    const row = toRow(tx({ id: 'a', amount: 1250, description: 'Lunch' }), data.categories, data.accounts);
    expect(row).toMatchObject({
      id: 'a',
      category: 'Food and drink',
      account: 'Credit card',
      accountType: 'Credit card',
      toAccount: '',
      amount: 12.5,
      description: 'Lunch',
    });
  });

  it('carries a transfer through the sheet with both accounts', () => {
    const transfer = tx({ id: 't', type: 'transfer', categoryId: '', accountId: 'acc-bank', toAccountId: 'acc-credit', amount: 5000 });
    const row = toRow(transfer, data.categories, data.accounts);
    expect(row).toMatchObject({ type: 'transfer', category: '', account: 'Bank account', toAccount: 'Credit card', amount: 50 });
    expect(fromRows([row], data.categories, data.accounts).transactions).toEqual([transfer]);
    // A transfer row without a receiving account cannot be read.
    expect(fromRows([{ ...row, toAccount: '' }], data.categories, data.accounts).skipped).toBe(1);
  });

  it('survives a round trip through the sheet', () => {
    const original = [tx({ id: 'a', amount: 1999 }), tx({ id: 'b', type: 'income', categoryId: 'cat-salary', accountId: 'acc-bank', amount: 300000 })];
    const rows = original.map((t) => toRow(t, data.categories, data.accounts));
    const result = fromRows(rows, data.categories, data.accounts);
    expect(result.transactions).toEqual(original);
    expect(result.skipped).toBe(0);
    expect(result.categories).toHaveLength(data.categories.length);
  });

  it('creates categories and accounts it has not seen, and skips unreadable rows', () => {
    const rows = [
      { id: 'x', date: '2026-12-09', type: 'expense' as const, category: 'Pets', account: 'Travel card', accountType: 'Credit card', toAccount: '', amount: 30, description: '', updatedAt: '', refundOf: '' },
      { id: 'y', date: 'not a date', type: 'expense' as const, category: 'Pets', account: 'Cash', accountType: 'Cash', toAccount: '', amount: 5, description: '', updatedAt: '', refundOf: '' },
      { id: 'z', date: '2026-12-09', type: 'expense' as const, category: 'Pets', account: 'Cash', accountType: 'Cash', toAccount: '', amount: 0, description: '', updatedAt: '', refundOf: '' },
    ];
    const result = fromRows(rows, data.categories, data.accounts);
    expect(result.skipped).toBe(2);
    expect(result.transactions).toHaveLength(1);
    expect(result.categories.find((c) => c.name === 'Pets')).toMatchObject({ type: 'expense' });
    expect(result.accounts.find((a) => a.name === 'Travel card')).toMatchObject({ kind: 'credit' });
    expect(result.transactions[0].amount).toBe(3000);
  });
});

describe('budget', () => {
  const app = (budgets: BudgetChange[], transactions: Transaction[] = []): AppData => ({
    ...defaultData(),
    budgets,
    transactions,
  });
  const refund = (over: Partial<Transaction>) =>
    tx({ type: 'income', categoryId: 'cat-refund', accountId: 'acc-bank', ...over });

  it('applies from its month onward until the next change', () => {
    const budgets = [
      { from: '2026-01', amount: 200000 },
      { from: '2026-07', amount: 250000 },
    ];
    expect(budgetFor(budgets, '2025-12')).toBeNull();
    expect(budgetFor(budgets, '2026-03')).toBe(200000);
    expect(budgetFor(budgets, '2026-07')).toBe(250000);
    expect(budgetFor(budgets, '2026-12')).toBe(250000);
  });

  it('allows a change for one month and a removal', () => {
    const oneMonth = [
      { from: '2026-01', amount: 200000 },
      { from: '2026-12', amount: 300000 },
      { from: '2027-01', amount: 200000 },
    ];
    expect(['2026-11', '2026-12', '2027-01'].map((m) => budgetFor(oneMonth, m))).toEqual([200000, 300000, 200000]);
    const removed = [
      { from: '2026-01', amount: 200000 },
      { from: '2026-10', amount: null },
    ];
    expect(['2026-09', '2026-10', '2027-03'].map((m) => budgetFor(removed, m))).toEqual([200000, null, null]);
  });

  it('reports what is left and marks an overspend', () => {
    const spent = [tx({ amount: 187890 })];
    expect(budgetSummary(app([{ from: '2026-01', amount: 200000 }], spent), '2026-12')).toEqual({
      budget: 200000,
      spending: 187890,
      refunds: 0,
      counted: 187890,
      left: 12110,
      over: false,
    });
    expect(budgetSummary(app([{ from: '2026-01', amount: 150000 }], spent), '2026-12')).toMatchObject({ left: -37890, over: true });
    expect(budgetSummary(app([{ from: '2026-01', amount: 187890 }], spent), '2026-12')).toMatchObject({ left: 0, over: false });
    expect(budgetSummary(app([], spent), '2026-12')).toMatchObject({ budget: null, left: null, over: false });
  });

  it('ignores transfers and counts a card purchase on the day it was made', () => {
    const data = app(
      [{ from: '2026-01', amount: 100000 }],
      [
        tx({ date: '2026-12-05', accountId: 'acc-credit', amount: 12900 }),
        tx({ date: '2026-12-10', type: 'transfer', categoryId: '', accountId: 'acc-bank', toAccountId: 'acc-cash', amount: 50000 }),
        tx({ date: '2027-01-26', type: 'transfer', categoryId: '', accountId: 'acc-bank', toAccountId: 'acc-credit', amount: 12900 }),
      ],
    );
    expect(budgetSummary(data, '2026-12').counted).toBe(12900);
    expect(budgetSummary(data, '2027-01').counted).toBe(0);
  });

  it('starts every month with the full budget', () => {
    const data = app(
      [{ from: '2026-01', amount: 100000 }],
      [tx({ date: '2026-10-03', amount: 80000 }), tx({ date: '2026-11-03', amount: 120000 }), tx({ date: '2026-12-03', amount: 1000 })],
    );
    expect(budgetSummary(data, '2026-11').left).toBe(-20000);
    expect(budgetSummary(data, '2026-12').left).toBe(99000);
  });

  it('takes an unattached refund off the month it arrives in, and leaves the totals alone', () => {
    const items = [
      tx({ amount: 187890 }),
      refund({ amount: 3500 }),
      tx({ type: 'income', categoryId: 'cat-salary', accountId: 'acc-bank', amount: 420000 }),
    ];
    const data = app([{ from: '2026-01', amount: 200000 }], items);
    expect(budgetSummary(data, '2026-12')).toMatchObject({ spending: 187890, refunds: 3500, counted: 184390, left: 15610 });
    expect(totals(items)).toMatchObject({ income: 423500, expense: 187890 });
  });

  it('lets refunds take counted spending below zero when they exceed the spending', () => {
    const data = app([{ from: '2026-01', amount: 100000 }], [tx({ amount: 5000 }), refund({ amount: 9000 })]);
    expect(budgetSummary(data, '2026-12')).toMatchObject({ counted: -4000, left: 104000, over: false });
  });

  it('counts a refund only while its category is a refund category', () => {
    const data = app([{ from: '2026-01', amount: 100000 }], [tx({ amount: 5000 }), refund({ amount: 2000 })]);
    expect(budgetSummary(data, '2026-12').counted).toBe(3000);
    const unmarked = { ...data, categories: data.categories.map((c) => ({ ...c, refund: false })) };
    expect(budgetSummary(unmarked, '2026-12').counted).toBe(5000);
  });

  it('counts an attached refund against the month of its spending', () => {
    const dinner = tx({ id: 'dinner', date: '2026-12-05', amount: 12000 });
    const sameMonth = app([], [dinner, refund({ date: '2026-12-08', amount: 9000, refundOf: 'dinner' })]);
    expect(budgetSummary(sameMonth, '2026-12')).toMatchObject({ spending: 12000, refunds: 9000, counted: 3000 });

    const nextMonth = app([], [dinner, refund({ date: '2027-01-03', amount: 9000, refundOf: 'dinner' })]);
    expect(budgetSummary(nextMonth, '2026-12').counted).toBe(3000);
    expect(budgetSummary(nextMonth, '2027-01').counted).toBe(0);
    expect(totals(inMonth(nextMonth.transactions, '2027-01')).income).toBe(9000);
  });

  it('lets several refunds share one spending and never counts it below zero', () => {
    const dinner = tx({ id: 'dinner', amount: 12000 });
    const three = ['a', 'b', 'c'].map((id) => refund({ id, amount: 3000, refundOf: 'dinner' }));
    expect(budgetSummary(app([], [dinner, ...three]), '2026-12').counted).toBe(3000);
    expect(refundsBySpending([dinner, ...three], defaultData().categories).get('dinner')).toHaveLength(3);

    const tooMuch = app([], [dinner, refund({ amount: 13000, refundOf: 'dinner' }), tx({ id: 'other', amount: 500 })]);
    expect(budgetSummary(tooMuch, '2026-12').counted).toBe(500);
  });

  it('treats a refund attached to a spending that no longer exists as unattached', () => {
    const data = app([], [tx({ amount: 5000 }), refund({ amount: 2000, refundOf: 'gone' })]);
    expect(budgetSummary(data, '2026-12').counted).toBe(3000);
    expect(refundsBySpending(data.transactions, data.categories).size).toBe(0);
  });
});

describe('sheet rows for refunds', () => {
  const data = defaultData();
  const dinner = tx({ id: 'dinner', amount: 12000 });
  const repaid = tx({ id: 'repaid', type: 'income', categoryId: 'cat-refund', accountId: 'acc-bank', amount: 9000, refundOf: 'dinner' });

  it('writes the spending an attached refund belongs to, and nothing for other rows', () => {
    expect(toRow(repaid, data.categories, data.accounts)).toMatchObject({ type: 'income', category: 'Refund', refundOf: 'dinner' });
    expect(toRow(dinner, data.categories, data.accounts).refundOf).toBe('');
  });

  it('carries an attachment through the sheet', () => {
    const rows = [dinner, repaid].map((t) => toRow(t, data.categories, data.accounts));
    expect(fromRows(rows, data.categories, data.accounts).transactions).toEqual([dinner, repaid]);
  });

  it('loads an attachment to a spending that is not in the sheet as unattached', () => {
    const rows = [toRow(repaid, data.categories, data.accounts)];
    expect(fromRows(rows, data.categories, data.accounts).transactions[0].refundOf).toBeNull();
  });

  it('marks the category of an attached refund as a refund category', () => {
    const rows = [dinner, repaid].map((t) => toRow(t, data.categories, data.accounts));
    rows[1] = { ...rows[1], category: 'Meal refunds' };
    const result = fromRows(rows, data.categories, data.accounts);
    expect(result.categories.find((c) => c.name === 'Meal refunds')).toMatchObject({ type: 'income', refund: true });
    expect(result.categories.find((c) => c.name === 'Salary')?.refund).toBe(false);
  });
});
