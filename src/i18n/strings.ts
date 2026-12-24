import type { Language, WeekdayIndex } from '../domain/types';

export const WEEKDAYS_TA: Record<WeekdayIndex, string> = {
  0: 'ஞாயிறு',
  1: 'திங்கள்',
  2: 'செவ்வாய்',
  3: 'புதன்',
  4: 'வியாழன்',
  5: 'வெள்ளி',
  6: 'சனி',
};

export const WEEKDAYS_EN: Record<WeekdayIndex, string> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

export const WEEKDAYS_SHORT_TA: Record<WeekdayIndex, string> = {
  0: 'ஞா',
  1: 'தி',
  2: 'செ',
  3: 'பு',
  4: 'வி',
  5: 'வெ',
  6: 'ச',
};

export function pickText(lang: Language, ta: string, en: string): string {
  return lang === 'ta' ? ta : en;
}

export function pubLabel(
  pub: { nameTa: string; nameEn: string },
  lang: Language
): string {
  return lang === 'ta' ? pub.nameTa : pub.nameEn;
}

export function partyLabel(
  party: { nameTa: string; nameEn: string },
  lang: Language
): string {
  return lang === 'ta' ? party.nameTa : party.nameEn;
}

export function weekdayLabel(idx: WeekdayIndex, lang: Language): string {
  return lang === 'ta' ? WEEKDAYS_TA[idx] : WEEKDAYS_EN[idx];
}

