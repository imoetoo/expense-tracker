import { useState, type FormEvent } from 'react';
import scriptSource from '../../apps-script/Code.gs?raw';
import { CategoryDialog, type CategoryEditor } from '../components/EditDialogs';
import { formatMonth } from '../lib/dates';
import { TYPE_LABELS } from '../lib/defaults';
import { newSecret } from '../lib/id';
import { formatMoney } from '../lib/money';
import { budgetFor } from '../lib/summary';
import { useAppState, useStore } from '../lib/useStore';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

interface Props {
  notify: (message: string) => void;
  /** The month on screen, which a budget change starts from. */
  month: string;
  onBudget: () => void;
}

export function MoreScreen({ notify, month, onBudget }: Props) {
  return (
    <>
      <header className="top">
        <div className="top-row">
          <h1 className="top-title">More</h1>
        </div>
      </header>
      <SheetsPanel />
      <BudgetPanel month={month} onBudget={onBudget} />
      <CategoriesPanel notify={notify} />
      <CurrencyPanel notify={notify} />
    </>
  );
}

// ---------- Google Sheets ----------

const PENDING_SECRET_KEY = 'expense-tracker:pending-secret';

/** The secret stays the same between visits, so a script copied earlier keeps working. */
function pendingSecret(): string {
  const saved = window.localStorage.getItem(PENDING_SECRET_KEY);
  if (saved) return saved;
  const fresh = newSecret();
  window.localStorage.setItem(PENDING_SECRET_KEY, fresh);
  return fresh;
}

type Notice = { kind: 'ok' | 'error'; text: string } | null;

