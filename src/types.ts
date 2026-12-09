/** A transfer moves money between two of your own accounts. It is neither spending nor income. */
export type TxType = 'expense' | 'income' | 'transfer';

export type CategoryType = 'expense' | 'income';

/** The first classification: what kind of spending or income a transaction is. */
export interface Category {
  id: string;
  name: string;
  type: CategoryType;
  /** An emoji shown beside the name. */
  icon: string;
  /**
   * True for an income category whose transactions are refunds. A refund is
   * taken off the spending counted against the budget.
   */
  refund: boolean;
}

/** The second classification: which account the money moved through. */
export type AccountKind = 'bank' | 'credit' | 'cash' | 'ewallet' | 'investment' | 'other';

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  /** What the account held before the first transaction, in minor units. Negative for a debt. */
  openingBalance: number;
}

export interface Transaction {
  id: string;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  type: TxType;
  /** Empty for a transfer. */
  categoryId: string;
  /** The account that paid or received. For a transfer, the account the money left. */
  accountId: string;
  /** For a transfer, the account the money arrived in. Null otherwise. */
  toAccountId: string | null;
  /** For a refund, the spending transaction it gives back. Null when it is attached to nothing. */
  refundOf: string | null;
  /** Positive amount in minor units (cents). The type decides the sign. */
  amount: number;
  description: string;
  /** ISO timestamp of the last change. */
  updatedAt: string;
}

export interface Settings {
  /** ISO 4217 currency code, for example USD. */
  currency: string;
}

/** The budget from one month onward, until a later change replaces it. */
export interface BudgetChange {
  /** The first budget month the change applies to, YYYY-MM. */
  from: string;
  /** Minor units. Null means no budget from this month on. */
  amount: number | null;
}

export interface AppData {
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  /** Budget changes, oldest first. They stay in the browser and never reach the sheet. */
  budgets: BudgetChange[];
  settings: Settings;
}

/** One spreadsheet row. It carries names, so the sheet reads without the app. */
export interface SheetRow {
  id: string;
  date: string;
  type: TxType;
  category: string;
  account: string;
  accountType: string;
  /** Name of the receiving account for a transfer, otherwise empty. */
  toAccount: string;
  /** Decimal amount, for example 12.5. */
  amount: number;
  description: string;
  updatedAt: string;
  /** ID of the spending an attached refund belongs to, otherwise empty. */
  refundOf: string;
}

export type SheetOp = { op: 'upsert'; row: SheetRow } | { op: 'delete'; id: string };

export interface SheetsConfig {
  url: string;
  secret: string;
}

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'error';

export interface SheetsState {
  config: SheetsConfig | null;
  /** Changes that the sheet has not confirmed yet. */
  outbox: SheetOp[];
  status: SyncStatus;
  lastSyncedAt: string | null;
  error: string | null;
}

export interface State {
  data: AppData;
  sheets: SheetsState;
}
