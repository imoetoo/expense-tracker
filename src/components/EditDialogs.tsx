import { useState, type FormEvent } from 'react';
import { ICON_CHOICES, KIND_ICONS, KIND_LABELS, KIND_ORDER, TYPE_LABELS } from '../lib/defaults';
import { useAppState, useStore } from '../lib/useStore';
import type { Account, AccountKind, Category, CategoryType } from '../types';
import { Sheet, SheetHead } from './Sheet';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Reads a balance such as "1,250.50" or "-320". Returns cents, or null if it is not a number. */
function parseBalance(input: string): number | null {
  const text = input.trim().replace(/[\s,]/g, '').replace('−', '-');
  if (text === '') return 0;
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

// ---------- Account ----------

export type AccountEditor = { account: Account | null };

interface AccountProps {
  editor: AccountEditor | null;
  onClose: () => void;
  onDone: (message: string) => void;
}

export function AccountDialog({ editor, onClose, onDone }: AccountProps) {
  const title = editor?.account ? 'Edit account' : 'Add account';
  return (
    <Sheet open={editor !== null} title={title} onClose={onClose}>
      {editor && (
        <AccountForm
          key={editor.account?.id ?? 'new'}
          account={editor.account}
          title={title}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </Sheet>
  );
}

function AccountForm(props: { account: Account | null; title: string } & Omit<AccountProps, 'editor'>) {
  const { account, title, onClose, onDone } = props;
  const store = useStore();
  const { data } = useAppState();
  const [name, setName] = useState(account?.name ?? '');
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? 'bank');
  const [opening, setOpening] = useState(account ? (account.openingBalance / 100).toFixed(2) : '');
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const balance = parseBalance(opening);
    if (balance === null) return setError('Enter the opening balance as a number, such as 1250.50 or -320.');
    try {
      if (account) store.updateAccount(account.id, name, kind, balance);
      else store.addAccount(name, kind, balance);
      onDone(account ? 'Account saved' : 'Account added');
    } catch (problem) {
      setError(messageOf(problem));
    }
  };

  const remove = () => {
    if (!account) return;
    try {
      store.deleteAccount(account.id);
      onDone('Account deleted');
    } catch (problem) {
      setConfirmingDelete(false);
      setError(messageOf(problem));
    }
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      <SheetHead title={title} onClose={onClose} />

      <div className="field">
        <label htmlFor="account-name">Name</label>
        <input
          id="account-name"
          className="input"
          maxLength={40}
          autoComplete="off"
          placeholder="For example, Everyday account"
          data-first-focus={account ? undefined : ''}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>

      <fieldset className="field">
        <legend>Type</legend>
        <div className="chips">
          {KIND_ORDER.map((option) => (
            <label key={option}>
              <input type="radio" name="kind" checked={kind === option} onChange={() => setKind(option)} />
              <span className="emoji" aria-hidden="true">
                {KIND_ICONS[option]}
              </span>
              {KIND_LABELS[option]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="field">
        <label htmlFor="account-opening">Opening balance ({data.settings.currency})</label>
        <input
          id="account-opening"
          className="input"
          inputMode="text"
          autoComplete="off"
          placeholder="0.00"
          value={opening}
          onChange={(event) => setOpening(event.target.value)}
        />
        <p className="hint">
          What the account held before your first transaction here. Use a minus sign for money owed, such as a
          credit card bill.
        </p>
      </div>

      {error && (
        <p className="notice" data-kind="error" role="alert">
          {error}
        </p>
      )}

      <FormActions
        editing={account !== null}
        confirmingDelete={confirmingDelete}
        onAskDelete={() => setConfirmingDelete(true)}
        onCancelDelete={() => setConfirmingDelete(false)}
        onDelete={remove}
        saveLabel={account ? 'Save account' : 'Add account'}
      />
    </form>
  );
}

// ---------- Category ----------

export type CategoryEditor = { category: Category | null; type: CategoryType };

interface CategoryProps {
  editor: CategoryEditor | null;
  onClose: () => void;
  onDone: (message: string) => void;
}

export function CategoryDialog({ editor, onClose, onDone }: CategoryProps) {
  const title = editor?.category ? 'Edit category' : 'Add category';
  return (
    <Sheet open={editor !== null} title={title} onClose={onClose}>
      {editor && (
        <CategoryForm
          key={editor.category?.id ?? `new-${editor.type}`}
          editor={editor}
          title={title}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </Sheet>
  );
}

function CategoryForm(props: { editor: CategoryEditor; title: string } & Omit<CategoryProps, 'editor'>) {
  const { editor, title, onClose, onDone } = props;
  const { category } = editor;
  const store = useStore();
  const [name, setName] = useState(category?.name ?? '');
  const [type, setType] = useState<CategoryType>(category?.type ?? editor.type);
  const [icon, setIcon] = useState(category?.icon ?? ICON_CHOICES[0]);
  const [refund, setRefund] = useState(category?.refund ?? false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      if (category) store.updateCategory(category.id, name, icon, refund);
      else store.addCategory(name, type, icon, refund);
      onDone(category ? 'Category saved' : 'Category added');
    } catch (problem) {
      setError(messageOf(problem));
    }
  };

  const remove = () => {
    if (!category) return;
    try {
      store.deleteCategory(category.id);
      onDone('Category deleted');
    } catch (problem) {
      setConfirmingDelete(false);
      setError(messageOf(problem));
    }
  };

  // An icon typed by hand stays selectable alongside the suggestions.
  const choices = ICON_CHOICES.includes(icon) || !icon.trim() ? ICON_CHOICES : [icon, ...ICON_CHOICES];

  return (
    <form className="form" onSubmit={submit} noValidate>
      <SheetHead title={title} onClose={onClose} />

      {!category && (
        <div className="seg" role="radiogroup" aria-label="Type">
          {(['expense', 'income'] as const).map((option) => (
            <label key={option}>
              <input type="radio" name="category-type" checked={type === option} onChange={() => setType(option)} />
              {TYPE_LABELS[option]}
            </label>
          ))}
        </div>
      )}

      <div className="field">
        <label htmlFor="category-name">Name</label>
        <input
          id="category-name"
          className="input"
          maxLength={40}
          autoComplete="off"
          placeholder={type === 'income' ? 'For example, Meal refunds' : 'For example, Pets'}
          data-first-focus={category ? undefined : ''}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>

      <fieldset className="field">
        <legend>Icon</legend>
        <div className="pick pick-icons">
          {choices.map((choice) => (
            <label key={choice}>
              <input
                type="radio"
                name="icon"
                aria-label={choice}
                checked={icon === choice}
                onChange={() => setIcon(choice)}
              />
              <span className="emoji" aria-hidden="true">
                {choice}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="field">
        <label htmlFor="category-icon">Or type your own emoji</label>
        <input
          id="category-icon"
          className="input emoji"
          maxLength={8}
          autoComplete="off"
          value={icon}
          onChange={(event) => setIcon(event.target.value)}
        />
      </div>

      {type === 'income' && (
        <div className="field">
          <label className="switch">
            <input type="checkbox" checked={refund} onChange={(event) => setRefund(event.target.checked)} />
            Refund category
          </label>
          <p className="hint">
            For money a shop or a friend gives back. It stays in your income, and it comes off the spending counted
            against your budget.
          </p>
        </div>
      )}

      {error && (
        <p className="notice" data-kind="error" role="alert">
          {error}
        </p>
      )}

      <FormActions
        editing={category !== null}
        confirmingDelete={confirmingDelete}
        onAskDelete={() => setConfirmingDelete(true)}
        onCancelDelete={() => setConfirmingDelete(false)}
        onDelete={remove}
        saveLabel={category ? 'Save category' : 'Add category'}
      />
    </form>
  );
}

// ---------- Shared ----------

function FormActions(props: {
  editing: boolean;
  confirmingDelete: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
  saveLabel: string;
}) {
  const { editing, confirmingDelete } = props;
  return (
    <div className="form-actions">
      {editing && !confirmingDelete && (
        <button type="button" className="btn btn-danger" onClick={props.onAskDelete}>
          Delete
        </button>
      )}
      {editing && confirmingDelete && (
        <>
          <button type="button" className="btn btn-danger" onClick={props.onDelete}>
            Yes, delete it
          </button>
          <button type="button" className="btn btn-wide" onClick={props.onCancelDelete}>
            Keep it
          </button>
        </>
      )}
      {!confirmingDelete && (
        <button type="submit" className="btn btn-gold btn-wide">
          {props.saveLabel}
        </button>
      )}
    </div>
  );
}
