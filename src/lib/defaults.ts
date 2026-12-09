import type { Account, AccountKind, AppData, Category, CategoryType, TxType } from '../types';

export const TYPE_LABELS: Record<TxType, string> = {
  expense: 'Spending',
  income: 'Income',
  transfer: 'Transfer',
};

export const KIND_LABELS: Record<AccountKind, string> = {
  bank: 'Bank account',
  credit: 'Credit card',
  cash: 'Cash',
  ewallet: 'E-wallet',
  investment: 'Investment',
  other: 'Other',
};

export const KIND_ICONS: Record<AccountKind, string> = {
  bank: '🏦',
  credit: '💳',
  cash: '💵',
  ewallet: '📱',
  investment: '📈',
  other: '🗂️',
};

export const KIND_ORDER: AccountKind[] = ['bank', 'credit', 'cash', 'ewallet', 'investment', 'other'];

export const FALLBACK_ICON = '🏷️';
export const TRANSFER_ICON = '🔁';

/** Suggestions offered when picking an icon for a category. */
export const ICON_CHOICES = [
  '🍜', '☕', '🛒', '🚌', '🚕', '⛽', '🏠', '💡', '📱', '🛍️', '👕', '💊', '🏋️', '🎬', '🎮', '✈️',
  '🎁', '📚', '🐾', '👶', '💇', '🧾', '📦', '💼', '🎉', '🏦', '📈', '↩️', '💰', '🪙', '🏷️', '❓',
];

/** The built-in income category for refunds. Data saved before refund categories existed marks it on load. */
export const REFUND_CATEGORY_ID = 'cat-refund';

const category = (id: string, name: string, type: CategoryType, icon: string): Category => ({
  id,
  name,
  type,
  icon,
  refund: id === REFUND_CATEGORY_ID,
});
const account = (id: string, name: string, kind: AccountKind): Account => ({
  id,
  name,
  kind,
  openingBalance: 0,
});

export function defaultData(): AppData {
  return {
    transactions: [],
    categories: [
      category('cat-food', 'Food and drink', 'expense', '🍜'),
      category('cat-groceries', 'Groceries', 'expense', '🛒'),
      category('cat-transport', 'Transport', 'expense', '🚌'),
      category('cat-housing', 'Housing', 'expense', '🏠'),
      category('cat-bills', 'Bills and utilities', 'expense', '💡'),
      category('cat-shopping', 'Shopping', 'expense', '🛍️'),
      category('cat-health', 'Health', 'expense', '💊'),
      category('cat-fun', 'Entertainment', 'expense', '🎬'),
      category('cat-travel', 'Travel', 'expense', '✈️'),
      category('cat-other-out', 'Other spending', 'expense', '📦'),
      category('cat-salary', 'Salary', 'income', '💼'),
      category('cat-bonus', 'Bonus', 'income', '🎉'),
      category('cat-interest', 'Interest', 'income', '🏦'),
      category('cat-invest', 'Investment gain', 'income', '📈'),
      category('cat-refund', 'Refund', 'income', '↩️'),
      category('cat-other-in', 'Other income', 'income', '💰'),
    ],
    accounts: [
      account('acc-bank', 'Bank account', 'bank'),
      account('acc-credit', 'Credit card', 'credit'),
      account('acc-cash', 'Cash', 'cash'),
    ],
    budgets: [],
    settings: { currency: 'USD' },
  };
}
