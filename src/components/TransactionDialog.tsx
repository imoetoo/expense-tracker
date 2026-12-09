import { useEffect, useState, type FormEvent } from 'react';
import { addDays, formatDayShort } from '../lib/dates';
import { KIND_ICONS, TYPE_LABELS } from '../lib/defaults';
import { formatMoney, parseAmount, toInputValue } from '../lib/money';
import { refundsBySpending, sortNewestFirst } from '../lib/summary';
import { useAppState, useStore } from '../lib/useStore';
import type { Transaction, TxType } from '../types';
import { Sheet, SheetHead } from './Sheet';

export interface Editor {
  /** The transaction being edited, or null for a new one. */
  tx: Transaction | null;
  /** The date a new transaction starts with. */
  date: string;
  /** The type a new transaction starts with. */
  type?: TxType;
  /** For a new refund, the spending it starts attached to. */
  refundOf?: string;
}

interface Props {
  editor: Editor | null;
  onClose: () => void;
  onDone: (message: string, date?: string) => void;
  /** Opens a new refund attached to the given spending. */
  onAddRefund: (spending: Transaction) => void;
}

/** How far back the "Refund of" list reaches from the refund's date. */
const REFUND_WINDOW_DAYS = 92;

const TYPES: TxType[] = ['expense', 'income', 'transfer'];

export function TransactionDialog({ editor, onClose, onDone, onAddRefund }: Props) {
  const title = editor?.tx ? 'Edit transaction' : 'Add transaction';
  return (
    <Sheet open={editor !== null} title={title} onClose={onClose}>
      {editor && (
        <TransactionForm
          key={editor.tx?.id ?? `new-${editor.date}-${editor.type}-${editor.refundOf}`}
          editor={editor}
          title={title}
          onClose={onClose}
          onDone={onDone}
          onAddRefund={onAddRefund}
        />
      )}
    </Sheet>
  );
}

interface FormProps extends Omit<Props, 'editor'> {
  editor: Editor;
  title: string;
}

