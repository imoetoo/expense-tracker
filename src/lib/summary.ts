import type { Account, AccountKind, AppData, BudgetChange, Category, CategoryType, Transaction } from '../types';
import { FALLBACK_ICON, KIND_ORDER } from './defaults';

export interface Totals {
  income: number;
  expense: number;
  net: number;
  /** All transactions, transfers included. */
  count: number;
}

/** Income and spending. Transfers move money between your own accounts, so they count as neither. */
export function totals(transactions: Transaction[]): Totals {
  let income = 0;
  let expense = 0;
  for (const tx of transactions) {
    if (tx.type === 'income') income += tx.amount;
    else if (tx.type === 'expense') expense += tx.amount;
  }
  return { income, expense, net: income - expense, count: transactions.length };
}

/** The amount with its sign: positive for income, negative for spending, zero for a transfer. */
export function signed(tx: Transaction): number {
  if (tx.type === 'income') return tx.amount;
  if (tx.type === 'expense') return -tx.amount;
  return 0;
}

export const onDay = (transactions: Transaction[], iso: string) =>
  transactions.filter((tx) => tx.date === iso);

export const inMonth = (transactions: Transaction[], ym: string) =>
  transactions.filter((tx) => tx.date.startsWith(ym));

/** Totals keyed by a prefix of the date: 10 characters for days, 7 for months. */
export function totalsBy(transactions: Transaction[], keyLength: 7 | 10): Map<string, Totals> {
  const groups = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    const key = tx.date.slice(0, keyLength);
    const group = groups.get(key);
    if (group) group.push(tx);
    else groups.set(key, [tx]);
  }
  return new Map([...groups].map(([key, group]) => [key, totals(group)]));
}

export interface CategoryShare {
  id: string;
  name: string;
  icon: string;
  total: number;
  count: number;
  /** Fraction of the type's total, 0 to 1. */
  share: number;
}

