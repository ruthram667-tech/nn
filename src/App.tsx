import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Home,
  Lock,
  Menu,
  Package,
  PackagePlus,
  Receipt,
  Settings,
  Undo2,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { formatDateIN, getWeekdayFromISO, shiftDateISO } from './domain/calculations';
import { getTodayISO } from './db/storage';
import type { ScreenId, TextScale } from './domain/types';
import { STRINGS, pickText, weekdayLabel } from './i18n/strings';
import { AppProvider, useApp } from './state/AppContext';
import { PinModal } from './components/PinLockModal';
import { ToastStack } from './components/ui';
import { DashboardScreen } from './screens/DashboardScreen';
import { PurchaseScreen } from './screens/PurchaseScreen';
import { SupplySheetScreen } from './screens/SupplySheetScreen';
import { ReturnsHomeScreen } from './screens/ReturnsHomeScreen';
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
  { id: 'returns', icon: Undo2, shortcut: 'Alt+4' },
  { id: 'stock', icon: Package, shortcut: 'Alt+5' },
  { id: 'bills', icon: Receipt, shortcut: 'Alt+6' },
  { id: 'cashbook', icon: Wallet, shortcut: 'Alt+7' },
  { id: 'reports', icon: BarChart3, shortcut: 'Alt+8' },
  { id: 'masters', icon: BookOpen, shortcut: 'Alt+9' },
  { id: 'settings', icon: Settings, shortcut: 'Alt+0' },
];

const AppShell: React.FC = () => {
  const {
    db,
    language,
    setLanguage,
    textScale,
    setTextScale,
    activeScreen,
    setActiveScreen,
    selectedDate,
    setSelectedDate,
    isDateLocked,
    lockApp,
    requestUnlockModal,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const weekday = weekdayLabel(getWeekdayFromISO(selectedDate), language);

  const renderScreen = () => {
    switch (activeScreen) {
      case 'dashboard':
        return <DashboardScreen />;
      case 'purchase':
        return <PurchaseScreen />;
      case 'supply':
        return <SupplySheetScreen />;
      case 'returns':
        return <ReturnsHomeScreen />;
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
      case 'settings':
        return <SettingsScreen />;
    }
  };

  const navigate = (id: ScreenId) => {
    setActiveScreen(id);
    setMobileMenuOpen(false);
  };

  const nextScale = (): TextScale =>
    textScale === 'normal' ? 'large' : textScale === 'large' ? 'xlarge' : 'normal';

  return (
    <div className="flex min-h-screen bg-[var(--bg-paper)] text-[var(--ink-primary)]">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-[var(--border-ledger)] bg-[#0e4d45] text-[#ecf5f2] lg:flex">
        <div className="border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#faf7f2] font-bold text-[#0e4d45]">
              ந
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold leading-tight text-white">
                {STRINGS.appShort[language]}
              </div>
              <div className="truncate text-[11px] text-[#b9d9d0]">
                {pickText(language, db.settings.agencyNameTa, db.settings.agencyNameEn)}
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
          {NAV_ITEMS.map(({ id, icon: Icon, shortcut }) => {
            const active = activeScreen === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigate(id)}
                className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${
                  active
                    ? 'bg-white text-[#0e4d45] shadow-sm font-bold'
                    : 'text-[#dceee8] hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{STRINGS.nav[id][language]}</span>
                </span>
                <span
                  className={`hidden text-[10px] xl:inline ${
                    active ? 'text-[#0e4d45]/60' : 'text-white/40'
                  }`}
                >
                  {shortcut}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 px-4 py-3 text-[11px] text-[#b9d9d0]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <WifiOff className="h-3.5 w-3.5 text-[#f4c15d]" />
              {STRINGS.offlineBadge[language]}
            </span>
            <span>₹ • Paise</span>
          </div>
          <div className="mt-1 opacity-75">v1.0 • Local Storage</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col bg-[#0e4d45] text-[#ecf5f2] shadow-xl">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
              <span className="font-bold text-white">{STRINGS.appShort[language]}</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1 text-white/80 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
              {NAV_ITEMS.map(({ id, icon: Icon }) => {
                const active = activeScreen === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigate(id)}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-white font-bold text-[#0e4d45]' : 'text-[#dceee8] hover:bg-white/10'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{STRINGS.nav[id][language]}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Utility Bar */}
        <header className="no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] bg-[var(--bg-surface)]/95 px-4 py-2.5 backdrop-blur-sm">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-[var(--border-ledger)] p-2 text-[var(--ink-primary)] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Date Stepper */}
            <div className="flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] p-0.5">
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
                title={STRINGS.prevDay[language]}
                className="cursor-pointer rounded-md p-1.5 text-[var(--ink-secondary)] hover:bg-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <label className="flex cursor-pointer items-center gap-1.5 px-2 text-xs font-bold sm:text-sm">
                <CalendarDays className="hidden h-4 w-4 text-[var(--accent-primary)] sm:block" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  className="tabular-nums cursor-pointer bg-transparent font-bold text-[var(--ink-primary)] outline-none"
                />
                <span className="hidden rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)] md:inline">
                  {weekday}
                </span>
              </label>
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
                title={STRINGS.nextDay[language]}
                className="cursor-pointer rounded-md p-1.5 text-[var(--ink-secondary)] hover:bg-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {selectedDate !== getTodayISO() && (
              <button
                type="button"
                onClick={() => setSelectedDate(getTodayISO())}
                className="hidden cursor-pointer rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-white sm:inline-flex"
              >
                {STRINGS.today[language]} ({formatDateIN(getTodayISO())})
              </button>
            )}

            {isDateLocked && (
              <button
                type="button"
                onClick={() => requestUnlockModal('date')}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#edd29b] bg-[var(--accent-ochre-soft)] px-2.5 py-1.5 text-xs font-bold text-[var(--accent-ochre)]"
              >
                <Lock className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{STRINGS.lockedDay[language]}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Font Size Toggle */}
            <button
              type="button"
              onClick={() => setTextScale(nextScale())}
              title={pickText(language, 'எழுத்து அளவு', 'Text size')}
              className="cursor-pointer rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-paper)] px-2.5 py-1.5 text-xs font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
            >
              {textScale === 'normal' ? 'A' : textScale === 'large' ? 'A+' : 'A++'}
            </button>

            {/* Tamil / English Toggle */}
            <div className="flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setLanguage('ta')}
                className={`cursor-pointer rounded-md px-2.5 py-1 transition ${
                  language === 'ta'
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                தமிழ்
              </button>
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`cursor-pointer rounded-md px-2.5 py-1 transition ${
                  language === 'en'
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                EN
              </button>
            </div>

            {/* Lock Screen */}
            <button
              type="button"
              onClick={lockApp}
              title={STRINGS.lockApp[language]}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-paper)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <Lock className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{STRINGS.relock[language]}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {renderScreen()}
        </main>
      </div>

      <PinModal />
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
