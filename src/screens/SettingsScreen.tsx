import React, { useRef, useState } from 'react';
import {
  BookOpen,
  DatabaseBackup,
  Download,
  History,
  Lock,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { validateBackupPayload } from '../db/storage';
import { deduplicateBackups, deduplicateDatabase } from '../domain/deduplicate';
import { formatINR, rupeesToPaise } from '../domain/money';
import type {
  BillingCycle,
  CommissionScope,
  PlatformTarget,
  PrinterMode,
  ReturnCreditBasis,
  ReturnMode,
} from '../domain/types';
import { STRINGS, pickText } from '../i18n/strings';
import { useApp } from '../state/AppContext';
import { downloadSnapshotJson } from '../utils/export';
import { Badge, Button, Card, PageHeader } from '../components/ui';

type SettingsTab = 'rules' | 'security' | 'backup' | 'audit' | 'guide';

export const SettingsScreen: React.FC = () => {
  const {
    db,
    backups,
    language,
    updateSettings,
    changePin,
    createManualBackup,
    restoreFromDatabase,
    removeDuplicateData,
    clearAllData,
    notify,
  } = useApp();

  const duplicateCount =
    deduplicateDatabase(db).totalRemoved + deduplicateBackups(backups).removed;

  const [tab, setTab] = useState<SettingsTab>('rules');
  const [curPin, setCurPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [cashOpening, setCashOpening] = useState(
    String(db.settings.cashBookOpeningBalancePaise / 100)
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePinChange = (e: React.FormEvent) => {
    e.preventDefault();
    const res = changePin(curPin, newPin);
    if (res.ok) {
      setPinMsg({
        tone: 'ok',
        text: pickText(language, 'PIN வெற்றிகரமாக மாற்றப்பட்டது!', 'PIN updated successfully!'),
      });
      setCurPin('');
      setNewPin('');
    } else {
      setPinMsg({ tone: 'err', text: res.error ?? 'Error' });
    }
  };

  const handleFileRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const result = validateBackupPayload(json);
      if (!result.ok) {
        notify(result.error, 'danger');
        return;
      }
      if (
        !window.confirm(
          pickText(
            language,
            `"${file.name}" கோப்பிலிருந்து தரவை மீட்டமைக்கவா? தற்போதைய தரவு பாதுகாப்பு காப்புநகலாக சேமிக்கப்படும்.`,
            `Restore data from "${file.name}"? Current data will be saved as a pre-restore snapshot first.`
          )
        )
      ) {
        return;
      }
      restoreFromDatabase(result.db, file.name);
    } catch {
      notify(pickText(language, 'தவறான JSON கோப்பு', 'Invalid JSON backup file'), 'danger');
    }
  };

  return (
    <div>
      <PageHeader
        title={STRINGS.settings.title[language]}
        actions={
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['rules', SlidersHorizontal, STRINGS.settings.rulesTab[language]],
                ['security', Lock, STRINGS.settings.securityTab[language]],
                ['backup', DatabaseBackup, STRINGS.settings.backupTab[language]],
                ['audit', History, STRINGS.settings.auditTab[language]],
                ['guide', BookOpen, STRINGS.settings.guideTab[language]],
              ] as Array<[SettingsTab, typeof Lock, string]>
            ).map(([id, Icon, label]) => (
              <Button
                key={id}
                size="sm"
                variant={tab === id ? 'primary' : 'secondary'}
                onClick={() => setTab(id)}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </Button>
            ))}
          </div>
        }
      />

      {tab === 'rules' && (
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="mb-4 text-base font-bold text-[var(--ink-primary)]">
              {pickText(language, 'முகமை விவரங்கள்', 'Agency Profile')}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-[var(--ink-secondary)]">
                {pickText(language, 'முகமை பெயர் (தமிழ்)', 'Agency Name (Tamil)')}
                <input
                  type="text"
                  value={db.settings.agencyNameTa}
                  onChange={(e) => updateSettings({ agencyNameTa: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--ink-secondary)]">
                Agency Name (English)
                <input
                  type="text"
                  value={db.settings.agencyNameEn}
                  onChange={(e) => updateSettings({ agencyNameEn: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--ink-secondary)]">
                {pickText(language, 'முகவரி', 'Address')}
                <input
                  type="text"
                  value={db.settings.address}
                  onChange={(e) => updateSettings({ address: e.target.value })}
                  placeholder={pickText(language, 'கடை முகவரி...', 'Shop address...')}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm font-medium text-[var(--ink-primary)]"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--ink-secondary)]">
                {pickText(language, 'தொலைபேசி எண்', 'Phone Number')}
                <input
                  type="text"
                  value={db.settings.phone}
                  onChange={(e) => updateSettings({ phone: e.target.value })}
                  placeholder={pickText(language, 'கைபேசி எண்...', 'Phone number...')}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm font-medium text-[var(--ink-primary)]"
                />
              </label>
            </div>
          </Card>

          <Card className="divide-y divide-[var(--border-ledger)] overflow-hidden">
            <div className="bg-[var(--bg-subtle)] px-5 py-3 text-sm font-bold text-[var(--ink-primary)]">
              {pickText(
                language,
                'உறுதிப்படுத்த வேண்டிய வணிக விதிகள் — அனைத்தும் மாற்றத்தக்கவை',
                'Configurable Business Rules ([CONFIRM] items & Section 9 Questions)'
              )}
            </div>

            <RuleRow
              title={pickText(language, '1. பில் சுழற்சி (Billing Cycle)', '1. Billing Cycle')}
              desc={pickText(language, 'தினசரி, வாராந்திரம் அல்லது மாதாந்திரம்?', 'Is billing daily, weekly, or monthly?')}
              badge="CONFIRM"
            >
              <select
                value={db.settings.billingCycle}
                onChange={(e) =>
                  updateSettings({ billingCycle: e.target.value as BillingCycle }, 'Updated billing cycle')
                }
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-semibold"
              >
                <option value="daily">{pickText(language, 'தினசரி', 'Daily')}</option>
                <option value="weekly">{pickText(language, 'வாராந்திரம்', 'Weekly')}</option>
                <option value="monthly">{pickText(language, 'மாதாந்திரம்', 'Monthly')}</option>
              </select>
            </RuleRow>

            <RuleRow
              title={pickText(language, '2. திருப்பக் கணக்கு விதி (Returns)', '2. How Returns Are Credited')}
              desc={pickText(
                language,
                'விற்காத பிரதிகள் பில்லில் கழிக்கப்படுமா மற்றும் இருப்பில் சேர்க்கப்படுமா?',
                'Choose whether unsold returns credit party bills and/or add back to stock.'
              )}
              badge="CONFIRM"
            >
              <div className="flex flex-wrap gap-2">
                <select
                  value={db.settings.returnMode}
                  onChange={(e) => updateSettings({ returnMode: e.target.value as ReturnMode })}
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-sm font-semibold"
                >
                  <option value="credit_and_restock">
                    {pickText(language, 'பில் கழிவு + இருப்பு சேர்ப்பு', 'Credit & Restock')}
                  </option>
                  <option value="credit_only">
                    {pickText(language, 'பில் கழிவு மட்டும்', 'Credit Bill Only')}
                  </option>
                  <option value="restock_only">
                    {pickText(language, 'இருப்பு சேர்ப்பு மட்டும்', 'Restock Only')}
                  </option>
                </select>
                <select
                  value={db.settings.returnCreditBasis}
                  onChange={(e) =>
                    updateSettings({ returnCreditBasis: e.target.value as ReturnCreditBasis })
                  }
                  className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="net_after_commission">
                    {pickText(language, 'கழிவு போக நிகர விலை', 'Net After Commission')}
                  </option>
                  <option value="gross_rate">
                    {pickText(language, 'முழு அச்சு விலை', 'Gross Cover Rate')}
                  </option>
                </select>
              </div>
            </RuleRow>

            <RuleRow
              title={pickText(language, '3. கழிவு வரம்பு (Commission Scope)', '3. Commission Scope')}
              desc={pickText(
                language,
                'ஒரு முகவருக்கு ஒரே கழிவு % ஆ, அல்லது ஒவ்வொரு நாளிதழுக்கும் தனி கழிவு % ஆ?',
                'Same commission % across publications for a party, or per-party × per-publication override?'
              )}
              badge="CONFIRM"
            >
              <select
                value={db.settings.commissionScope}
                onChange={(e) =>
                  updateSettings({ commissionScope: e.target.value as CommissionScope })
                }
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-semibold"
              >
                <option value="per_party">{pickText(language, 'முகவர் வாரியாக', 'Per Party')}</option>
                <option value="per_party_publication">
                  {pickText(language, 'முகவர் × நாளிதழ் தனித்தனி', 'Per Party × Publication')}
                </option>
              </select>
            </RuleRow>

            <RuleRow
              title={pickText(language, '4. அச்சுப்பொறி வகை (Printer)', '4. Default Printer Mode')}
              desc={pickText(language, 'A4 தாள் அல்லது 80mm தெர்மல் ரசீது.', 'Default print format for bills and reports.')}
              badge="CONFIRM"
            >
              <select
                value={db.settings.printerMode}
                onChange={(e) => updateSettings({ printerMode: e.target.value as PrinterMode })}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-semibold"
              >
                <option value="a4">A4 Laser / Inkjet</option>
                <option value="thermal80">80mm Thermal Receipt</option>
              </select>
            </RuleRow>

            <RuleRow
              title={pickText(language, '5. இலக்கு சாதனம் (Platform)', '5. Target Platform')}
              desc={pickText(language, 'இணையதளம் (PWA), Windows PC (.exe), அல்லது Android.', 'Currently built as an offline-first Website/PWA with swappable SQLite repository adapter.')}
              badge="CONFIRM"
            >
              <select
                value={db.settings.platformTarget}
                onChange={(e) => updateSettings({ platformTarget: e.target.value as PlatformTarget })}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-semibold"
              >
                <option value="web_pwa">Website / Offline PWA</option>
                <option value="windows_desktop">Windows 10/11 PC (.exe)</option>
                <option value="android">Android Phone</option>
              </select>
            </RuleRow>

            <RuleRow
              title={pickText(language, '6. வீட்டில் & தனி வீட்டு வாடிக்கையாளர்கள்', '6. Home & Individual Houses')}
              desc={pickText(language, 'வீட்டில் வழங்கலை இருப்பில் கழிக்கவும்; தனி வீடுகளுக்கு பில் போடவா?', 'Control stock inclusion for வீட்டில் and billing for individual house customers.')}
              badge="CONFIRM"
            >
              <div className="flex flex-col gap-1.5 text-xs font-semibold">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={db.settings.includeHomeInStock}
                    onChange={(e) => updateSettings({ includeHomeInStock: e.target.checked })}
                    className="accent-[var(--accent-primary)]"
                  />
                  {pickText(language, 'வீட்டில் அளவை இருப்பில் சேர்க்க', 'Include வீட்டில் in stock supply')}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={db.settings.billIndividualHouseCustomers}
                    onChange={(e) =>
                      updateSettings({ billIndividualHouseCustomers: e.target.checked })
                    }
                    className="accent-[var(--accent-primary)]"
                  />
                  {pickText(language, 'தனி வீட்டு வாடிக்கையாளர் பில்', 'Bill individual house customers')}
                </label>
              </div>
            </RuleRow>

            <RuleRow
              title={pickText(language, '7. ரொக்கப் புத்தக ஆரம்ப இருப்பு & உறுதிப்பாடு', '7. Cash Book Opening & 2nd Page')}
              desc={pickText(language, 'இரண்டாம் லெட்ஜர் பக்கத்தின் வரவு/செலவு பட்டியலை உறுதிப்படுத்தியதும் டிக் செய்யவும்.', 'Confirm second ledger page income/expense mapping & opening cash balance.')}
              badge={db.settings.cashBookSecondPageConfirmed ? 'OK' : 'CONFIRM'}
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  value={cashOpening}
                  onChange={(e) => setCashOpening(e.target.value)}
                  className="tabular-nums w-28 rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-sm font-bold"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    updateSettings({ cashBookOpeningBalancePaise: rupeesToPaise(cashOpening) })
                  }
                >
                  {STRINGS.save[language]} ({formatINR(db.settings.cashBookOpeningBalancePaise)})
                </Button>
                <label className="flex items-center gap-1.5 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={db.settings.cashBookSecondPageConfirmed}
                    onChange={(e) =>
                      updateSettings({ cashBookSecondPageConfirmed: e.target.checked })
                    }
                    className="accent-[var(--accent-primary)]"
                  />
                  {pickText(language, 'உறுதி செய்யப்பட்டது', 'Confirmed')}
                </label>
              </div>
            </RuleRow>

            <RuleRow
              title={pickText(language, '8. ஞாயிறு / சிறப்பு பதிப்பு விலைகள்', '8. Sunday / Special Edition Rates')}
              desc={pickText(language, 'விலை பட்டியல் பக்கத்தில் கிழமை வாரியான விலைகளைச் சேர்க்கலாம்.', 'Confirm whether Sunday/special editions use different rates.')}
              badge={db.settings.sundayRateConfirmed ? 'OK' : 'CONFIRM'}
            >
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={db.settings.sundayRateConfirmed}
                  onChange={(e) => updateSettings({ sundayRateConfirmed: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
                {pickText(language, 'ஞாயிறு விலை உறுதிப்படுத்தப்பட்டது', 'Sunday rate confirmed')}
              </label>
            </RuleRow>
          </Card>
        </div>
      )}

      {tab === 'security' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="mb-3 text-base font-bold text-[var(--ink-primary)]">
              {pickText(language, 'பழைய நாள் பூட்டு', 'Past Day Lock')}
            </h2>
            <div className="space-y-3 text-sm">
              <label className="flex items-center gap-2.5 font-semibold">
                <input
                  type="checkbox"
                  checked={db.settings.lockPastDays}
                  onChange={(e) => updateSettings({ lockPastDays: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent-primary)]"
                />
                {pickText(
                  language,
                  'பழைய நாட்களில் PIN இன்றி திருத்தத்தைத் தடுக்கவும்',
                  'Lock past days unless unlocked with PIN'
                )}
              </label>
              <label className="flex items-center gap-2.5 font-semibold">
                <input
                  type="checkbox"
                  checked={db.settings.pinEnabled}
                  onChange={(e) => updateSettings({ pinEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent-primary)]"
                />
                {pickText(language, 'PIN பாதுகாப்பு இயக்கு', 'Enable local PIN protection')}
              </label>
              <div className="pt-2 text-xs text-[var(--ink-muted)]">
                {pickText(
                  language,
                  'பூட்டு அடிப்படை தேதி: இன்றைய கணினி தேதி',
                  'Lock cutoff mode: System Today'
                )}
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-base font-bold text-[var(--ink-primary)]">
              {pickText(language, 'PIN எண்ணை மாற்ற', 'Change Local PIN')}
            </h2>
            <p className="mb-3 text-xs text-[var(--ink-muted)]">
              {pickText(language, 'ஆரம்ப மாதிரி PIN: 1234', 'Initial demo PIN: 1234')}
            </p>
            <form onSubmit={handlePinChange} className="space-y-3">
              <input
                type="password"
                inputMode="numeric"
                value={curPin}
                onChange={(e) => setCurPin(e.target.value.replace(/\D/g, ''))}
                placeholder={pickText(language, 'தற்போதைய PIN', 'Current PIN')}
                className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
              />
              <input
                type="password"
                inputMode="numeric"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                placeholder={pickText(language, 'புதிய PIN (4–8 இலக்கம்)', 'New PIN (4–8 digits)')}
                className="tabular-nums w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
              />
              {pinMsg && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                    pinMsg.tone === 'ok'
                      ? 'bg-[var(--accent-success-soft)] text-[var(--accent-success)]'
                      : 'bg-[var(--accent-danger-soft)] text-[var(--accent-danger)]'
                  }`}
                >
                  {pinMsg.text}
                </div>
              )}
              <Button type="submit" variant="primary">
                <ShieldCheck className="h-4 w-4" />
                {pickText(language, 'PIN புதுப்பிக்க', 'Update PIN')}
              </Button>
            </form>
          </Card>
        </div>
      )}

      {tab === 'backup' && (
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="mb-2 text-base font-bold text-[var(--ink-primary)]">
              {pickText(language, 'USB / கோப்பு காப்புநகல் & மீட்டமைப்பு', 'One-Click Backup / Restore (USB Ready)')}
            </h2>
            <p className="mb-4 text-sm text-[var(--ink-secondary)]">
              {pickText(
                language,
                'JSON கோப்பாக பதிவிறக்கி USB பென் டிரைவில் பாதுகாக்கலாம். ஆஃப்லைனிலேயே உடனே மீட்டமைக்கலாம்.',
                'Download a complete JSON backup to copy to a USB drive, or restore from any previous backup file offline.'
              )}
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Button variant="primary" onClick={() => createManualBackup(true)}>
                <Download className="h-4 w-4" />
                {pickText(language, 'காப்புநகல் பதிவிறக்கம் (JSON)', 'Download Backup (JSON)')}
              </Button>
              <Button variant="secondary" onClick={() => createManualBackup(false)}>
                <DatabaseBackup className="h-4 w-4" />
                {pickText(language, 'உள்ளூர் ஸ்னாப்ஷாட் சேமி', 'Save Local Snapshot')}
              </Button>
              <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-4 w-4" />
                {pickText(language, 'JSON கோப்பிலிருந்து மீட்டமை', 'Restore from JSON')}
              </Button>
              <Button variant={duplicateCount > 0 ? 'ochre' : 'secondary'} onClick={removeDuplicateData}>
                <Trash2 className="h-4 w-4" />
                {pickText(
                  language,
                  `நகல் தரவை நீக்கு (${duplicateCount})`,
                  `Remove Duplicates (${duplicateCount})`
                )}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (
                    window.confirm(
                      pickText(
                        language,
                        'அனைத்து முகவர்கள், வரவு, வழங்கல், திருப்பம், பில், ரொக்கப் புத்தகம் மற்றும் காப்புநகல் தரவுகளையும் நிரந்தரமாக அழிக்கவா?',
                        'Permanently clear ALL ledger entries, parties, bills, cash book entries, audit logs, and local snapshots?'
                      )
                    )
                  ) {
                    clearAllData();
                  }
                }}
              >
                <RotateCcw className="h-4 w-4" />
                {pickText(language, 'அனைத்து தரவையும் அழி', 'Clear All Ledger Data')}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleFileRestore}
              />
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3 text-sm font-bold">
              {pickText(language, 'தானியங்கி & உள்ளூர் காப்புநகல் பட்டியல்', 'Local Snapshot History')} ({backups.length})
            </div>
            <div className="divide-y divide-[var(--border-ledger)]">
              {backups.map((snap) => (
                <div key={snap.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div>
                    <div className="font-semibold">{snap.label}</div>
                    <div className="text-xs text-[var(--ink-muted)]">
                      {new Date(snap.createdAt).toLocaleString('en-IN')} • {snap.reason}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => downloadSnapshotJson(snap)}>
                      <Download className="h-3.5 w-3.5" />
                      JSON
                    </Button>
                    <Button
                      size="sm"
                      variant="ochre"
                      onClick={() => restoreFromDatabase(snap.data, snap.label)}
                    >
                      {pickText(language, 'மீட்டமை', 'Restore')}
                    </Button>
                  </div>
                </div>
              ))}
              {backups.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-[var(--ink-muted)]">
                  {STRINGS.noData[language]}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === 'audit' && (
        <Card className="overflow-hidden">
          <div className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-3 text-sm font-bold">
            {STRINGS.settings.auditTab[language]} ({db.auditLogs.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-[var(--bg-paper)] font-bold text-[var(--ink-secondary)]">
                <tr>
                  <th className="px-4 py-2 text-left">{pickText(language, 'நேரம்', 'Timestamp')}</th>
                  <th className="px-3 py-2 text-left">{pickText(language, 'திரை', 'Screen')}</th>
                  <th className="px-3 py-2 text-left">{pickText(language, 'செயல்', 'Action')}</th>
                  <th className="px-4 py-2 text-left">{pickText(language, 'விவரம்', 'Summary')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-ledger)]">
                {db.auditLogs.slice(0, 120).map((log) => (
                  <tr key={log.id}>
                    <td className="tabular-nums px-4 py-2 whitespace-nowrap text-xs text-[var(--ink-muted)]">
                      {new Date(log.timestamp).toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone="neutral">{log.screen}</Badge>
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          log.action === 'delete'
                            ? 'danger'
                            : log.action === 'create'
                            ? 'success'
                            : 'primary'
                        }
                      >
                        {log.action}
                      </Badge>
                    </td>
                    <td className="px-4 py-2">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'guide' && (
        <Card className="space-y-5 p-6 text-sm leading-relaxed text-[var(--ink-primary)]">
          <div>
            <h2 className="text-lg font-bold text-[var(--accent-primary)]">
              தமிழ் பயனர் வழிகாட்டி / Quick User Guide
            </h2>
            <p className="mt-1 text-[var(--ink-secondary)]">
              இந்த இணையதளம் முழுவதும் <strong>ஆஃப்லைனில்</strong> இயங்கும். இணையம், கிளவுட் அல்லது சர்வர் தேவையில்லை.
              பணம் முழுவதும் முழுப் பைசா (integer paise) கணக்கில் துல்லியமாகச் சேமிக்கப்படுகிறது.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <GuideStep
              n="1"
              title="காலை வரவு (Purchase)"
              body="‘வரவு’ திரையில் ஒவ்வொரு நாளிதழிலும் வந்த மொத்த பிரதிகளை உள்ளிடவும். Enter / ↓ அழுத்தி வேகமாக அடுத்த வரிக்கு செல்லலாம்."
            />
            <GuideStep
              n="2"
              title="வழங்கல் பட்டியல் (Supply Grid)"
              body="அம்புக்குறிகள் (↑ ↓ ← →) மற்றும் Enter மூலம் மவுஸ் இன்றி எல்லா முகவர்களுக்கும் வழங்கல் எண்ணிக்கையை நிரப்பவும். கீழே வரவு vs இருப்பு நேரடியாகக் காட்டும்."
            />
            <GuideStep
              n="3"
              title="திருப்பம் & வீட்டில்"
              body="விற்காமல் திரும்ப வந்த பிரதிகளை உள்ளிடவும். வீட்டில் (சொந்த விநியோகம்) அளவுகள் தானாகவே வழங்கல் பட்டியலுடன் இணைக்கப்பட்டுள்ளன."
            />
            <GuideStep
              n="4"
              title="பில், வசூல் & 80mm ரசீது"
              body="முகவர் பில் பக்கத்தில் நிகரத் தொகை, பழைய பாக்கி, வசூல், புதிய பாக்கி அனைத்தும் கணக்கிடப்படும். A4 அல்லது 80mm தெர்மல் ரசீதில் உடனே அச்சிடலாம்."
            />
            <GuideStep
              n="5"
              title="ரொக்கப் புத்தகம் & அறிக்கைகள்"
              body="வங்கி, கைக்கடன், நபர், இடம் தலைப்புகளின் கீழ் வரவு/செலவு பதிவு செய்யவும். 7 அறிக்கைகளையும் Excel (.xlsx) / PDF-இல் பதிவிறக்கலாம்."
            />
            <GuideStep
              n="6"
              title="பாதுகாப்பு & USB காப்புநகல்"
              body="தினமும் தானியங்கி காப்புநகல் சேமிக்கப்படுகிறது. ‘காப்புநகல் பதிவிறக்கம்’ அழுத்தி USB-யில் வைத்துக் கொள்ளுங்கள். பழைய நாட்களைத் திருத்த PIN (மாதிரி: 1234) தேவை."
            />
          </div>
          <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-4 text-xs">
            <strong>Keyboard Shortcuts:</strong> Alt+1..0 (திரைகள்) • Alt+L (தமிழ் / EN மாற்றம்) • Supply Grid: ↑ ↓ ← →, Enter (கீழே), Tab (வலது), Esc (ரத்து).
          </div>
        </Card>
      )}
    </div>
  );
};

const RuleRow: React.FC<{
  title: string;
  desc: string;
  badge: 'CONFIRM' | 'OK';
  children: React.ReactNode;
}> = ({ title, desc, badge, children }) => (
  <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
    <div className="max-w-lg">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-[var(--ink-primary)]">{title}</span>
        <Badge tone={badge === 'CONFIRM' ? 'ochre' : 'success'}>
          {badge === 'CONFIRM' ? 'CONFIRM' : 'Confirmed'}
        </Badge>
      </div>
      <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">{desc}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const GuideStep: React.FC<{ n: string; title: string; body: string }> = ({ n, title, body }) => (
  <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-paper)] p-4">
    <div className="flex items-center gap-2 font-bold text-[var(--ink-primary)]">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent-primary)] text-xs text-white">
        {n}
      </span>
      {title}
    </div>
    <p className="mt-1.5 text-xs text-[var(--ink-secondary)]">{body}</p>
  </div>
);
