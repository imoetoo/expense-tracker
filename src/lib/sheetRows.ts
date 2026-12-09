import type { Account, AccountKind, Category, SheetRow, Transaction, TxType } from '../types';
import { FALLBACK_ICON, KIND_LABELS } from './defaults';
import { isValidISO } from './dates';
import { newId } from './id';

/** Builds the spreadsheet row for a transaction, with names in place of IDs. */
export function toRow(tx: Transaction, categories: Category[], accounts: Account[]): SheetRow {
  const category = categories.find((c) => c.id === tx.categoryId);
  const account = accounts.find((a) => a.id === tx.accountId);
  const toAccount = accounts.find((a) => a.id === tx.toAccountId);
  return {
    id: tx.id,
    date: tx.date,
    type: tx.type,
    category: category?.name ?? '',
    account: account?.name ?? '',
    accountType: account ? KIND_LABELS[account.kind] : '',
    toAccount: toAccount?.name ?? '',
    amount: tx.amount / 100,
    description: tx.description,
    updatedAt: tx.updatedAt,
    refundOf: tx.refundOf ?? '',
  };
}

function kindFromLabel(label: string): AccountKind {
  const wanted = label.trim().toLowerCase();
  const match = (Object.keys(KIND_LABELS) as AccountKind[]).find(
    (kind) => KIND_LABELS[kind].toLowerCase() === wanted,
  );
  return match ?? 'other';
}

export interface ImportResult {
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  /** Rows left out because the date, amount or accounts could not be read. */
  skipped: number;
}

/**
 * Turns spreadsheet rows back into transactions. Categories and accounts are
 * matched by name. A name the app does not know yet becomes a new entry.
 */
export function fromRows(rows: SheetRow[], categories: Category[], accounts: Account[]): ImportResult {
  const nextCategories = [...categories];
  const nextAccounts = [...accounts];
  const transactions: Transaction[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  const accountNamed = (name: string, kindLabel: string): Account => {
    let account = nextAccounts.find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (!account) {
      account = { id: newId(), name, kind: kindFromLabel(kindLabel), openingBalance: 0 };
      nextAccounts.push(account);
    }
    return account;
  };

  for (const row of rows) {
    const amount = Math.round(Number(row.amount) * 100);
    const id = String(row.id ?? '').trim();
    const type: TxType = row.type === 'income' || row.type === 'transfer' ? row.type : 'expense';
    const toName = String(row.toAccount ?? '').trim();
    const accountName = String(row.account ?? '').trim() || 'Unknown account';
    const unreadable =
      !id ||
      seen.has(id) ||
      !isValidISO(String(row.date)) ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      // A transfer needs two different accounts.
      (type === 'transfer' && (!toName || toName.toLowerCase() === accountName.toLowerCase()));
    if (unreadable) {
      skipped += 1;
      continue;
    }
    seen.add(id);

    let categoryId = '';
    if (type !== 'transfer') {
      const categoryName = String(row.category ?? '').trim() || 'Uncategorised';
      let category = nextCategories.find(
        (c) => c.type === type && c.name.toLowerCase() === categoryName.toLowerCase(),
      );
      if (!category) {
        category = { id: newId(), name: categoryName, type, icon: FALLBACK_ICON, refund: false };
        nextCategories.push(category);
      }
      categoryId = category.id;
    }

    const account = accountNamed(accountName, String(row.accountType ?? ''));
    const toAccount = type === 'transfer' ? accountNamed(toName, '') : null;

    transactions.push({
      id,
      date: row.date,
      type,
      categoryId,
      accountId: account.id,
      toAccountId: toAccount?.id ?? null,
      refundOf: type === 'income' ? String(row.refundOf ?? '').trim() || null : null,
      amount,
      description: String(row.description ?? ''),
      updatedAt: String(row.updatedAt ?? '') || new Date().toISOString(),
    });
  }

  // An attachment needs its spending to be in the sheet too. A category that
  // holds an attached refund is a refund category, even on a device that has
  // not seen it before.
  const spending = new Set(transactions.filter((tx) => tx.type === 'expense').map((tx) => tx.id));
  const refundCategoryIds = new Set<string>();
  for (const tx of transactions) {
    if (!tx.refundOf) continue;
    if (spending.has(tx.refundOf)) refundCategoryIds.add(tx.categoryId);
    else tx.refundOf = null;
  }
  const markedCategories = nextCategories.map((c) =>
    refundCategoryIds.has(c.id) && !c.refund ? { ...c, refund: true } : c,
  );

  return { transactions, categories: markedCategories, accounts: nextAccounts, skipped };
}
