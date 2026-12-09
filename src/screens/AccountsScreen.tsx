import { useState } from 'react';
import { AccountDialog, type AccountEditor } from '../components/EditDialogs';
import { PlusIcon, SwapIcon } from '../components/Icons';
import { formatMonth, monthOf, todayISO } from '../lib/dates';
import { KIND_ICONS, KIND_LABELS, KIND_ORDER } from '../lib/defaults';
import { formatMoney } from '../lib/money';
import { activityByAccount, balances, inMonth } from '../lib/summary';
import { useAppState } from '../lib/useStore';

interface Props {
  onTransfer: () => void;
  notify: (message: string) => void;
}

export function AccountsScreen({ onTransfer, notify }: Props) {
  const { data } = useAppState();
  const { currency } = data.settings;
  const [editor, setEditor] = useState<AccountEditor | null>(null);

  const balance = balances(data.transactions, data.accounts);
  const month = monthOf(todayISO());
  const activity = activityByAccount(inMonth(data.transactions, month));

  let owned = 0;
  let owed = 0;
  for (const value of balance.values()) {
    if (value >= 0) owned += value;
    else owed += -value;
  }

  const groups = KIND_ORDER.map((kind) => ({
    kind,
    accounts: data.accounts.filter((a) => a.kind === kind),
  })).filter((group) => group.accounts.length > 0);

  return (
    <>
      <header className="top">
        <div className="top-row">
          <h1 className="top-title">Accounts</h1>
        </div>
      </header>

      <div className="strip">
        <dl>
          <div>
            <dt>You have</dt>
            <dd className="num is-in">{formatMoney(owned, currency)}</dd>
          </div>
          <div>
            <dt>You owe</dt>
            <dd className="num is-out">{formatMoney(owed, currency)}</dd>
          </div>
          <div>
            <dt>Net worth</dt>
            <dd className={`num${owned - owed < 0 ? ' is-out' : ''}`}>{formatMoney(owned - owed, currency)}</dd>
          </div>
        </dl>
        <p className="flow-note">
          Each balance is the account's opening balance plus everything recorded on it.
        </p>
      </div>

      <div className="section">
        {groups.map((group) => {
          const subtotal = group.accounts.reduce((sum, a) => sum + (balance.get(a.id) ?? 0), 0);
          return (
            <div className="kind" key={group.kind}>
              <div className="kind-head">
                <span>{KIND_LABELS[group.kind]}</span>
                <span className="num">{formatMoney(subtotal, currency)}</span>
              </div>
              <ul className="list">
                {group.accounts.map((account) => {
                  const value = balance.get(account.id) ?? 0;
                  const moved = activity.get(account.id);
                  const parts: string[] = [];
                  if (moved?.income) parts.push(`${formatMoney(moved.income, currency)} in`);
                  if (moved?.expense) parts.push(`${formatMoney(moved.expense, currency)} spent`);
                  if (moved?.moveIn) parts.push(`${formatMoney(moved.moveIn, currency)} moved in`);
                  if (moved?.moveOut) parts.push(`${formatMoney(moved.moveOut, currency)} moved out`);
                  const sub = parts.length ? parts.join(', ') : `No activity in ${formatMonth(month)}`;
                  return (
                    <li key={account.id}>
                      <button
                        type="button"
                        className="row"
                        onClick={() => setEditor({ account })}
                        aria-label={`Edit ${account.name}, balance ${formatMoney(value, currency)}`}
                      >
                        <span className="tile emoji" aria-hidden="true">
                          {KIND_ICONS[account.kind]}
                        </span>
                        <span className="row-main">
                          <span className="row-title">{account.name}</span>
                          <span className="row-sub">{sub}</span>
                        </span>
                        <span className="row-side">
                          <span className={`row-amount num${value < 0 ? ' is-out' : ''}`}>
                            {formatMoney(value, currency)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      <div className="section">
        <div className="actions">
          <button type="button" className="btn btn-wide" onClick={() => setEditor({ account: null })}>
            <PlusIcon />
            Add account
          </button>
          <button
            type="button"
            className="btn btn-wide"
            onClick={onTransfer}
            disabled={data.accounts.length < 2}
          >
            <SwapIcon />
            Move money
          </button>
        </div>
        <p className="hint" style={{ marginTop: 12 }}>
          Move money records a transfer between two of your accounts, such as paying a credit card bill from the
          bank. Transfers count as neither spending nor income.
        </p>
      </div>

      <AccountDialog
        editor={editor}
        onClose={() => setEditor(null)}
        onDone={(message) => {
          setEditor(null);
          notify(message);
        }}
      />
    </>
  );
}
