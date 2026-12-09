import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertIcon,
  CheckIcon,
  ListIcon,
  MoreIcon,
  OffIcon,
  PlusIcon,
  StatsIcon,
  SyncIcon,
  WalletIcon,
} from './components/Icons';
import { BudgetDialog } from './components/BudgetDialog';
import { TransactionDialog, type Editor } from './components/TransactionDialog';
import { monthOf, todayISO } from './lib/dates';
import { useAppState, useStore } from './lib/useStore';
import type { SheetsState } from './types';
import { AccountsScreen } from './screens/AccountsScreen';
import { MoreScreen } from './screens/MoreScreen';
import { StatsScreen } from './screens/StatsScreen';
import { TransactionsScreen, type Tab } from './screens/TransactionsScreen';

type Screen = 'transactions' | 'stats' | 'accounts' | 'more';

const DOCK: { id: Screen; label: string; icon: ReactNode }[] = [
  { id: 'transactions', label: 'Transactions', icon: <ListIcon /> },
  { id: 'stats', label: 'Stats', icon: <StatsIcon /> },
  { id: 'accounts', label: 'Accounts', icon: <WalletIcon /> },
  { id: 'more', label: 'More', icon: <MoreIcon /> },
];

const RETRY_MS = 30_000;

export function App() {
  const store = useStore();
  const { sheets } = useAppState();
  const [screen, setScreen] = useState<Screen>('transactions');
  const [tab, setTab] = useState<Tab>('daily');
  const [date, setDate] = useState(todayISO);
  const [editor, setEditor] = useState<Editor | null>(null);
  /** The month the budget form is changing, or null while it is closed. */
  const [budgetMonth, setBudgetMonth] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  // Changes that could not reach the sheet go out again on load, when the
  // connection returns, and every half minute while any are waiting.
  useEffect(() => {
    const retry = () => void store.flush();
    retry();
    window.addEventListener('online', retry);
    const timer = window.setInterval(retry, RETRY_MS);
    return () => {
      window.removeEventListener('online', retry);
      window.clearInterval(timer);
    };
  }, [store]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = (text: string) => setToast({ id: Date.now(), text });

  const go = (next: Screen) => {
    setScreen(next);
    window.scrollTo({ top: 0 });
  };

  /**
   * A new transaction starts on the day picked in the calendar. Elsewhere it
   * starts today, unless another month is on screen.
   */
  const newDate = () => {
    const today = todayISO();
    const pickedDay = screen === 'transactions' && tab === 'calendar';
    return pickedDay || monthOf(date) !== monthOf(today) ? date : today;
  };

  const add = (type?: Editor['type']) => setEditor({ tx: null, date: newDate(), type });

  const dockItem = (item: (typeof DOCK)[number]) => (
    <button
      key={item.id}
      type="button"
      className="dock-item"
      aria-current={screen === item.id ? 'page' : undefined}
      onClick={() => go(item.id)}
    >
      {item.icon}
      {item.label}
    </button>
  );

  return (
    <div className="app">
      <main>
        {screen === 'transactions' && (
          <TransactionsScreen
            tab={tab}
            onTab={setTab}
            date={date}
            onDate={setDate}
            onEdit={(tx) => setEditor({ tx, date })}
            onAdd={() => add()}
            onOpenStats={() => go('stats')}
            onBudget={() => setBudgetMonth(monthOf(date))}
            syncChip={<SyncChip sheets={sheets} onClick={() => go('more')} />}
          />
        )}
        {screen === 'stats' && (
          <StatsScreen
            date={date}
            onDate={setDate}
            onOpenMonth={(iso) => {
              setDate(iso);
              setTab('daily');
              go('transactions');
            }}
          />
        )}
        {screen === 'accounts' && <AccountsScreen onTransfer={() => add('transfer')} notify={notify} />}
        {screen === 'more' && (
          <MoreScreen notify={notify} month={monthOf(date)} onBudget={() => setBudgetMonth(monthOf(date))} />
        )}
      </main>

      <nav className="dock" aria-label="Screens">
        {DOCK.slice(0, 2).map(dockItem)}
        <div className="dock-add">
          <button type="button" onClick={() => add()} aria-label="Add transaction">
            <PlusIcon />
          </button>
        </div>
        {DOCK.slice(2).map(dockItem)}
      </nav>

      <TransactionDialog
        editor={editor}
        onClose={() => setEditor(null)}
        onDone={(text, savedDate) => {
          setEditor(null);
          if (savedDate) setDate(savedDate);
          notify(text);
        }}
        onAddRefund={(spending) =>
          setEditor({ tx: null, date: todayISO(), type: 'income', refundOf: spending.id })
        }
      />

      <BudgetDialog
        month={budgetMonth}
        onClose={() => setBudgetMonth(null)}
        onDone={(text) => {
          setBudgetMonth(null);
          notify(text);
        }}
      />

      {toast && (
        <p className="toast" role="status" key={toast.id}>
          {toast.text}
        </p>
      )}
    </div>
  );
}

/** A small button in the top bar that reports the Google Sheets sync and opens its settings. */
function SyncChip({ sheets, onClick }: { sheets: SheetsState; onClick: () => void }) {
  const waiting = sheets.outbox.length;
  let status: 'off' | 'syncing' | 'error' | 'idle' = 'idle';
  let icon = <CheckIcon />;
  let text = 'Sheets';
  let spoken = 'Synced to Google Sheets';

  if (!sheets.config) {
    status = 'off';
    icon = <OffIcon />;
    spoken = 'Google Sheets is not connected';
  } else if (sheets.status === 'syncing') {
    status = 'syncing';
    icon = <SyncIcon />;
    spoken = 'Syncing to Google Sheets';
  } else if (sheets.status === 'error' || waiting > 0) {
    status = 'error';
    icon = <AlertIcon />;
    text = waiting > 0 ? `${waiting} waiting` : 'Sheets';
    spoken = waiting > 0 ? `${waiting} changes waiting to reach Google Sheets` : 'Google Sheets sync problem';
  }

  return (
    <button
      type="button"
      className="sync-chip"
      data-status={status}
      onClick={onClick}
      aria-label={`${spoken}. Open settings`}
    >
      {icon}
      {text}
    </button>
  );
}
