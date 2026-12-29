import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Cloud,
  DatabaseBackup,
  Home,
  LogOut,
  MoreHorizontal,
  PackagePlus,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserRound,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { formatDateIN, getWeekdayFromISO, shiftDateISO } from './domain/calculations';
import { getTodayISO } from './db/storage';
import type { ScreenId } from './domain/types';
import { STRINGS, weekdayLabel } from './i18n/strings';
import { AppProvider, OWNER_ONLY_SCREENS, useApp } from './state/AppContext';
import { Badge, Button, ToastStack } from './components/ui';
import { CloudSyncModal } from './components/CloudSyncPanel';
import { RecoveryScreen } from './components/RecoveryScreen';
import { AuthScreen } from './screens/AuthScreen';
import { SetupWizardScreen } from './screens/SetupWizardScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { PurchaseScreen } from './screens/PurchaseScreen';
import { SupplySheetScreen } from './screens/SupplySheetScreen';
import { PartyBillsScreen } from './screens/PartyBillsScreen';
import { CashBookScreen } from './screens/CashBookScreen';
import { EmployeesScreen } from './screens/EmployeesScreen';
import { CustomersScreen } from './screens/CustomersScreen';
import { ReportsScreen } from './screens/ReportsScreen';
import { SettingsScreen } from './screens/SettingsScreen';

interface NavGroup {
  label: string;
  ownerOnly?: boolean;
  items: Array<{ id: ScreenId; label: string; icon: typeof Home; ownerOnly?: boolean }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Dashboard',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: Home }],
  },
  {
    label: 'Daily Entry',
    items: [
      { id: 'purchase', label: 'Purchase', icon: PackagePlus },
      { id: 'supply', label: 'Supply Sheet', icon: ClipboardList },
    ],
  },
  {
    label: 'Billing',
    items: [{ id: 'bills', label: 'Supply Bill', icon: Receipt }],
  },
  {
    label: 'Cash Book',
    items: [{ id: 'cashbook', label: 'Cash Book', icon: Wallet }],
  },
  {
    label: 'Employees',
    ownerOnly: true,
    items: [{ id: 'employees', label: 'Employees', icon: Users, ownerOnly: true }],
  },
  {
    label: 'Customers',
    items: [{ id: 'customers', label: 'Customers', icon: UserRound }],
  },
  {
    label: 'Reports',
    ownerOnly: true,
    items: [{ id: 'reports', label: 'Reports', icon: BarChart3, ownerOnly: true }],
  },
  {
    label: 'Setup',
    ownerOnly: true,
    items: [
      { id: 'setup', label: 'Setup Wizard', icon: Sparkles, ownerOnly: true },
      { id: 'backup', label: 'Backup & Users', icon: DatabaseBackup, ownerOnly: true },
    ],
  },
];

const MOBILE_PRIMARY: Array<{ id: ScreenId; label: string; icon: typeof Home }> = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'purchase', label: 'Purchase', icon: PackagePlus },
  { id: 'supply', label: 'Supply', icon: ClipboardList },
  { id: 'bills', label: 'Billing', icon: Receipt },
];

