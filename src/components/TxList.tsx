import { formatDay, formatWeekday, todayISO } from '../lib/dates';
import { FALLBACK_ICON, TRANSFER_ICON } from '../lib/defaults';
import { formatMoney } from '../lib/money';
import { refundsBySpending, signed, totals, type DayGroup } from '../lib/summary';
import { useAppState } from '../lib/useStore';
import type { Transaction } from '../types';

interface ListProps {
  transactions: Transaction[];
  onEdit: (tx: Transaction) => void;
  /** Shows the date on each row, for lists that are not grouped by day. */
  showDate?: boolean;
}

/**
 * Transaction rows. The description leads, with the category under it.
 * The amount and the account sit on the right.
 */
export function TxList({ transactions, onEdit, showDate }: ListProps) {
  const { data } = useAppState();
  const categories = new Map(data.categories.map((c) => [c.id, c]));
  const accounts = new Map(data.accounts.map((a) => [a.id, a.name]));
  const { currency } = data.settings;
  // Refunds are looked up across all transactions, since one can arrive in a later month.
  const refunds = refundsBySpending(data.transactions, data.categories);
  const attachedIds = new Set([...refunds.values()].flat().map((refund) => refund.id));
  const byId = new Map(data.transactions.map((item) => [item.id, item]));

  return (
    <ul>
      {transactions.map((tx) => {
        const account = accounts.get(tx.accountId) ?? 'Deleted account';
        let icon: string;
        let label: string;
        let side: string;
        let amount: string;
        let tone = '';

        if (tx.type === 'transfer') {
          const target = accounts.get(tx.toAccountId ?? '') ?? 'Deleted account';
          icon = TRANSFER_ICON;
          // Both accounts go on the left, where there is room for two names.
          label = `${account} to ${target}`;
          side = 'Transfer';
          amount = formatMoney(tx.amount, currency);
        } else {
          const category = categories.get(tx.categoryId);
          icon = category?.icon ?? FALLBACK_ICON;
          label = category?.name ?? 'Deleted category';
          side = account;
          amount = formatMoney(signed(tx), currency, 'always');
          tone = tx.type === 'income' ? ' is-in' : ' is-out';
        }

        const title = tx.description || (tx.type === 'transfer' ? 'Transfer' : label);
        const showLabel = tx.type === 'transfer' || tx.description !== '';
        const sub = [showDate ? formatDay(tx.date) : '', showLabel ? label : ''].filter(Boolean);

        // A refund names the spending it belongs to. A spending shows what came back.
        const spending = attachedIds.has(tx.id) ? byId.get(tx.refundOf ?? '') : undefined;
        if (spending) {
          // The spending's name says more than the refund category, and the row has room for one of them.
          if (showLabel) sub.pop();
          sub.push(`Refund of ${spending.description || categories.get(spending.categoryId)?.name || 'a spending'}`);
        }
        const refunded = (refunds.get(tx.id) ?? []).reduce((total, refund) => total + refund.amount, 0);
        const nest =
          refunded > 0
            ? `Refunded ${formatMoney(refunded, currency)}, counts as ${formatMoney(Math.max(0, tx.amount - refunded), currency)}`
            : '';

        return (
          <li key={tx.id}>
            <button
              type="button"
              className="row"
              onClick={() => onEdit(tx)}
              aria-label={`Edit ${title}, ${label}, ${amount}, ${side}${nest ? `. ${nest}` : ''}`}
            >
              <span className="tile emoji" aria-hidden="true">
                {icon}
              </span>
              <span className="row-main">
                <span className="row-title">{title}</span>
                {sub.length > 0 && <span className="row-sub">{sub.join(', ')}</span>}
                {nest && <span className="row-sub row-nest num">{nest}</span>}
              </span>
              <span className="row-side">
                <span className={`row-amount num${tone}`}>{amount}</span>
                <span className="row-account">{side}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** One day: its date, what came in and went out, then its transactions. */
export function Day({ group, onEdit }: { group: DayGroup; onEdit: (tx: Transaction) => void }) {
  const { data } = useAppState();
  const { currency } = data.settings;
  const sums = totals(group.items);
  const today = group.date === todayISO();

  return (
    <section className="day" aria-label={formatDay(group.date)}>
      <div className="day-head">
        <span className="day-num num">{group.date.slice(8)}</span>
        <span className="day-week" data-today={today || undefined}>
          {today ? 'Today' : formatWeekday(group.date)}
        </span>
        <span className="day-sums num">
          {sums.income > 0 && <span className="is-in">{formatMoney(sums.income, currency, 'always')}</span>}
          {sums.expense > 0 && <span className="is-out">{formatMoney(-sums.expense, currency)}</span>}
        </span>
      </div>
      <TxList transactions={group.items} onEdit={onEdit} />
    </section>
  );
}
