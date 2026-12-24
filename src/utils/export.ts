import * as XLSX from 'xlsx';
import type { BackupSnapshot, LedgerDatabase, PrinterMode } from '../domain/types';

/** Download an Excel (.xlsx) workbook with one or more sheets. Runs 100% offline. */
export function exportToExcel(
  filename: string,
  sheets: Array<{ name: string; rows: Array<Array<string | number>> }>
): void {
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const safeName = sheet.name.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31) || 'Sheet1';
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
    // Estimate column widths for neat readable Tamil + numeric columns
    const colCount = Math.max(1, ...sheet.rows.map((r) => r.length));
    ws['!cols'] = Array.from({ length: colCount }, (_, c) => {
      const maxLen = Math.max(
        8,
        ...sheet.rows.map((r) => String(r[c] ?? '').length)
      );
      return { wch: Math.min(34, maxLen + 3) };
    });
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

/** Download a UTF-8 CSV file with BOM so Tamil text opens properly in Microsoft Excel. */
export function exportToCsv(filename: string, rows: Array<Array<string | number>>): void {
  const csv = rows
    .map((r) =>
      r
        .map((cell) => {
          const s = String(cell ?? '');
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(',')
    )
    .join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

/** Download a full JSON backup file suitable for copying to a USB drive. */
export function downloadJsonBackup(db: LedgerDatabase, reason = 'manual'): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const payload = {
    format: 'tn-newspaper-agency-backup-v1',
    exportedAt: new Date().toISOString(),
    reason,
    schemaVersion: db.schemaVersion,
    data: db,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerBlobDownload(blob, `newspaper-agency-backup-${stamp}.json`);
}

export function downloadSnapshotJson(snapshot: BackupSnapshot): void {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  triggerBlobDownload(blob, `newspaper-backup-${snapshot.createdAt.slice(0, 10)}.json`);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Trigger browser print dialog configured for either A4 (portrait/landscape) or 80mm thermal paper. */
export function printWithMode(mode: PrinterMode, landscape = false): void {
  const styleId = 'dynamic-print-page-style';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }

  if (mode === 'thermal80') {
    styleEl.textContent = '@page { size: 80mm auto; margin: 2mm; }';
    document.body.classList.add('print-thermal');
  } else {
    styleEl.textContent = `@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; }`;
    document.body.classList.remove('print-thermal');
  }

  const cleanup = () => {
    document.body.classList.remove('print-thermal');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
