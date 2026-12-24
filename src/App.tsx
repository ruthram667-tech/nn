import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  DatabaseBackup,
  Home,
  MoreHorizontal,
  Package,
  PackagePlus,
  Receipt,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { formatDateIN, getWeekdayFromISO, shiftDateISO } from './domain/calculations';
import { getTodayISO } from './db/storage';
import type { ScreenId } from './domain/types';
import { STRINGS, weekdayLabel } from './i18n/strings';
import { AppProvider, useApp } from './state/AppContext';
import { ToastStack } from './components/ui';
import { DashboardScreen } from './screens/DashboardScreen';
import { PurchaseScreen } from './screens/PurchaseScreen';
import { SupplySheetScreen } from './screens/SupplySheetScreen';
import { StockScreen } from './screens/StockScreen';
import { PartyBillsScreen } from './screens/PartyBillsScreen';
import { CashBookScreen } from './screens/CashBookScreen';
import { ReportsScreen } from './screens/ReportsScreen';
import { MastersScreen } from './screens/MastersScreen';
import { SettingsScreen } from './screens/SettingsScreen';

const NAV_ITEMS: Array<{ id: ScreenId; icon: typeof Home; shortcut: string }> = [
  { id: 'dashboard', icon: Home, shortcut: 'Alt+1' },
  { id: 'purchase', icon: PackagePlus, shortcut: 'Alt+2' },
  { id: 'supply', icon: ClipboardList, shortcut: 'Alt+3' },
  { id: 'stock', icon: Package, shortcut: 'Alt+4' },
  { id: 'bills', icon: Receipt, shortcut: 'Alt+5' },
  { id: 'cashbook', icon: Wallet, shortcut: 'Alt+6' },
  { id: 'reports', icon: BarChart3, shortcut: 'Alt+7' },
  { id: 'masters', icon: BookOpen, shortcut: 'Alt+8' },
  { id: 'backup', icon: DatabaseBackup, shortcut: 'Alt+9' },
];

const MOBILE_PRIMARY_IDS: ScreenId[] = ['dashboard', 'purchase', 'supply', 'bills'];

const AppShell: React.FC = () => {
  const {
    db,
    activeScreen,
    setActiveScreen,
    selectedDate,
    setSelectedDate,
    saveStatus,
  } = useApp();

  const [moreOpen, setMoreOpen] = useState(false);

  const weekday = weekdayLabel(getWeekdayFromISO(selectedDate));
  const todayISO = getTodayISO();

  const renderScreen = () => {
    switch (activeScreen) {
      case 'dashboard':
        return <DashboardScreen />;
      case 'purchase':
        return <PurchaseScreen />;
      case 'supply':
        return <SupplySheetScreen />;
      case 'stock':
        return <StockScreen />;
      case 'bills':
        return <PartyBillsScreen />;
      case 'cashbook':
        return <CashBookScreen />;
      case 'reports':
        return <ReportsScreen />;
      case 'masters':
        return <MastersScreen />;
      case 'backup':
        return <SettingsScreen />;
    }
  };

  const navigate = (id: ScreenId) => {
    setActiveScreen(id);
    setMoreOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-[var(--bg-app)] text-[var(--ink-primary)]">
      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col bg-[#1e3a8a] text-blue-50 lg:flex">
        <div className="border-b border-white/10 px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-base font-extrabold text-[#1e3a8a]">
              N
            </div>
            <div className="min-w-0">
              <div className="truncate text-base font-bold leading-tight text-white">
                {STRINGS.appName}
              </div>
              <div className="truncate text-xs text-blue-200">
                {db.settings.agencyNameEn || 'Offline Billing'}
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map(({ id, icon: Icon, shortcut }) => {
            const active = activeScreen === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigate(id)}
                className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-base font-medium transition ${
                  active
                    ? 'bg-white font-bold text-[#1e3a8a] shadow-sm'
                    : 'text-blue-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="truncate">{STRINGS.nav[id]}</span>
                </span>
                <span
                  className={`hidden text-[11px] xl:inline ${
                    active ? 'text-[#1e3a8a]/60' : 'text-blue-200/50'
                  }`}
                >
                  {shortcut}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 px-5 py-3.5 text-xs text-blue-200">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <WifiOff className="h-3.5 w-3.5 text-emerald-300" />
              {STRINGS.offlineBadge}
            </span>
            <span>INR (Paise)</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Fixed Sticky Date Bar */}
        <header className="no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] bg-[var(--bg-surface)]/95 px-4 py-3 backdrop-blur-sm sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-app)] p-0.5">
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
                title={STRINGS.prevDay}
                aria-label={STRINGS.prevDay}
                className="cursor-pointer rounded-md p-2 text-[var(--ink-secondary)] hover:bg-white hover:text-[var(--accent-primary)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <label className="flex cursor-pointer items-center gap-2 px-2.5 text-base font-bold">
                <CalendarDays className="hidden h-4 w-4 text-[var(--accent-primary)] sm:block" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  className="tabular-nums cursor-pointer bg-transparent font-bold text-[var(--ink-primary)] outline-none"
                />
                <span className="hidden rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-primary)] md:inline">
                  {weekday}
                </span>
              </label>
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
                title={STRINGS.nextDay}
                aria-label={STRINGS.nextDay}
                className="cursor-pointer rounded-md p-2 text-[var(--ink-secondary)] hover:bg-white hover:text-[var(--accent-primary)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {selectedDate !== todayISO && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayISO)}
                className="cursor-pointer rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-1.5 text-sm font-semibold text-[var(--ink-secondary)] hover:bg-white hover:text-[var(--accent-primary)]"
              >
                {STRINGS.today} ({formatDateIN(todayISO)})
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                saveStatus === 'saved'
                  ? 'border-[var(--accent-in-border)] bg-[var(--accent-in-soft)] text-[var(--accent-in)]'
                  : 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              {saveStatus === 'saved' ? STRINGS.saved : STRINGS.saving}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 pb-24 sm:p-6 lg:pb-8">
          {renderScreen()}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="no-print pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-ledger)] bg-white shadow-[0_-2px_10px_rgba(15,23,42,0.06)] lg:hidden">
        <div className="grid grid-cols-5">
          {MOBILE_PRIMARY_IDS.map((id) => {
            const item = NAV_ITEMS.find((n) => n.id === id)!;
            const Icon = item.icon;
            const active = activeScreen === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigate(id)}
                className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold ${
                  active ? 'text-[var(--accent-primary)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate">{STRINGS.nav[id]}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold ${
              !MOBILE_PRIMARY_IDS.includes(activeScreen)
                ? 'text-[var(--accent-primary)]'
                : 'text-[var(--ink-muted)]'
            }`}
          >
            <MoreHorizontal className="h-5 w-5" />
            <span>{STRINGS.more}</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Drawer */}
      {moreOpen && (
        <div className="no-print fixed inset-0 z-40 flex items-end lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMoreOpen(false)} />
          <div className="relative z-10 w-full rounded-t-2xl border-t border-[var(--border-ledger)] bg-white p-4 pb-8 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-base font-bold text-[var(--ink-primary)]">More Screens</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {NAV_ITEMS.filter((n) => !MOBILE_PRIMARY_IDS.includes(n.id)).map(({ id, icon: Icon }) => {
                const active = activeScreen === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigate(id)}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-3 text-left text-sm font-semibold ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                        : 'border-[var(--border-ledger)] bg-[var(--bg-app)] text-[var(--ink-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{STRINGS.nav[id]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <ToastStack />
    </div>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <AppShell />
  </AppProvider>
);

export default App;