function TransactionForm({ editor, title, onClose, onDone, onAddRefund }: FormProps) {
  const store = useStore();
  const { data } = useAppState();
  const { tx } = editor;

  // A new transaction starts on the account used most recently.
  const lastUsed = [...data.transactions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const firstAccount = data.accounts.some((a) => a.id === lastUsed?.accountId)
    ? lastUsed.accountId
    : (data.accounts[0]?.id ?? '');

  // A refund opened from a spending starts in the first refund category.
  const startCategory = editor.refundOf
    ? (data.categories.find((c) => c.type === 'income' && c.refund)?.id ?? '')
    : '';

  const [type, setType] = useState<TxType>(tx?.type ?? editor.type ?? 'expense');
  const [amount, setAmount] = useState(tx ? toInputValue(tx.amount) : '');
  const [date, setDate] = useState(tx?.date ?? editor.date);
  const [categoryId, setCategoryId] = useState(tx?.categoryId ?? startCategory);
  const [refundOf, setRefundOf] = useState(tx?.refundOf ?? editor.refundOf ?? '');
  const [accountId, setAccountId] = useState(tx?.accountId ?? firstAccount);
  const [toAccountId, setToAccountId] = useState(tx?.toAccountId ?? '');
  const [description, setDescription] = useState(tx?.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // The sheet focuses the amount when it opens. A form that replaces another
  // one in an open sheet, such as a refund added from a spending, does it here.
  useEffect(() => {
    if (!tx) document.getElementById('tx-amount')?.focus();
  }, [tx]);

  const isTransfer = type === 'transfer';
  const categories = data.categories.filter((c) => c.type === type);
  const { currency } = data.settings;
  const isRefund = type === 'income' && (data.categories.find((c) => c.id === categoryId)?.refund ?? false);

  // Spending a refund can be attached to: recent ones, plus the one already chosen.
  const earliest = addDays(date, -REFUND_WINDOW_DAYS);
  const candidates = isRefund
    ? sortNewestFirst(
        data.transactions.filter(
          (item) => item.type === 'expense' && (item.id === refundOf || (item.date >= earliest && item.date <= date)),
        ),
      )
    : [];
  const nameOf = (item: Transaction) =>
    item.description || data.categories.find((c) => c.id === item.categoryId)?.name || 'Spending';

  // Refunds already attached to the spending being edited.
  const attached = tx?.type === 'expense' ? (refundsBySpending(data.transactions, data.categories).get(tx.id) ?? []) : [];

  const changeType = (next: TxType) => {
    setType(next);
    setCategoryId('');
    setRefundOf('');
    setError(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cents = parseAmount(amount);
    if (cents === null) return setError('Enter an amount greater than zero, such as 12.50.');
    if (!isTransfer && !categoryId) return setError('Pick a category.');
    try {
      const saved = store.saveTransaction({
        id: tx?.id,
        date,
        type,
        categoryId,
        accountId,
        toAccountId: isTransfer ? toAccountId : null,
        amount: cents,
        description,
        refundOf: isRefund && refundOf ? refundOf : null,
      });
      onDone(tx ? 'Changes saved' : isRefund ? 'Refund saved' : `${TYPE_LABELS[type]} saved`, saved.date);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  };

  const remove = () => {
    if (!tx) return;
    store.deleteTransaction(tx.id);
    onDone('Transaction deleted');
  };

  const accountChips = (name: string, value: string, onPick: (id: string) => void, disabledId?: string) => (
    <div className="chips">
      {data.accounts.map((account) => (
        <label key={account.id}>
          <input
            type="radio"
            name={name}
            checked={value === account.id}
            disabled={account.id === disabledId}
            onChange={() => onPick(account.id)}
          />
          <span className="emoji" aria-hidden="true">
            {KIND_ICONS[account.kind]}
          </span>
          {account.name}
        </label>
      ))}
    </div>
  );

  return (
    <form className="form" onSubmit={submit} noValidate>
      <SheetHead title={title} onClose={onClose} />

      <div className="seg" role="radiogroup" aria-label="Type">
        {TYPES.map((option) => (
          <label key={option}>
            <input type="radio" name="type" checked={type === option} onChange={() => changeType(option)} />
            {TYPE_LABELS[option]}
          </label>
        ))}
      </div>

      <div className="field">
        <label htmlFor="tx-amount">Amount</label>
        <div className="amount" data-type={type}>
          <span>{data.settings.currency}</span>
          <input
            id="tx-amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            data-first-focus={tx ? undefined : ''}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </div>
      </div>

      {isTransfer ? (
        <>
          <fieldset className="field">
            <legend>From</legend>
            {accountChips('from', accountId, (id) => {
              setAccountId(id);
              if (id === toAccountId) setToAccountId('');
            })}
          </fieldset>
          <fieldset className="field">
            <legend>To</legend>
            {accountChips('to', toAccountId, setToAccountId, accountId)}
          </fieldset>
        </>
      ) : (
        <>
          <fieldset className="field">
            <legend>Category</legend>
            <div className="pick">
              {categories.map((category) => (
                <label key={category.id}>
                  <input
                    type="radio"
                    name="category"
                    checked={categoryId === category.id}
                    onChange={() => setCategoryId(category.id)}
                  />
                  <span className="emoji" aria-hidden="true">
                    {category.icon}
                  </span>
                  <span>{category.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {isRefund && (
            <div className="field">
              <label htmlFor="tx-refund-of">Refund of</label>
              <select
                id="tx-refund-of"
                className="input"
                value={refundOf}
                onChange={(event) => setRefundOf(event.target.value)}
              >
                <option value="">No particular spending</option>
                {candidates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {formatDayShort(item.date)}, {nameOf(item)}, {formatMoney(item.amount, currency)}
                  </option>
                ))}
              </select>
              <p className="hint">
                {refundOf
                  ? 'This refund comes off the budget in the month of that spending.'
                  : 'With no spending chosen, this refund comes off the budget in the month it arrives.'}
              </p>
            </div>
          )}
          <fieldset className="field">
            <legend>{type === 'income' ? 'Received in' : 'Paid from'}</legend>
            {accountChips('account', accountId, setAccountId)}
          </fieldset>
        </>
      )}

      <div className="two-fields">
        <div className="field">
          <label htmlFor="tx-date">Date</label>
          <input
            id="tx-date"
            className="input"
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="tx-description">Description</label>
          <input
            id="tx-description"
            className="input"
            maxLength={140}
            placeholder={isTransfer ? 'For example, card bill' : 'What was it?'}
            autoComplete="off"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
      </div>

      {tx?.type === 'expense' && type === 'expense' && (
        <div className="field">
          <span className="field-label">Refunds</span>
          {attached.length > 0 && (
            <ul className="refunds">
              {attached.map((refund) => (
                <li key={refund.id}>
                  <span>
                    {formatDayShort(refund.date)}
                    {refund.description ? `, ${refund.description}` : ''}
                  </span>
                  <span className="num is-in">{formatMoney(refund.amount, currency)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="hint">
            {attached.length > 0
              ? `Counts as ${formatMoney(Math.max(0, tx.amount - attached.reduce((total, refund) => total + refund.amount, 0)), currency)} against the budget.`
              : 'Money a shop or a friend gave back for this spending. It comes off the budget.'}
          </p>
          <div className="actions">
            <button type="button" className="btn" onClick={() => onAddRefund(tx)}>
              Add a refund
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="notice" data-kind="error" role="alert">
          {error}
        </p>
      )}

      {confirmingDelete && attached.length > 0 && (
        <p className="notice" role="status">
          {attached.length === 1 ? 'Its refund stays' : `Its ${attached.length} refunds stay`} in your records,
          attached to nothing, because the money did arrive.
        </p>
      )}

      <div className="form-actions">
        {tx && !confirmingDelete && (
          <button type="button" className="btn btn-danger" onClick={() => setConfirmingDelete(true)}>
            Delete
          </button>
        )}
        {tx && confirmingDelete && (
          <>
            <button type="button" className="btn btn-danger" onClick={remove}>
              Yes, delete it
            </button>
            <button type="button" className="btn btn-wide" onClick={() => setConfirmingDelete(false)}>
              Keep it
            </button>
          </>
        )}
        {!confirmingDelete && (
          <button type="submit" className="btn btn-gold btn-wide">
            {tx ? 'Save changes' : isRefund ? 'Save refund' : `Save ${TYPE_LABELS[type].toLowerCase()}`}
          </button>
        )}
      </div>
    </form>
  );
}
