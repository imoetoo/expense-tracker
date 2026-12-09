import { useState, type FormEvent } from 'react';
import { formatMonth } from '../lib/dates';
import { parseAmount, toInputValue } from '../lib/money';
import { budgetFor } from '../lib/summary';
import { useAppState, useStore } from '../lib/useStore';
import { Sheet, SheetHead } from './Sheet';

interface Props {
  /** The budget month a change starts from, or null while the form is closed. */
  month: string | null;
  onClose: () => void;
  onDone: (message: string) => void;
}

export function BudgetDialog({ month, onClose, onDone }: Props) {
  return (
    <Sheet open={month !== null} title="Budget" onClose={onClose}>
      {month && <BudgetForm key={month} month={month} onClose={onClose} onDone={onDone} />}
    </Sheet>
  );
}

function BudgetForm({ month, onClose, onDone }: { month: string } & Omit<Props, 'month'>) {
  const store = useStore();
  const { data } = useAppState();
  const current = budgetFor(data.budgets, month);
  const [amount, setAmount] = useState(current === null ? '' : toInputValue(current));
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cents = parseAmount(amount);
    if (cents === null) return setError('Enter a budget greater than zero, such as 2000.');
    try {
      store.setBudget(month, cents);
      onDone('Budget saved');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  };

  const remove = () => {
    store.setBudget(month, null);
    onDone('Budget removed');
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      <SheetHead title="Budget" onClose={onClose} />

      <div className="field">
        <label htmlFor="budget-amount">Spend at most, each month</label>
        <div className="amount">
          <span>{data.settings.currency}</span>
          <input
            id="budget-amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            data-first-focus=""
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </div>
        <p className="hint">
          Applies from {formatMonth(month)} onward. Earlier months keep the budget they had. Nothing carries over
          from one month to the next.
        </p>
      </div>

      {error && (
        <p className="notice" data-kind="error" role="alert">
          {error}
        </p>
      )}

      <div className="form-actions">
        {current !== null && (
          <button type="button" className="btn btn-danger" onClick={remove}>
            Remove budget
          </button>
        )}
        <button type="submit" className="btn btn-gold btn-wide">
          Save budget
        </button>
      </div>
    </form>
  );
}