function SheetsPanel() {
  const store = useStore();
  const { sheets, data } = useAppState();
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState(() => sheets.config?.secret ?? pendingSecret());
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [confirming, setConfirming] = useState<'pull' | 'disconnect' | null>(null);

  const script = scriptSource.replace('__SECRET__', secret.trim());

  const run = async (task: () => Promise<string>) => {
    setWorking(true);
    setNotice(null);
    setConfirming(null);
    try {
      setNotice({ kind: 'ok', text: await task() });
    } catch (error) {
      setNotice({ kind: 'error', text: messageOf(error) });
    } finally {
      setWorking(false);
    }
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ kind: 'ok', text: `${what} copied` });
    } catch {
      setNotice({ kind: 'error', text: `Could not copy. Select the ${what.toLowerCase()} and copy it by hand.` });
    }
  };

  const connect = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await store.connect(url, secret);
      window.localStorage.setItem(PENDING_SECRET_KEY, secret.trim());
      setUrl('');
      if (result.rows > 0) {
        return `Connected to "${result.spreadsheet}". The sheet already holds ${result.rows} rows. Choose below which side to keep.`;
      }
      return `Connected to "${result.spreadsheet}". New transactions now go to the sheet.`;
    });
  };

  const noticeLine = notice && (
    <p className="notice" data-kind={notice.kind} role={notice.kind === 'error' ? 'alert' : 'status'}>
      {notice.text}
    </p>
  );

  if (sheets.config) {
    const waiting = sheets.outbox.length;
    const config = sheets.config;
    return (
      <section className="section">
        <div className="section-head">
          <h2>Google Sheets</h2>
        </div>
        <div className="status">
          <p>
            {sheets.status === 'syncing'
              ? 'Sending changes to the sheet.'
              : waiting
                ? `${waiting} ${waiting === 1 ? 'change is' : 'changes are'} waiting to reach the sheet.`
                : 'Connected. Every change goes to the sheet.'}
          </p>
          {sheets.error && (
            <p className="notice" data-kind="error" role="alert">
              {sheets.error}
            </p>
          )}
          {sheets.lastSyncedAt && (
            <p className="hint">
              Last synced{' '}
              {new Date(sheets.lastSyncedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.
            </p>
          )}
          {noticeLine}
          <div className="actions">
            {waiting > 0 && (
              <button
                type="button"
                className="btn btn-gold"
                disabled={working}
                onClick={() =>
                  void run(async () => {
                    await store.flush();
                    const now = store.getState().sheets;
                    if (now.outbox.length) throw new Error(now.error ?? 'The sheet could not be reached.');
                    return 'All changes sent';
                  })
                }
              >
                Send waiting changes
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={working}
              onClick={() => void run(async () => `Sent ${await store.pushAll()} transactions to the sheet`)}
            >
              Send everything to the sheet
            </button>
            <button type="button" className="btn" disabled={working} onClick={() => setConfirming('pull')}>
              Load everything from the sheet
            </button>
            <button type="button" className="btn" disabled={working} onClick={() => setConfirming('disconnect')}>
              Disconnect
            </button>
          </div>
          {confirming === 'pull' && (
            <Confirm
              text={`Loading replaces the ${data.transactions.length} transactions in this app with the rows in the sheet.`}
              action="Replace with sheet rows"
              onCancel={() => setConfirming(null)}
              onConfirm={() =>
                void run(async () => {
                  const result = await store.pullAll();
                  const skipped = result.skipped
                    ? ` ${result.skipped} rows could not be read and were left out.`
                    : '';
                  return `Loaded ${result.count} transactions from the sheet.${skipped}`;
                })
              }
            />
          )}
          {confirming === 'disconnect' && (
            <Confirm
              text="Disconnecting stops the sync. The rows already in the sheet stay there."
              action="Disconnect"
              onCancel={() => setConfirming(null)}
              onConfirm={() => {
                store.disconnect();
                setConfirming(null);
                setNotice(null);
              }}
            />
          )}
        </div>
        <p className="hint" style={{ margin: '14px 0 10px' }}>
          To use the same sheet on another device, open this screen there and enter the same web app URL and this
          secret.
        </p>
        <div className="inline-row">
          <input
            className="input"
            readOnly
            value={config.secret}
            aria-label="Secret"
            onFocus={(event) => event.target.select()}
          />
          <button type="button" className="btn" onClick={() => void copy(config.secret, 'Secret')}>
            Copy secret
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="section">
      <div className="section-head">
        <h2>Google Sheets</h2>
      </div>
      <p className="lead">
        Connect a spreadsheet and every transaction you add, change or delete is written to it as a row. The setup
        takes about five minutes and is easiest on a computer.
      </p>
      <ol className="steps">
        <li>
          <div>
            <p>Create or open a Google Sheet. In its menu, open Extensions, then Apps Script.</p>
          </div>
        </li>
        <li>
          <div>
            <p>Delete the sample code, paste this script in its place, and save.</p>
            <div className="actions">
              <button type="button" className="btn" onClick={() => void copy(script, 'Script')}>
                Copy script
              </button>
            </div>
            <details>
              <summary>Show the script</summary>
              <textarea
                className="input"
                readOnly
                rows={10}
                value={script}
                aria-label="Apps Script code"
                onFocus={(event) => event.target.select()}
              />
            </details>
          </div>
        </li>
        <li>
          <div>
            <p>
              Choose Deploy, then New deployment, and pick the type "Web app". Set "Execute as" to "Me" and "Who has
              access" to "Anyone". Deploy, and approve the permission prompt.
            </p>
            <p className="hint">
              "Anyone" lets this app reach the script without a Google sign-in. The script only accepts requests that
              carry the secret built into your copy of it.
            </p>
          </div>
        </li>
        <li>
          <div>
            <p>Copy the web app URL from the deployment and paste it here.</p>
            <form className="field" onSubmit={connect}>
              <label htmlFor="sheet-url">Web app URL</label>
              <input
                id="sheet-url"
                className="input"
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="https://script.google.com/macros/s/…/exec"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
              <label htmlFor="sheet-secret" style={{ marginTop: 6 }}>
                Secret
              </label>
              <input
                id="sheet-secret"
                className="input"
                autoComplete="off"
                spellCheck={false}
                value={secret}
                onChange={(event) => setSecret(event.target.value)}
              />
              <p className="hint">
                Leave the secret as it is for a first setup. If the script is already deployed from another device,
                paste that device's secret.
              </p>
              {noticeLine}
              <div className="actions">
                <button type="submit" className="btn btn-gold btn-wide" disabled={working}>
                  {working ? 'Connecting' : 'Connect spreadsheet'}
                </button>
              </div>
            </form>
          </div>
        </li>
      </ol>
    </section>
  );
}

function Confirm(props: { text: string; action: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="field">
      <p>{props.text}</p>
      <div className="actions">
        <button type="button" className="btn btn-danger" onClick={props.onConfirm}>
          {props.action}
        </button>
        <button type="button" className="btn" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// ---------- Budget ----------

function BudgetPanel({ month, onBudget }: { month: string; onBudget: () => void }) {
  const { data } = useAppState();
  const budget = budgetFor(data.budgets, month);

  return (
    <section className="section">
      <div className="section-head">
        <h2>Budget</h2>
      </div>
      <p className="lead">
        The most you plan to spend in a month. It repeats every month until you change it, and refunds do not count
        against it. The budget stays on this device and is not written to the sheet.
      </p>
      <div className="status">
        <p>
          {budget === null
            ? `No budget for ${formatMonth(month)}.`
            : `${formatMoney(budget, data.settings.currency)} a month, as of ${formatMonth(month)}.`}
        </p>
        <div className="actions">
          <button type="button" className="btn" onClick={onBudget}>
            {budget === null ? 'Set a budget' : 'Change budget'}
          </button>
        </div>
      </div>
    </section>
  );
}

// ---------- Categories ----------

function CategoriesPanel({ notify }: { notify: (message: string) => void }) {
  const { data } = useAppState();
  const [editor, setEditor] = useState<CategoryEditor | null>(null);

  return (
    <section className="section">
      <div className="section-head">
        <h2>Categories</h2>
      </div>
      <p className="lead">
        What the money was for. Tap one to rename it or change its icon. An income category can be marked as a refund
        category.
      </p>
      {(['expense', 'income'] as const).map((type) => (
        <div key={type}>
          <h3 className="subhead">{TYPE_LABELS[type]}</h3>
          <div className="cat-grid">
            {data.categories
              .filter((c) => c.type === type)
              .map((category) => (
                <button
                  key={category.id}
                  type="button"
                  className="cat-tile"
                  onClick={() => setEditor({ category, type })}
                  aria-label={`Edit category ${category.name}${category.refund ? ', refund category' : ''}`}
                >
                  <span className="emoji" aria-hidden="true">
                    {category.icon}
                  </span>
                  <span>{category.name}</span>
                  {category.refund && <span className="cat-note">Refund category</span>}
                </button>
              ))}
            <button
              type="button"
              className="cat-tile"
              data-add
              onClick={() => setEditor({ category: null, type })}
              aria-label={`Add a ${TYPE_LABELS[type].toLowerCase()} category`}
            >
              <span className="emoji" aria-hidden="true">
                ➕
              </span>
              <span>Add</span>
            </button>
          </div>
        </div>
      ))}
      <CategoryDialog
        editor={editor}
        onClose={() => setEditor(null)}
        onDone={(message) => {
          setEditor(null);
          notify(message);
        }}
      />
    </section>
  );
}

// ---------- Currency ----------

function CurrencyPanel({ notify }: { notify: (message: string) => void }) {
  const store = useStore();
  const { data } = useAppState();
  const [code, setCode] = useState(data.settings.currency);
  const [error, setError] = useState<string | null>(null);

  const save = (event: FormEvent) => {
    event.preventDefault();
    try {
      store.setCurrency(code);
      setError(null);
      notify('Currency saved');
    } catch (problem) {
      setError(messageOf(problem));
    }
  };

  return (
    <section className="section">
      <div className="section-head">
        <h2>Currency</h2>
      </div>
      <p className="lead">
        A three letter code such as USD, EUR, GBP or SGD. Changing it changes the symbol shown, not the amounts.
      </p>
      <form className="inline-row" onSubmit={save} style={{ maxWidth: 320 }}>
        <input
          className="input"
          aria-label="Currency code"
          maxLength={3}
          autoCapitalize="characters"
          autoComplete="off"
          style={{ textTransform: 'uppercase' }}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <button type="submit" className="btn">
          Save currency
        </button>
      </form>
      {error && (
        <p className="notice" data-kind="error" role="alert" style={{ marginTop: 10 }}>
          {error}
        </p>
      )}
    </section>
  );
}
