import type {
  Account,
  AccountKind,
  AppData,
  BudgetChange,
  Category,
  CategoryType,
  SheetOp,
  SheetRow,
  SheetsConfig,
  SheetsState,
  State,
  Transaction,
  TxType,
} from '../types';
import { isValidISO } from './dates';
import { defaultData, FALLBACK_ICON, REFUND_CATEGORY_ID } from './defaults';
import { newId } from './id';
import { isValidCurrency } from './money';
import { fromRows, toRow } from './sheetRows';
import { checkUrl, type Transport } from './sheetsApi';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const DATA_KEY = 'expense-tracker:data';
const SHEETS_KEY = 'expense-tracker:sheets';
const MAX_NAME = 40;

export interface TransactionInput {
  /** Present when editing an existing transaction. */
  id?: string;
  date: string;
  type: TxType;
  /** Ignored for a transfer. */
  categoryId: string;
  accountId: string;
  /** The receiving account. Required for a transfer, ignored otherwise. */
  toAccountId?: string | null;
  amount: number;
  description: string;
  /** For a refund, the spending it gives back. Only income in a refund category can carry it. */
  refundOf?: string | null;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Budget changes that can be read, oldest first, one per month. */
function cleanBudgets(saved: unknown): BudgetChange[] {
  if (!Array.isArray(saved)) return [];
  const byMonth = new Map<string, BudgetChange>();
  for (const change of saved) {
    const from = String(change?.from ?? '');
    const amount = change?.amount ?? null;
    if (!MONTH.test(from)) continue;
    if (amount !== null && !(Number.isInteger(amount) && amount > 0)) continue;
    byMonth.set(from, { from, amount });
  }
  return [...byMonth.values()].sort((a, b) => a.from.localeCompare(b.from));
}

/** Fills in fields that data saved by an earlier version of the app does not have. */
function normalize(data: AppData): AppData {
  const icons = new Map(defaultData().categories.map((c) => [c.id, c.icon]));
  return {
    ...data,
    categories: data.categories.map(
      (c): Category => ({
        ...c,
        icon: c.icon || icons.get(c.id) || FALLBACK_ICON,
        refund: c.type === 'income' && (c.refund ?? c.id === REFUND_CATEGORY_ID),
      }),
    ),
    accounts: data.accounts.map(
      (a): Account => ({ ...a, openingBalance: Number.isFinite(a.openingBalance) ? a.openingBalance : 0 }),
    ),
    transactions: data.transactions.map(
      (t): Transaction => ({ ...t, toAccountId: t.toAccountId ?? null, refundOf: t.refundOf ?? null }),
    ),
    budgets: cleanBudgets(data.budgets),
  };
}

function loadData(storage: KeyValueStorage): AppData {
  const fallback = defaultData();
  try {
    const raw = storage.getItem(DATA_KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw);
    if (
      !Array.isArray(saved.transactions) ||
      !Array.isArray(saved.categories) ||
      !Array.isArray(saved.accounts)
    ) {
      return fallback;
    }
    const currency = saved.settings?.currency;
    return normalize({
      transactions: saved.transactions,
      categories: saved.categories,
      accounts: saved.accounts,
      budgets: saved.budgets,
      settings: { currency: isValidCurrency(currency) ? currency : fallback.settings.currency },
    });
  } catch {
    return fallback;
  }
}

function loadSheets(storage: KeyValueStorage): SheetsState {
  const off: SheetsState = { config: null, outbox: [], status: 'off', lastSyncedAt: null, error: null };
  try {
    const raw = storage.getItem(SHEETS_KEY);
    if (!raw) return off;
    const saved = JSON.parse(raw);
    if (!saved.config?.url || !saved.config?.secret) return off;
    return {
      config: { url: saved.config.url, secret: saved.config.secret },
      outbox: Array.isArray(saved.outbox) ? saved.outbox : [],
      status: 'idle',
      lastSyncedAt: saved.lastSyncedAt ?? null,
      error: null,
    };
  } catch {
    return off;
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function cleanName(name: string, what: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (!trimmed) throw new Error(`Give the ${what} a name.`);
  if (trimmed.length > MAX_NAME) throw new Error(`Keep the name under ${MAX_NAME} characters.`);
  return trimmed;
}

/**
 * Holds all app data, saves it in the browser, and sends every change to
 * Google Sheets when a sheet is connected.
 */
export class Store {
  private state: State;
  private listeners = new Set<() => void>();
  /** True while a request to the sheet is in flight. Requests never overlap. */
  private busy = false;

  constructor(
    private storage: KeyValueStorage,
    private transport: Transport,
  ) {
    this.state = { data: loadData(storage), sheets: loadSheets(storage) };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = () => this.state;

  private emit() {
    for (const listener of this.listeners) listener();
  }

  private setData(data: AppData) {
    this.state = { ...this.state, data };
    this.storage.setItem(DATA_KEY, JSON.stringify(data));
    this.emit();
  }

  private setSheets(patch: Partial<SheetsState>) {
    const sheets = { ...this.state.sheets, ...patch };
    this.state = { ...this.state, sheets };
    const { config, outbox, lastSyncedAt } = sheets;
    this.storage.setItem(SHEETS_KEY, JSON.stringify({ config, outbox, lastSyncedAt }));
    this.emit();
  }

  private rowOf(tx: Transaction): SheetRow {
    return toRow(tx, this.state.data.categories, this.state.data.accounts);
  }

  // Transactions

  saveTransaction(input: TransactionInput): Transaction {
    const { data } = this.state;
    if (!isValidISO(input.date)) throw new Error('Pick a valid date.');
    if (!Number.isInteger(input.amount) || input.amount <= 0) {
      throw new Error('Enter an amount greater than zero.');
    }
    const hasAccount = (id: string | null | undefined) => data.accounts.some((a) => a.id === id);
    const isTransfer = input.type === 'transfer';
    const refundOf = input.refundOf || null;
    if (isTransfer) {
      if (!hasAccount(input.accountId)) throw new Error('Pick the account the money leaves.');
      if (!hasAccount(input.toAccountId)) throw new Error('Pick the account the money goes to.');
      if (input.accountId === input.toAccountId) throw new Error('Pick two different accounts.');
    } else {
      const category = data.categories.find((c) => c.id === input.categoryId);
      if (!category || category.type !== input.type) throw new Error('Pick a category.');
      if (!hasAccount(input.accountId)) throw new Error('Pick an account.');
      if (refundOf) {
        if (input.type !== 'income' || !category.refund) {
          throw new Error('Only a refund can be attached to a spending. Pick a refund category first.');
        }
        const target = data.transactions.find((t) => t.id === refundOf);
        if (!target || target.type !== 'expense') throw new Error('Pick the spending this refund is for.');
      }
    }

    const tx: Transaction = {
      id: input.id ?? newId(),
      date: input.date,
      type: input.type,
      categoryId: isTransfer ? '' : input.categoryId,
      accountId: input.accountId,
      toAccountId: isTransfer ? (input.toAccountId ?? null) : null,
      refundOf: isTransfer ? null : refundOf,
      amount: input.amount,
      description: input.description.trim(),
      updatedAt: new Date().toISOString(),
    };
    const exists = data.transactions.some((t) => t.id === tx.id);
    let transactions = exists
      ? data.transactions.map((t) => (t.id === tx.id ? tx : t))
      : [...data.transactions, tx];
    // A transaction that stops being spending can no longer hold refunds.
    const detached = tx.type === 'expense' ? [] : this.detach(tx.id, transactions);
    if (detached.length) {
      const changed = new Map(detached.map((t) => [t.id, t]));
      transactions = transactions.map((t) => changed.get(t.id) ?? t);
    }
    this.setData({ ...data, transactions });
    this.queue([tx, ...detached].map((t): SheetOp => ({ op: 'upsert', row: this.rowOf(t) })));
    return tx;
  }

  /** The refunds attached to a spending, with the attachment removed. The money still arrived, so they stay. */
  private detach(spendingId: string, transactions: Transaction[]): Transaction[] {
    const now = new Date().toISOString();
    return transactions
      .filter((t) => t.refundOf === spendingId)
      .map((t) => ({ ...t, refundOf: null, updatedAt: now }));
  }

  deleteTransaction(id: string) {
    const { data } = this.state;
    const detached = this.detach(id, data.transactions);
    const changed = new Map(detached.map((t) => [t.id, t]));
    this.setData({
      ...data,
      transactions: data.transactions.filter((t) => t.id !== id).map((t) => changed.get(t.id) ?? t),
    });
    this.queue([
      ...detached.map((t): SheetOp => ({ op: 'upsert', row: this.rowOf(t) })),
      { op: 'delete', id },
    ]);
  }

  // Budget

  /**
   * Sets the budget from a month onward, or removes it with null. Months
   * before it keep the budget they had. Budgets stay in the browser.
   */
  setBudget(month: string, amount: number | null) {
    if (!MONTH.test(month)) throw new Error('Pick the month the budget starts from.');
    if (amount !== null && !(Number.isInteger(amount) && amount > 0)) {
      throw new Error('Enter a budget greater than zero.');
    }
    const { data } = this.state;
    const others = data.budgets.filter((change) => change.from !== month);
    const before = others.filter((change) => change.from < month).at(-1);
    // Removing a budget where none applies needs no entry.
    const needed = amount !== null || (before !== undefined && before.amount !== null);
    const budgets = needed
      ? [...others, { from: month, amount }].sort((a, b) => a.from.localeCompare(b.from))
      : others;
    this.setData({ ...data, budgets });
  }

  // Categories

  private assertCategoryNameFree(name: string, type: CategoryType, exceptId?: string) {
    const taken = this.state.data.categories.some(
      (c) => c.id !== exceptId && c.type === type && c.name.toLowerCase() === name.toLowerCase(),
    );
    if (taken) throw new Error(`There is already a category called "${name}".`);
  }

  /** Only an income category can be a refund category, so the mark is dropped for spending. */
  addCategory(name: string, type: CategoryType, icon: string, refund = false) {
    const clean = cleanName(name, 'category');
    this.assertCategoryNameFree(clean, type);
    const { data } = this.state;
    const category: Category = {
      id: newId(),
      name: clean,
      type,
      icon: icon.trim() || FALLBACK_ICON,
      refund: type === 'income' && refund,
    };
    this.setData({ ...data, categories: [...data.categories, category] });
  }

  updateCategory(id: string, name: string, icon: string, refund?: boolean) {
    const { data } = this.state;
    const category = data.categories.find((c) => c.id === id);
    if (!category) return;
    const clean = cleanName(name, 'category');
    const nextIcon = icon.trim() || FALLBACK_ICON;
    const nextRefund = category.type === 'income' && (refund ?? category.refund);
    if (clean === category.name && nextIcon === category.icon && nextRefund === category.refund) return;
    this.assertCategoryNameFree(clean, category.type, id);
    this.setData({
      ...data,
      categories: data.categories.map((c) =>
        c.id === id ? { ...c, name: clean, icon: nextIcon, refund: nextRefund } : c,
      ),
    });
    // The sheet stores the name, so its rows change only when the name does.
    if (clean !== category.name) this.requeue((tx) => tx.categoryId === id);
  }

  deleteCategory(id: string) {
    const { data } = this.state;
    const category = data.categories.find((c) => c.id === id);
    if (!category) return;
    const used = data.transactions.filter((t) => t.categoryId === id).length;
    if (used) {
      throw new Error(
        `"${category.name}" is used by ${used} ${used === 1 ? 'transaction' : 'transactions'}. Move them to another category first.`,
      );
    }
    if (data.categories.filter((c) => c.type === category.type).length === 1) {
      throw new Error('Keep at least one category of each type.');
    }
    this.setData({ ...data, categories: data.categories.filter((c) => c.id !== id) });
  }

  // Accounts

  private assertAccountNameFree(name: string, exceptId?: string) {
    const taken = this.state.data.accounts.some(
      (a) => a.id !== exceptId && a.name.toLowerCase() === name.toLowerCase(),
    );
    if (taken) throw new Error(`There is already an account called "${name}".`);
  }

  addAccount(name: string, kind: AccountKind, openingBalance = 0) {
    const clean = cleanName(name, 'account');
    this.assertAccountNameFree(clean);
    if (!Number.isInteger(openingBalance)) throw new Error('Enter the opening balance as a number.');
    const { data } = this.state;
    const account: Account = { id: newId(), name: clean, kind, openingBalance };
    this.setData({ ...data, accounts: [...data.accounts, account] });
  }

  updateAccount(id: string, name: string, kind: AccountKind, openingBalance?: number) {
    const { data } = this.state;
    const account = data.accounts.find((a) => a.id === id);
    if (!account) return;
    const clean = cleanName(name, 'account');
    const opening = openingBalance ?? account.openingBalance;
    if (!Number.isInteger(opening)) throw new Error('Enter the opening balance as a number.');
    if (clean === account.name && kind === account.kind && opening === account.openingBalance) return;
    this.assertAccountNameFree(clean, id);
    this.setData({
      ...data,
      accounts: data.accounts.map((a) =>
        a.id === id ? { ...a, name: clean, kind, openingBalance: opening } : a,
      ),
    });
    // The sheet stores the name and type, not the opening balance.
    if (clean !== account.name || kind !== account.kind) {
      this.requeue((tx) => tx.accountId === id || tx.toAccountId === id);
    }
  }

  deleteAccount(id: string) {
    const { data } = this.state;
    const account = data.accounts.find((a) => a.id === id);
    if (!account) return;
    const used = data.transactions.filter((t) => t.accountId === id || t.toAccountId === id).length;
    if (used) {
      throw new Error(
        `"${account.name}" is used by ${used} ${used === 1 ? 'transaction' : 'transactions'}. Move them to another account first.`,
      );
    }
    if (data.accounts.length === 1) throw new Error('Keep at least one account.');
    this.setData({ ...data, accounts: data.accounts.filter((a) => a.id !== id) });
  }

  setCurrency(code: string) {
    const currency = code.trim().toUpperCase();
    if (!isValidCurrency(currency)) throw new Error('Use a three letter currency code such as USD or EUR.');
    this.setData({ ...this.state.data, settings: { currency } });
  }

  // Google Sheets

  /** Adds changes to the outbox and starts sending them. Does nothing while no sheet is connected. */
  private queue(ops: SheetOp[]) {
    if (!this.state.sheets.config) return;
    let outbox = this.state.sheets.outbox;
    for (const op of ops) {
      const id = op.op === 'upsert' ? op.row.id : op.id;
      // A newer change to the same transaction replaces an older upsert that has not been sent.
      outbox = outbox.filter((queued) => !(queued.op === 'upsert' && queued.row.id === id));
      outbox = [...outbox, op];
    }
    this.setSheets({ outbox });
    void this.flush();
  }

  /** Sends the rows of matching transactions again, after a category or account changed its name. */
  private requeue(matches: (tx: Transaction) => boolean) {
    const ops = this.state.data.transactions
      .filter(matches)
      .map((tx): SheetOp => ({ op: 'upsert', row: this.rowOf(tx) }));
    if (ops.length) this.queue(ops);
  }

  /** Sends waiting changes to the sheet. On failure they stay in the outbox for the next try. */
  async flush(): Promise<void> {
    const { config, outbox } = this.state.sheets;
    if (!config || this.busy || outbox.length === 0) return;
    this.busy = true;
    this.setSheets({ status: 'syncing' });
    try {
      await this.transport(config, { action: 'batch', ops: outbox });
      if (this.state.sheets.config !== config) return;
      const sent = new Set(outbox);
      this.setSheets({
        outbox: this.state.sheets.outbox.filter((op) => !sent.has(op)),
        status: 'idle',
        error: null,
        lastSyncedAt: new Date().toISOString(),
      });
    } catch (error) {
      if (this.state.sheets.config === config) {
        this.setSheets({ status: 'error', error: messageOf(error) });
      }
      return;
    } finally {
      this.busy = false;
    }
    // Changes made while the request was in flight go out next.
    await this.flush();
  }

  /** Checks the web app URL and secret, then starts syncing. An empty sheet receives everything at once. */
  async connect(url: string, secret: string): Promise<{ spreadsheet: string; rows: number }> {
    const problem = checkUrl(url);
    if (problem) throw new Error(problem);
    if (!secret.trim()) throw new Error('The secret is missing.');
    const config: SheetsConfig = { url: url.trim(), secret: secret.trim() };
    const answer = await this.transport(config, { action: 'ping' });
    const rows = Number(answer.rows) || 0;
    this.setSheets({ config, outbox: [], status: 'idle', error: null });
    if (rows === 0 && this.state.data.transactions.length > 0) await this.pushAll();
    return { spreadsheet: String(answer.spreadsheet ?? 'your spreadsheet'), rows };
  }

  disconnect() {
    this.setSheets({ config: null, outbox: [], status: 'off', error: null, lastSyncedAt: null });
  }

  /** Replaces the sheet's rows with everything in the app. */
  async pushAll(): Promise<number> {
    const { config, outbox } = this.state.sheets;
    if (!config) throw new Error('Connect a spreadsheet first.');
    if (this.busy) throw new Error('A sync is already running. Try again in a moment.');
    this.busy = true;
    this.setSheets({ status: 'syncing' });
    const transactions = [...this.state.data.transactions].sort(
      (a, b) => a.date.localeCompare(b.date) || a.updatedAt.localeCompare(b.updatedAt),
    );
    try {
      await this.transport(config, { action: 'replace', rows: transactions.map((tx) => this.rowOf(tx)) });
      const covered = new Set(outbox);
      this.setSheets({
        outbox: this.state.sheets.outbox.filter((op) => !covered.has(op)),
        status: 'idle',
        error: null,
        lastSyncedAt: new Date().toISOString(),
      });
    } catch (error) {
      this.setSheets({ status: 'error', error: messageOf(error) });
      throw error;
    } finally {
      this.busy = false;
    }
    await this.flush();
    return transactions.length;
  }

  /** Replaces the app's transactions with the rows in the sheet. Budgets and refund categories stay as they are. */
  async pullAll(): Promise<{ count: number; skipped: number }> {
    await this.flush();
    const { config, outbox } = this.state.sheets;
    if (!config) throw new Error('Connect a spreadsheet first.');
    if (this.busy) throw new Error('A sync is already running. Try again in a moment.');
    if (outbox.length) {
      throw new Error('Some changes have not reached the sheet yet. Send them first, then load from the sheet.');
    }
    this.busy = true;
    this.setSheets({ status: 'syncing' });
    try {
      const answer = await this.transport(config, { action: 'list' });
      const rows = Array.isArray(answer.rows) ? (answer.rows as SheetRow[]) : [];
      const { data } = this.state;
      const result = fromRows(rows, data.categories, data.accounts);
      this.setData({
        ...data,
        transactions: result.transactions,
        categories: result.categories,
        accounts: result.accounts,
      });
      this.setSheets({ status: 'idle', error: null, lastSyncedAt: new Date().toISOString() });
      return { count: result.transactions.length, skipped: result.skipped };
    } catch (error) {
      this.setSheets({ status: 'error', error: messageOf(error) });
      throw error;
    } finally {
      this.busy = false;
    }
  }
}