export const STRINGS = {
  appShort: { ta: 'முகமை கணக்கு', en: 'Agency Ledger' },
  offlineBadge: { ta: 'ஆஃப்லைன்', en: 'Offline' },
  lockedDay: { ta: 'பழைய நாள் (பூட்டு)', en: 'Past Day (Locked)' },
  unlockedDay: { ta: 'திருத்தம் திறக்கப்பட்டது', en: 'Unlocked for Edit' },
  unlockWithPin: { ta: 'PIN போட்டு திறக்க', en: 'Unlock with PIN' },
  relock: { ta: 'பூட்டு', en: 'Lock' },
  lockApp: { ta: 'திரையை பூட்டு', en: 'Lock Screen' },
  saved: { ta: 'சேமிக்கப்பட்டது', en: 'Saved' },
  today: { ta: 'இன்று', en: 'Today' },
  ledgerDay: { ta: '01-12-2026', en: '01-12-2026' },
  prevDay: { ta: 'முந்தைய நாள்', en: 'Prev Day' },
  nextDay: { ta: 'அடுத்த நாள்', en: 'Next Day' },
  confirmBadge: { ta: 'உறுதிப்படுத்தவும்', en: 'CONFIRM' },
  sampleBadge: { ta: 'மாதிரி', en: 'Sample' },
  verifiedBadge: { ta: 'சரிபார்க்கப்பட்டது', en: 'Verified' },
  save: { ta: 'சேமி', en: 'Save' },
  cancel: { ta: 'ரத்து', en: 'Cancel' },
  add: { ta: 'சேர்க்க', en: 'Add' },
  edit: { ta: 'திருத்து', en: 'Edit' },
  delete: { ta: 'நீக்கு', en: 'Delete' },
  print: { ta: 'அச்சிடு', en: 'Print' },
  printA4: { ta: 'A4 அச்சிடு / PDF', en: 'Print A4 / PDF' },
  printThermal: { ta: '80mm ரசீது அச்சிடு', en: 'Print 80mm Thermal' },
  exportExcel: { ta: 'Excel பதிவிறக்கம்', en: 'Export Excel' },
  exportCsv: { ta: 'CSV பதிவிறக்கம்', en: 'Export CSV' },
  search: { ta: 'தேடு...', en: 'Search...' },
  total: { ta: 'மொத்தம்', en: 'Total' },
  copies: { ta: 'பிரதிகள்', en: 'Copies' },
  rate: { ta: 'விலை', en: 'Rate' },
  value: { ta: 'மதிப்பு', en: 'Value' },
  amount: { ta: 'தொகை', en: 'Amount' },
  date: { ta: 'தேதி', en: 'Date' },
  note: { ta: 'குறிப்பு', en: 'Note' },
  actions: { ta: 'செயல்கள்', en: 'Actions' },
  noData: { ta: 'தரவு இல்லை', en: 'No entries yet' },
  active: { ta: 'செயலில்', en: 'Active' },
  disabled: { ta: 'நிறுத்தப்பட்டது', en: 'Disabled' },

  nav: {
    dashboard: { ta: 'முகப்பு', en: 'Dashboard' },
    purchase: { ta: 'வரவு (கொள்முதல்)', en: 'Purchase (Received)' },
    supply: { ta: 'வழங்கல் பட்டியல்', en: 'Supply Sheet' },
    returns: { ta: 'திருப்பம் & வீட்டில்', en: 'Returns & Home' },
    stock: { ta: 'இருப்பு', en: 'Stock' },
    bills: { ta: 'பில் & வசூல்', en: 'Bills & Payments' },
    cashbook: { ta: 'ரொக்கப் புத்தகம்', en: 'Cash Book' },
    reports: { ta: 'அறிக்கைகள்', en: 'Reports' },
    masters: { ta: 'பதிப்புகள் & விலைகள்', en: 'Masters & Rates' },
    settings: { ta: 'அமைப்புகள் & பாதுகாப்பு', en: 'Settings & Backup' },
  },

  dashboard: {
    title: { ta: 'இன்றைய சுருக்கம்', en: 'Daily Overview' },
    received: { ta: 'மொத்த வரவு', en: 'Total Received' },
    supplied: { ta: 'மொத்த வழங்கல்', en: 'Total Supplied' },
    balanceCopies: { ta: 'இருப்பு பிரதிகள்', en: 'Balance Copies' },
    stockValue: { ta: 'இருப்பு மதிப்பு', en: 'Stock Value' },
    todayCollection: { ta: 'இன்றைய வசூல்', en: 'Today Collection' },
    totalOutstanding: { ta: 'மொத்த பாக்கி', en: 'Total Outstanding' },
    quickActions: { ta: 'விரைவு செயல்கள்', en: 'Quick Actions' },
    openConfirmTitle: {
      ta: 'உறுதிப்படுத்த வேண்டிய விதிகள் ([CONFIRM])',
      en: 'Pending Business Rules to Confirm ([CONFIRM])',
    },
    openConfirmDesc: {
      ta: 'லெட்ஜர் விவரங்களில் உறுதிப்படுத்தப்படாத சில அமைப்புகள் உள்ளன. அமைப்புகள் பக்கத்தில் எப்போது வேண்டுமானாலும் மாற்றலாம்.',
      en: 'Some rules from the specification are marked [CONFIRM]. Every one is configurable inside Settings.',
    },
    reviewSettings: { ta: 'அமைப்புகளில் சரிபார்க்க', en: 'Review in Settings' },
    ledgerCheckTitle: {
      ta: '01-12-2026 லெட்ஜர் சரிபார்ப்பு',
      en: '01-12-2026 Real Ledger Verification',
    },
    ledgerCheckOk: {
      ta: 'வழங்கல், வரவு, இருப்பு மதிப்பு ₹1,241 மற்றும் நீலகண்டன் பாக்கி ₹1,495 — அனைத்தும் சரியாகப் பொருந்துகின்றன!',
      en: 'Supply, received, stock value ₹1,241, and Neelakandan balance ₹1,495 all match the real ledger exactly!',
    },
    stockSnapshot: { ta: 'நாளிதழ் வாரியான இருப்பு', en: 'Publication Stock Snapshot' },
    topDues: { ta: 'பாக்கி உள்ள முகவர்கள்', en: 'Top Party Dues' },
  },

  purchase: {
    title: { ta: 'வரவு / வந்த நாளிதழ்கள்', en: 'Purchase / Paper Received' },
    subtitle: {
      ta: 'தேர்ந்தெடுத்த தேதிக்கு ஒவ்வொரு நாளிதழிலும் வந்த மொத்த பிரதிகளை உள்ளிடவும். Enter / ↓ அழுத்தி அடுத்த வரிக்கு செல்லவும்.',
      en: 'Enter total copies received per publication for the selected date. Use Enter / ↓ to move down.',
    },
    copyPrev: { ta: 'முந்தைய நாள் நகலெடு', en: 'Copy from Previous Day' },
    yesterday: { ta: 'முந்தைய', en: 'Previous' },
    diff: { ta: 'வித்தியாசம்', en: 'Diff' },
    suppliedNow: { ta: 'வழங்கப்பட்டது', en: 'Supplied' },
    balanceNow: { ta: 'மீதி இருப்பு', en: 'Balance' },
    totalValue: { ta: 'மொத்த வரவு மதிப்பு', en: 'Total Purchase Value' },
  },

  supply: {
    title: { ta: 'வழங்கல் பட்டியல் (லெட்ஜர் கிரிட்)', en: 'Supply Sheet (Ledger Grid)' },
    subtitle: {
      ta: 'அம்புக்குறிகள் (↑ ↓ ← →), Enter மற்றும் Tab மூலம் மவுஸ் இன்றி வேகமாக உள்ளிடவும்.',
      en: 'Navigate fast without a mouse using Arrow keys (↑ ↓ ← →), Enter, and Tab.',
    },
    prefillPrev: { ta: 'முந்தைய நாள் நிரப்பு', en: 'Prefill from Yesterday' },
    prefillDefault: { ta: 'இயல்புநிலை நிரப்பு', en: 'Prefill from Defaults' },
    clearDay: { ta: 'அன்றையதை அழி', en: 'Clear Day' },
    partyCol: { ta: 'முகவர் / வழி', en: 'Party / Line' },
    rowTotal: { ta: 'வரி மொத்தம்', en: 'Row Total' },
    receivedRow: { ta: 'வரவு (Received)', en: 'Received' },
    suppliedRow: { ta: 'வழங்கல் மொத்தம்', en: 'Supply Total' },
    returnsRow: { ta: 'திருப்பம் (+)', en: 'Returns (+)' },
    balanceRow: { ta: 'இருப்பு (Balance)', en: 'Balance' },
    homeTag: { ta: 'வீட்டில்', en: 'Home' },
    hideInactiveZero: { ta: 'எல்லா நாளிதழ்கள்', en: 'All Pubs' },
    keyboardHint: {
      ta: 'விசைப்பலகை: ↑↓←→ நகர்வு • Enter கீழே • Tab வலது • Esc ரத்து',
      en: 'Keys: ↑↓←→ Move • Enter Down • Tab Right • Esc Blur',
    },
  },

  returns: {
    title: { ta: 'திருப்பம் & வீட்டில் விநியோகம்', en: 'Returns & Home Distribution' },
    returnsTab: { ta: 'விற்காத திருப்பம் (Returns)', en: 'Unsold Returns' },
    homeTab: { ta: 'வீட்டில் / சொந்த விநியோகம்', en: 'Home / Own Distribution' },
    modeLabel: { ta: 'தற்போதைய திருப்ப விதி:', en: 'Current return rule:' },
    homeInfo: {
      ta: 'வீட்டில் (சொந்த விநியோகம்) அளவுகள் வழங்கல் பட்டியலுடன் தானாக இணைக்கப்பட்டுள்ளன — இருமுறை கணக்கிடப்படாது.',
      en: 'Home / own distribution quantities stay synced with the Supply Sheet so stock is never double-counted.',
    },
  },

  stock: {
    title: { ta: 'இருப்பு கணக்கு (Stock)', en: 'Stock Reconciliation' },
    formula: {
      ta: 'சூத்திரம்: இருப்பு = வரவு − வழங்கல் + திருப்பம்  |  மதிப்பு = இருப்பு × விலை',
      en: 'Formula: Balance = Received − Supplied + Returns  |  Value = Balance × Rate',
    },
    received: { ta: 'வரவு', en: 'Received' },
    supplied: { ta: 'வழங்கல்', en: 'Supplied' },
    returns: { ta: 'திருப்பம்', en: 'Returns' },
    balance: { ta: 'இருப்பு', en: 'Balance' },
    salesVal: { ta: 'விற்பனை மதிப்பு', en: 'Sales Value' },
    mismatchAlert: {
      ta: 'கவனம்: சில நாளிதழ்களில் வழங்கல் அளவு வரவை விட அதிகம் உள்ளது (எதிர்மறை இருப்பு)!',
      en: 'Warning: Some publications have supplied copies exceeding received (negative balance)!',
    },
  },

  bills: {
    title: { ta: 'முகவர் பில் & வசூல்', en: 'Party Bill & Payments' },
    selectParty: { ta: 'முகவரைத் தேர்ந்தெடுக்கவும்', en: 'Select Party' },
    gross: { ta: 'மொத்த விற்பனை (Qty × விலை)', en: 'Gross Sales (Qty × Rate)' },
    commission: { ta: 'கழிவு (Commission)', en: 'Commission' },
    returnCredit: { ta: 'திருப்ப வரவு', en: 'Return Credit' },
    netBill: { ta: 'நிகர பில் (Net)', en: 'Net Bill' },
    oldBalance: { ta: 'பழைய பாக்கி', en: 'Previous Balance' },
    totalDue: { ta: 'மொத்த பாக்கி', en: 'Total Due' },
    paidToday: { ta: 'பெற்ற தொகை (வசூல்)', en: 'Payment Received' },
    newBalance: { ta: 'புதிய பாக்கி', en: 'New Balance (பாக்கி)' },
    recordPayment: { ta: 'வசூல் பதிவு செய்க', en: 'Record Payment' },
    paymentMode: { ta: 'வகை', en: 'Mode' },
    cash: { ta: 'ரொக்கம்', en: 'Cash' },
    upi: { ta: 'UPI', en: 'UPI' },
    bank: { ta: 'வங்கி', en: 'Bank' },
    cheque: { ta: 'காசோலை', en: 'Cheque' },
    billPreviewA4: { ta: 'A4 பில்', en: 'A4 Bill' },
    billPreviewThermal: { ta: '80mm ரசீது', en: '80mm Receipt' },
    allParties: { ta: 'அனைத்து முகவர்கள்', en: 'All Parties Summary' },
    receiptTitle: { ta: 'நாளிதழ் பில்', en: 'Newspaper Bill' },
  },

  cashbook: {
    title: { ta: 'ரொக்கப் புத்தகம் (Cash Book)', en: 'Cash Book' },
    income: { ta: 'வரவு (Income)', en: 'Income' },
    expense: { ta: 'செலவு (Expense)', en: 'Expense' },
    openingCash: { ta: 'ஆரம்ப ரொக்கம்', en: 'Opening Cash' },
    closingCash: { ta: 'இருப்பு ரொக்கம்', en: 'Closing Cash' },
    head: { ta: 'தலைப்பு', en: 'Head' },
    description: { ta: 'விவரம்', en: 'Description' },
    addEntry: { ta: 'பதிவு சேர்க்க', en: 'Add Entry' },
    addHead: { ta: 'புதிய தலைப்பு', en: 'New Head' },
    fromDate: { ta: 'முதல்', en: 'From' },
    toDate: { ta: 'வரை', en: 'To' },
    allHeads: { ta: 'எல்லா தலைப்புகள்', en: 'All Heads' },
    confirmBanner: {
      ta: 'இரண்டாம் லெட்ஜர் பக்கத்தில் எது வரவு, எது செலவு என்பதை உறுதிப்படுத்தவும் (பிரிவு 9). தலைப்புகளை விருப்பம் போல் திருத்தலாம்.',
      en: 'Please confirm which list on the second ledger page is income vs expense (Section 9). Heads are fully customizable.',
    },
  },

  reports: {
    title: { ta: 'அறிக்கைகள் & அச்சிடல்', en: 'Reports & Print' },
    daily_supply: { ta: 'தினசரி வழங்கல் பட்டியல்', en: 'Daily Supply Sheet' },
    purchase_vs_supply: { ta: 'வரவு vs வழங்கல்', en: 'Purchase vs Supply' },
    party_statement: { ta: 'கட்சி கணக்கு அறிக்கை', en: 'Party Statement' },
    monthly_bill: { ta: 'மாதாந்திர பில்', en: 'Monthly Bill' },
    outstanding_list: { ta: 'பாக்கிப் பட்டியல்', en: 'Outstanding List' },
    publication_sales: { ta: 'நாளிதழ் வாரியான விற்பனை', en: 'Publication-wise Sales' },
    cash_book: { ta: 'ரொக்கப் புத்தகம் அறிக்கை', en: 'Cash Book Report' },
  },

  masters: {
    title: { ta: 'பதிப்புகள், விலைகள் & முகவர்கள்', en: 'Publications, Rates & Parties' },
    publicationsTab: { ta: 'நாளிதழ்கள்', en: 'Publications' },
    ratesTab: { ta: 'விலை பட்டியல்', en: 'Rates & Overrides' },
    partiesTab: { ta: 'முகவர்கள் / வழிகள்', en: 'Parties / Lines' },
  },

  settings: {
    title: { ta: 'அமைப்புகள், பாதுகாப்பு & காப்புநகல்', en: 'Settings, Security & Backup' },
    rulesTab: { ta: 'வணிக விதிகள் ([CONFIRM])', en: 'Business Rules ([CONFIRM])' },
    securityTab: { ta: 'PIN & நாள் பூட்டு', en: 'PIN & Day Lock' },
    backupTab: { ta: 'காப்புநகல் / மீட்டமைப்பு', en: 'Backup & Restore' },
    auditTab: { ta: 'மாற்ற பதிவு (Audit Log)', en: 'Audit Log' },
    guideTab: { ta: 'தமிழ் வழிகாட்டி', en: 'User Guide' },
  },
} as const;
