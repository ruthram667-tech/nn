import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  DatabaseBackup,
  HelpCircle,
  Home,
  LogOut,
  RefreshCw,
  ShieldAlert,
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
import { HUB_MODULES, PortalHub } from './components/PortalHub';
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
import { PartiesScreen } from './screens/PartiesScreen';
import { ReturnsScreen } from './screens/ReturnsScreen';
import { ReportsScreen } from './screens/ReportsScreen';
import { SettingsScreen } from './screens/SettingsScreen';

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

  // Default to the clean Portal Hub card grid on load / after login (sidebar removed)
  const [showHub, setShowHub] = useState(true);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);

  // Reset to Portal Hub whenever a user signs out
  useEffect(() => {
    if (!currentUser) {
      setShowHub(true);
      setAccountMenuOpen(false);
      setSupportOpen(false);
    }
  }, [currentUser]);

  const openScreen = (screen: ScreenId) => {
    setActiveScreen(screen);
    setShowHub(false);
    setAccountMenuOpen(false);
  };

  const handleLogoutClick = () => {
    setAccountMenuOpen(false);
    if (cloudSession && pendingOutboxCount > 0) {
      const ok = window.confirm(
        `You have ${pendingOutboxCount} unsynced change(s) stored safely on this device. Signing out will NOT erase local data, but pending changes will wait until you sign back in. Sign out now?`
      );
      if (!ok) return;
    }
    logout();
  };

  // Wait for async IndexedDB hydration before rendering Auth/Wizard
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-6">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-[var(--border-ledger)] border-t-[var(--accent-primary)]" />
          <div className="mt-3 text-base font-semibold text-[var(--ink-primary)]">
            Loading {STRINGS.appName}...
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

  // Minimal Login / Create Agency card (no hero intro)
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

  const weekday = weekdayLabel(getWeekdayFromISO(selectedDate));
  const todayISO = getTodayISO();
  const activeMeta = HUB_MODULES.find((m) => m.id === activeScreen);
  const agencyName = STRINGS.appName;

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
      case 'parties':
        return <PartiesScreen />;
      case 'returns':
        return <ReturnsScreen />;
      case 'reports':
        return <ReportsScreen />;
      case 'setup':
        return <SetupWizardScreen />;
      case 'backup':
        return <SettingsScreen />;
    }
  };

  const renderSyncPill = () => {
    if (!cloudConfigured || !cloudSession) {
      return (
        <span className="hidden items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-[#1F6E2F] shadow-sm sm:inline-flex">
          <WifiOff className="h-3.5 w-3.5 text-[#43A047]" />
          Offline
        </span>
      );
    }

    const toneCls =
      headerSyncState === 'synced'
        ? 'bg-[#E6F5E8] text-[#1B5E20]'
        : headerSyncState === 'syncing'
        ? 'animate-pulse bg-white text-[#1B5E20]'
        : headerSyncState === 'conflict'
        ? 'bg-[#FEF3C7] text-[#92400E]'
        : headerSyncState === 'error'
        ? 'bg-[#FDECEC] text-[#B91C1C]'
        : 'bg-white/90 text-[#374151]';

    return (
      <button
        type="button"
        onClick={() => {
          if (headerSyncState === 'error') {
            void syncNow({ ignoreBackoff: true });
          }
          setSyncModalOpen(true);
        }}
        title="Open Cloud Sync & Conflict Review"
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold shadow-sm transition hover:opacity-95 ${toneCls}`}
      >
        {headerSyncState === 'syncing' ? (
          <>
            <RefreshCw className="h-3 w-3 animate-spin" />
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
            <span className="h-2 w-2 rounded-full bg-[#43A047]" />
            <span>Synced</span>
          </>
        )}
      </button>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-app)] text-[var(--ink-primary)]">
      {/* Forest-Green Top Navbar (replaces sidebar navigation) */}
      <header className="no-print sticky top-0 z-30 bg-[#1B4323] text-white shadow-md">
        <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          {/* Left: Brand + Home */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <button
              type="button"
              onClick={() => setShowHub(true)}
              className="flex cursor-pointer items-center gap-2.5 text-left focus-visible:outline-white"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#43A047] text-xs font-extrabold tracking-tight text-white shadow-sm">
                UX
              </div>
              <span className="truncate text-sm font-bold tracking-tight text-white sm:text-base">
                {STRINGS.appName}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowHub(true)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition sm:text-sm ${
                showHub
                  ? 'bg-white/15 text-white'
                  : 'text-white/85 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Home className="h-4 w-4" />
              <span>Home</span>
            </button>
          </div>

          {/* Right: Sync pill, User dropdown, Support, Red Logout */}
          <div className="flex items-center gap-2 sm:gap-3">
            {renderSyncPill()}

            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-white/95 transition hover:bg-white/10 sm:text-sm"
              >
                <span className="hidden max-w-[180px] truncate md:inline">
                  {cloudSession?.email || currentUser.username}
                </span>
                <span className="max-w-[90px] truncate md:hidden">{currentUser.displayName}</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-80" />
              </button>

              {accountMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setAccountMenuOpen(false)}
                  />
                  <div className="absolute right-0 z-20 mt-2 w-60 overflow-hidden rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[var(--shadow-elevated)]">
                    <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3.5 py-2.5">
                      <div className="truncate text-sm font-bold">{currentUser.displayName}</div>
                      <div className="truncate text-xs text-[var(--ink-secondary)]">
                        {agencyName}
                      </div>
                      <div className="mt-1.5">
                        <Badge tone="primary">
                          {currentUser.role === 'owner' ? 'Owner' : 'Staff'}
                        </Badge>
                      </div>
                    </div>
                    <div className="p-1.5 text-sm">
                      {cloudConfigured && cloudSession && (
                        <button
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            setSyncModalOpen(true);
                          }}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                        >
                          <Cloud className="h-4 w-4 text-[var(--accent-primary)]" />
                          Cloud Sync &amp; Conflicts
                        </button>
                      )}
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => openScreen('setup')}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <RefreshCw className="h-4 w-4 text-[var(--accent-primary)]" />
                            Setup Wizard
                          </button>
                          <button
                            type="button"
                            onClick={() => openScreen('backup')}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <DatabaseBackup className="h-4 w-4 text-[var(--accent-primary)]" />
                            Backup &amp; Users
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={handleLogoutClick}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--status-due-ink)] hover:bg-[var(--status-due-bg)]"
                      >
                        <LogOut className="h-4 w-4" />
                        Logout
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="hidden cursor-pointer rounded-md px-2 py-1.5 text-xs font-medium text-white/90 transition hover:bg-white/10 hover:text-white sm:inline-flex sm:text-sm"
            >
              Support
            </button>

            <button
              type="button"
              onClick={handleLogoutClick}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[#E53935] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#DC2626] sm:text-sm"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Sub-header Utility Bar (shown on inner module screens, hidden on clean Home Hub) */}
      {!showHub && (
        <div className="no-print border-b border-[var(--border-ledger)] bg-[var(--bg-surface)]">
          <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 sm:px-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowHub(true)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Home
              </button>
              <div className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-sm font-bold text-[var(--ink-primary)]">
                  {activeMeta?.label ?? STRINGS.appName}
                </span>
                <span className="truncate text-[11px] font-medium text-[var(--ink-muted)]">
                  {agencyName} • {currentUser.displayName}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-app)] p-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
                  title={STRINGS.prevDay}
                  aria-label={STRINGS.prevDay}
                  className="cursor-pointer rounded-md p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent-primary)]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <label className="flex cursor-pointer items-center gap-2 px-2 text-sm font-bold">
                  <CalendarDays className="hidden h-4 w-4 text-[var(--accent-primary)] sm:block" />
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                    className="tabular-nums cursor-pointer bg-transparent font-bold text-[var(--ink-primary)] outline-none"
                  />
                  <span className="hidden rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--status-paid-ink)] md:inline">
                    {weekday}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
                  title={STRINGS.nextDay}
                  aria-label={STRINGS.nextDay}
                  className="cursor-pointer rounded-md p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent-primary)]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {selectedDate !== todayISO && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayISO)}
                  className="cursor-pointer rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  {STRINGS.today} ({formatDateIN(todayISO)})
                </button>
              )}

              <span
                title={saveStatus === 'error' ? saveError ?? 'Save failed' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                  saveStatus === 'saved'
                    ? 'border-[var(--accent-in-border)] bg-[var(--accent-in-soft)] text-[var(--accent-in)]'
                    : saveStatus === 'error'
                    ? 'border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] text-[var(--accent-due)]'
                    : 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-in)]'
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
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main
        className={`mx-auto w-full flex-1 p-4 sm:p-6 ${
          showHub ? 'max-w-[1160px] bg-[var(--bg-surface)] sm:bg-transparent' : 'max-w-[1440px]'
        }`}
      >
        {saveStatus === 'error' && (
          <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-due-border)] bg-[var(--accent-due-soft)] px-4 py-2.5 text-sm text-[var(--accent-due)]">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Changes could not be saved: {saveError || 'Storage error.'} Download a JSON backup right away so nothing is lost.
              </span>
            </div>
            {isOwner && (activeScreen !== 'backup' || showHub) && (
              <Button size="sm" variant="danger" onClick={() => openScreen('backup')}>
                Download Backup
              </Button>
            )}
          </div>
        )}

        {isBackupDue && (activeScreen !== 'backup' || showHub) && (
          <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] px-4 py-2.5 text-sm text-[var(--accent-amber)]">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Backup reminder: download a JSON backup file to keep your agency data safe.</span>
            </div>
            <Button size="sm" variant="secondary" onClick={() => openScreen('backup')}>
              Backup Now
            </Button>
          </div>
        )}

        {showHub ? (
          <PortalHub isOwner={isOwner} onSelect={openScreen} onSwitchAccount={handleLogoutClick} />
        ) : (
          renderScreen()
        )}
      </main>

      {/* Support Modal */}
      {supportOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-[#0F172A]/40" onClick={() => setSupportOpen(false)} />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-elevated)]">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-5 w-5 text-[var(--accent-primary)]" />
                <h2 className="text-lg font-bold text-[var(--ink-primary)]">
                  {STRINGS.appName} Support
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSupportOpen(false)}
                aria-label="Close support"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-[var(--ink-secondary)]">
              <p>
                Click <strong className="text-[var(--ink-primary)]">Home</strong> in the top bar anytime to return to the module hub.
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-[var(--ink-primary)]">
                <li><strong>Purchase Tally:</strong> Received = Supplied + Sales + Balance (auto-calculates Balance from returns &amp; syncs Direct Sales to Cash Book).</li>
                <li><strong>Supply Sheet:</strong> Employee-wise Supplied, Return &amp; Sales grid syncs Supplied &amp; Returns directly into Purchase and Returns.</li>
                <li><strong>Employees → Pending Amount:</strong> Track daily employee shortfalls with Pending / Paid controls; marking Paid settles &amp; clears from Pending.</li>
                <li><strong>Print Preview:</strong> Press <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs">Ctrl+P</kbd> for clean black-on-white A4 bills, 80mm receipts, and reports.</li>
                <li><strong>Offline Safety:</strong> All records save locally in IndexedDB; download regular JSON backups from Backup &amp; Users.</li>
              </ul>
              <div className="flex justify-end pt-2">
                <Button variant="primary" size="sm" onClick={() => setSupportOpen(false)}>
                  Got It
                </Button>
              </div>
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