/** Totals per category for one type, largest first. */
export function byCategory(
  transactions: Transaction[],
  categories: Category[],
  type: CategoryType,
): CategoryShare[] {
  const sums = new Map<string, { total: number; count: number }>();
  let grand = 0;
  for (const tx of transactions) {
    if (tx.type !== type) continue;
    const entry = sums.get(tx.categoryId) ?? { total: 0, count: 0 };
    entry.total += tx.amount;
    entry.count += 1;
    sums.set(tx.categoryId, entry);
    grand += tx.amount;
  }
  const known = new Map(categories.map((c) => [c.id, c]));
  return [...sums]
    .map(([id, { total, count }]) => ({
      id,
      name: known.get(id)?.name ?? 'Deleted category',
      icon: known.get(id)?.icon ?? FALLBACK_ICON,
      total,
      count,
      share: grand ? total / grand : 0,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export interface KindTotals {
  kind: AccountKind;
  income: number;
  expense: number;
}

/**
 * Income and spending per type of account, for example how much was spent on
 * credit cards against how much arrived in bank accounts. Types with no activity are left out.
 */
export function byKind(transactions: Transaction[], accounts: Account[]): KindTotals[] {
  const kindOf = new Map(accounts.map((a) => [a.id, a.kind]));
  const rows = new Map<AccountKind, KindTotals>();
  for (const tx of transactions) {
    if (tx.type === 'transfer') continue;
    const kind = kindOf.get(tx.accountId) ?? 'other';
    const row = rows.get(kind) ?? { kind, income: 0, expense: 0 };
    if (tx.type === 'income') row.income += tx.amount;
    else row.expense += tx.amount;
    rows.set(kind, row);
  }
  return KIND_ORDER.flatMap((kind) => rows.get(kind) ?? []);
}

export interface AccountActivity {
  income: number;
  expense: number;
  /** Money that arrived through transfers. */
  moveIn: number;
  /** Money that left through transfers. */
  moveOut: number;
}

/** What happened on each account within the given transactions. */
export function activityByAccount(transactions: Transaction[]): Map<string, AccountActivity> {
  const rows = new Map<string, AccountActivity>();
  const row = (id: string) => {
    let entry = rows.get(id);
    if (!entry) {
      entry = { income: 0, expense: 0, moveIn: 0, moveOut: 0 };
      rows.set(id, entry);
    }
    return entry;
  };
  for (const tx of transactions) {
    if (tx.type === 'income') row(tx.accountId).income += tx.amount;
    else if (tx.type === 'expense') row(tx.accountId).expense += tx.amount;
    else {
      row(tx.accountId).moveOut += tx.amount;
      if (tx.toAccountId) row(tx.toAccountId).moveIn += tx.amount;
    }
  }
  return rows;
}

/** The balance of each account: its opening balance plus everything recorded on it. */
export function balances(transactions: Transaction[], accounts: Account[]): Map<string, number> {
  const activity = activityByAccount(transactions);
  return new Map(
    accounts.map((account) => {
      const a = activity.get(account.id);
      const change = a ? a.income - a.expense + a.moveIn - a.moveOut : 0;
      return [account.id, account.openingBalance + change];
    }),
  );
}

/** Newest day first. Within a day, the most recently changed transaction comes first. */
export function sortNewestFirst(transactions: Transaction[]): Transaction[] {
  return [...transactions].sort(
    (a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt),
  );
}

export interface DayGroup {
  date: string;
  items: Transaction[];
}

export function groupByDay(transactions: Transaction[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const tx of sortNewestFirst(transactions)) {
    const last = groups[groups.length - 1];
    if (last && last.date === tx.date) last.items.push(tx);
    else groups.push({ date: tx.date, items: [tx] });
  }
  return groups;
}

export interface DescriptionGroup {
  /** The description as first written, or an empty string for transactions without one. */
  label: string;
  count: number;
  /** Income minus spending across the group. */
  net: number;
  items: Transaction[];
}

/**
 * Transactions grouped by their description, ignoring case, so repeated
 * purchases such as "Weekly shop" add up. Most frequent first.
 */
export function byDescription(transactions: Transaction[]): DescriptionGroup[] {
  const groups = new Map<string, DescriptionGroup>();
  for (const tx of sortNewestFirst(transactions)) {
    const key = tx.description.trim().toLowerCase();
    const group = groups.get(key) ?? { label: tx.description.trim(), count: 0, net: 0, items: [] };
    group.count += 1;
    group.net += signed(tx);
    group.items.push(tx);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(a.label === '') - Number(b.label === '') ||
      b.count - a.count ||
      Math.abs(b.net) - Math.abs(a.net) ||
      a.label.localeCompare(b.label),
  );
}

/** Transactions whose description, category or account contains the query, ignoring case. */
export function search(
  transactions: Transaction[],
  query: string,
  categories: Category[],
  accounts: Account[],
): Transaction[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return transactions;
  const categoryName = new Map(categories.map((c) => [c.id, c.name.toLowerCase()]));
  const accountName = new Map(accounts.map((a) => [a.id, a.name.toLowerCase()]));
  return transactions.filter(
    (tx) =>
      tx.description.toLowerCase().includes(needle) ||
      (categoryName.get(tx.categoryId) ?? '').includes(needle) ||
      (accountName.get(tx.accountId) ?? '').includes(needle) ||
      (tx.toAccountId ? (accountName.get(tx.toAccountId) ?? '').includes(needle) : false),
  );
}

// ---------- Budget ----------

/** The budget for a month: the latest change at or before it. Null when no budget applies. */
export function budgetFor(budgets: BudgetChange[], month: string): number | null {
  let latest: BudgetChange | null = null;
  for (const change of budgets) {
    if (change.from <= month && (!latest || change.from >= latest.from)) latest = change;
  }
  return latest?.amount ?? null;
}

/**
 * Refunds grouped by the spending they are attached to. A refund counts here
 * only while its category is a refund category and its spending still exists.
 */
export function refundsBySpending(transactions: Transaction[], categories: Category[]): Map<string, Transaction[]> {
  const refundCategories = new Set(categories.filter((c) => c.type === 'income' && c.refund).map((c) => c.id));
  const spending = new Set(transactions.filter((tx) => tx.type === 'expense').map((tx) => tx.id));
  const groups = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    if (tx.type !== 'income' || !tx.refundOf || !refundCategories.has(tx.categoryId)) continue;
    if (!spending.has(tx.refundOf)) continue;
    const group = groups.get(tx.refundOf);
    if (group) group.push(tx);
    else groups.set(tx.refundOf, [tx]);
  }
  return groups;
}

const sum = (transactions: Transaction[]) => transactions.reduce((total, tx) => total + tx.amount, 0);

export interface BudgetSummary {
  /** Null when the month has no budget. */
  budget: number | null;
  /** The month's spending, as every other screen shows it. */
  spending: number;
  /** What refunds take off the spending. Always spending minus counted. */
  refunds: number;
  /** The amount compared with the budget. */
  counted: number;
  /** Budget minus counted spending. Negative when overspent, null without a budget. */
  left: number | null;
  over: boolean;
}

/**
 * How one budget month stands. Each spending counts its amount less the
 * refunds attached to it, never below zero, whichever month those refunds
 * arrived in. Refunds attached to nothing come off the month they arrived in.
 */
export function budgetSummary(
  data: Pick<AppData, 'transactions' | 'categories' | 'budgets'>,
  month: string,
): BudgetSummary {
  const { transactions, categories } = data;
  const attached = refundsBySpending(transactions, categories);
  const attachedIds = new Set([...attached.values()].flat().map((tx) => tx.id));
  const refundCategories = new Set(categories.filter((c) => c.type === 'income' && c.refund).map((c) => c.id));

  let spending = 0;
  let counted = 0;
  for (const tx of transactions) {
    if (!tx.date.startsWith(month)) continue;
    if (tx.type === 'expense') {
      spending += tx.amount;
      counted += Math.max(0, tx.amount - sum(attached.get(tx.id) ?? []));
    } else if (tx.type === 'income' && refundCategories.has(tx.categoryId) && !attachedIds.has(tx.id)) {
      counted -= tx.amount;
    }
  }

  const budget = budgetFor(data.budgets, month);
  const left = budget === null ? null : budget - counted;
  return { budget, spending, refunds: spending - counted, counted, left, over: left !== null && left < 0 };
}