const AppShell: React.FC = () => {
  const {
    db,
    backups,
    currentUser,
    isOwner,
    isBackupDue,
    activeScreen,
    setActiveScreen,
    selectedDate,
    setSelectedDate,
    saveStatus,
    saveError,
    isLoading,
    loadError,
    corruptRawData,
    retryLoad,
    recoverFromDatabase,
    resetCorruptStorage,
    logout,
    cloudConfigured,
    cloudSession,
    headerSyncState,
    pendingOutboxCount,
    conflictOutboxItems,
    syncModalOpen,
    setSyncModalOpen,
    syncNow,
  } = useApp();

  const [moreOpen, setMoreOpen] = useState(false);

  const handleLogoutClick = () => {
    if (cloudSession && pendingOutboxCount > 0) {
      const ok = window.confirm(
        `You have ${pendingOutboxCount} unsynced change(s) stored safely on this device. Signing out will NOT erase local data, but pending changes will wait until you sign back in. Sign out now?`
      );
      if (!ok) return;
    }
    logout();
  };

  // Wait for async IndexedDB hydration before rendering Auth/Wizard so returning users never flash "Create Agency"
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-6">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-[var(--border-ledger)] border-t-[var(--accent-primary)]" />
          <div className="mt-3 text-base font-semibold text-[var(--ink-primary)]">
            Loading ledger database...
          </div>
        </div>
      </div>
    );
  }

  // Safe recovery screen if IndexedDB is unavailable/blocked or saved data is corrupt
  if (loadError !== null) {
    return (
      <>
        <RecoveryScreen
          error={loadError}
          rawData={corruptRawData}
          backups={backups}
          onRetry={retryLoad}
          onRestoreDb={recoverFromDatabase}
          onResetFresh={resetCorruptStorage}
        />
        <ToastStack />
      </>
    );
  }

  // Login / Create Agency is the ONLY gate
  if (!currentUser) {
    return (
      <>
        <AuthScreen />
        <ToastStack />
      </>
    );
  }

  // Fresh empty install launches the Setup Wizard automatically after creating the owner account
  if (isOwner && !db.setupCompleted) {
    return (
      <div className="min-h-screen bg-[var(--bg-app)] p-4 sm:p-6">
        <SetupWizardScreen />
        <ToastStack />
      </div>
    );
  }

  const visibleGroups = NAV_GROUPS.filter((g) => !g.ownerOnly || isOwner);
  const allVisibleItems = visibleGroups.flatMap((g) => g.items);

  const weekday = weekdayLabel(getWeekdayFromISO(selectedDate));
  const todayISO = getTodayISO();

  const renderScreen = () => {
    // Hard RBAC guard so Staff cannot open owner-only screens
    if (!isOwner && OWNER_ONLY_SCREENS.has(activeScreen)) {
      return <DashboardScreen />;
    }
    switch (activeScreen) {
      case 'dashboard':
        return <DashboardScreen />;
      case 'purchase':
        return <PurchaseScreen />;
      case 'supply':
        return <SupplySheetScreen />;
      case 'bills':
        return <PartyBillsScreen />;
      case 'cashbook':
        return <CashBookScreen />;
      case 'employees':
        return <EmployeesScreen />;
      case 'customers':
        return <CustomersScreen />;
      case 'reports':
        return <ReportsScreen />;
      case 'setup':
        return <SetupWizardScreen />;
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
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-[var(--border-ledger)] bg-[var(--bg-surface)] text-[var(--ink-primary)] lg:flex">
        <div className="border-b border-[var(--border-ledger)] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)] text-sm font-extrabold tracking-tight text-[var(--ink-on-accent)] shadow-sm">
              UX
            </div>
            <div className="min-w-0">
              <div className="truncate text-base font-bold leading-tight text-[var(--ink-primary)]">
                {db.settings.agencyNameEn || STRINGS.appName}
              </div>
              <div className="truncate text-xs font-medium text-[var(--ink-muted)]">
                {STRINGS.appName}
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
          {visibleGroups.map((group) => (
            <div key={group.label}>
              {group.items.length > 1 && (
                <div className="mb-1 px-3 text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map(({ id, label, icon: Icon }) => {
                  const active = activeScreen === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigate(id)}
                      className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3.5 py-2 text-left text-base font-medium transition ${
                        active
                          ? 'bg-[var(--accent-primary)] font-bold text-[var(--ink-on-accent)] shadow-sm'
                          : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      <Icon className="h-5 w-5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="space-y-2.5 border-t border-[var(--border-ledger)] px-4 py-3.5 text-xs text-[var(--ink-secondary)]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
              {cloudSession ? (
                <>
                  <Cloud className="h-3.5 w-3.5 text-[var(--accent-in)]" />
                  Cloud
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-[var(--accent-in)]" />
                  Offline
                </>
              )}
            </span>
            <Badge tone="primary">
              {currentUser.role === 'owner' ? 'Owner' : 'Staff'}
            </Badge>
          </div>
          <div className="truncate text-[11px] font-medium text-[var(--ink-muted)]">
            {currentUser.displayName}
          </div>
          <button
            type="button"
            onClick={handleLogoutClick}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--accent-soft)]"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-ledger)] bg-[var(--bg-surface)]/95 px-4 py-3 backdrop-blur-sm sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-1 hidden min-w-0 flex-col leading-tight sm:flex">
              <span className="max-w-[200px] truncate text-sm font-bold text-[var(--ink-primary)]">
                {cloudSession?.agencyName || db.settings.agencyNameEn || STRINGS.appName}
              </span>
              <span className="max-w-[200px] truncate text-[11px] font-medium text-[var(--ink-muted)]">
                {currentUser.displayName}
              </span>
            </div>
            <div className="flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-app)] p-0.5">
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
                title={STRINGS.prevDay}
                aria-label={STRINGS.prevDay}
                className="cursor-pointer rounded-md p-2 text-[var(--ink-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <label className="flex cursor-pointer items-center gap-2 px-2 text-base font-bold">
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
                className="cursor-pointer rounded-md p-2 text-[var(--ink-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {selectedDate !== todayISO && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayISO)}
                className="cursor-pointer rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-elevated)] px-3 py-1.5 text-sm font-semibold text-[var(--ink-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--ink-primary)]"
              >
                {STRINGS.today} ({formatDateIN(todayISO)})
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {cloudConfigured && cloudSession && (
              <button
                type="button"
                onClick={() => {
                  if (headerSyncState === 'error') {
                    void syncNow({ ignoreBackoff: true });
                  }
                  setSyncModalOpen(true);
                }}
                title="Open Cloud Sync & Conflict Review"
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  headerSyncState === 'synced'
                    ? 'border-[var(--accent-in-border)] bg-[var(--accent-in-soft)] text-[var(--accent-in)]'
                    : headerSyncState === 'syncing'
                    ? 'animate-pulse border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : headerSyncState === 'conflict'
                    ? 'border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                    : headerSyncState === 'error'
                    ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                }`}
              >
                {headerSyncState === 'syncing' ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Syncing ({pendingOutboxCount})</span>
                  </>
                ) : headerSyncState === 'conflict' ? (
                  <>
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>Conflicts ({conflictOutboxItems.length})</span>
                  </>
                ) : headerSyncState === 'error' ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Sync Error</span>
                  </>
                ) : headerSyncState === 'offline' ? (
                  <>
                    <WifiOff className="h-3.5 w-3.5" />
                    <span>Offline</span>
                  </>
                ) : (
                  <>
                    <Cloud className="h-3.5 w-3.5" />
                    <span>Synced</span>
                  </>
                )}
              </button>
            )}
            <span
              title={saveStatus === 'error' ? saveError ?? 'Save failed' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                saveStatus === 'saved'
                  ? 'border-[var(--accent-in-border)] bg-[var(--accent-in-soft)] text-[var(--accent-in)]'
                  : saveStatus === 'error'
                  ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                  : 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
              }`}
            >
              {saveStatus === 'error' ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {saveStatus === 'saved'
                ? STRINGS.saved
                : saveStatus === 'error'
                ? 'Save Failed'
                : STRINGS.saving}
            </span>
            <button
              type="button"
              onClick={handleLogoutClick}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] lg:hidden"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 pb-24 sm:p-6 lg:pb-8">
          {saveStatus === 'error' && (
            <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-4 py-2.5 text-sm text-[var(--accent-due)]">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Changes could not be saved: {saveError || 'Storage error.'} Download a JSON backup right away so nothing is lost.
                </span>
              </div>
              {isOwner && activeScreen !== 'backup' && (
                <Button size="sm" variant="danger" onClick={() => setActiveScreen('backup')}>
                  Download Backup
                </Button>
              )}
            </div>
          )}
          {isBackupDue && activeScreen !== 'backup' && (
            <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] px-4 py-2.5 text-sm text-[var(--accent-amber)]">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Backup reminder: download a JSON backup file to keep your agency data safe.</span>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setActiveScreen('backup')}>
                Backup Now
              </Button>
            </div>
          )}
          {renderScreen()}
        </main>
      </div>

      {/* Mobile Bottom Tabs */}
      <nav className="no-print pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-ledger)] bg-[var(--bg-surface)] shadow-[0_-4px_16px_rgba(15,23,42,0.06)] lg:hidden">
        <div className="grid grid-cols-5">
          {MOBILE_PRIMARY.map(({ id, label, icon: Icon }) => {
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
                <span className="truncate">{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex cursor-pointer flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold text-[var(--ink-muted)]"
          >
            <MoreHorizontal className="h-5 w-5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile More Sheet */}
      {moreOpen && (
        <div className="no-print fixed inset-0 z-40 flex items-end lg:hidden">
          <div className="fixed inset-0 bg-[#0F172A]/40" onClick={() => setMoreOpen(false)} />
          <div className="relative z-10 w-full rounded-t-2xl border-t border-[var(--border-ledger)] bg-[var(--bg-surface)] p-4 pb-8 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-base font-bold">More</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {allVisibleItems
                .filter((item) => !MOBILE_PRIMARY.some((m) => m.id === item.id))
                .map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigate(id)}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-3 text-left text-sm font-semibold ${
                      activeScreen === id
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                        : 'border-[var(--border-ledger)] bg-[var(--bg-app)] text-[var(--ink-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      <CloudSyncModal open={syncModalOpen} onClose={() => setSyncModalOpen(false)} />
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
