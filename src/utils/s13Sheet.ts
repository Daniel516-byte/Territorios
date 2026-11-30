import type { S13Record, S13SheetRow } from '../types';
import { escapeHtml, formatS13Date } from './s13Dates';

export const S13_TERRITORY_ROW_COUNT = 20;
export const S13_ACTIVE_SECTOR_IDS = [0, 1, 2, 3, 4, 5, 6] as const;
export const S13_ASSIGNMENT_SLOT_COUNT = 4;
export const S13_YEAR_COLUMN_WIDTHS = [132, 74];
export const S13_TABLE_COLUMN_WIDTHS = [47, 85, 71, 71, 71, 71, 71, 71, 71, 71];

function emptyRow(): S13SheetRow {
  return {
    lastCompleted: '',
    assignedTo1: '',
    assignedDate1: '',
    completedDate1: '',
    assignedTo2: '',
    assignedDate2: '',
    completedDate2: '',
    assignedTo3: '',
    assignedDate3: '',
    completedDate3: '',
    assignedTo4: '',
    assignedDate4: '',
    completedDate4: '',
  };
}

export function createEmptyS13SheetRow(): S13SheetRow {
  return emptyRow();
}

export function createEmptyS13SheetRows(count = S13_TERRITORY_ROW_COUNT): S13SheetRow[] {
  return Array.from({ length: count }, () => emptyRow());
}

export function normalizeS13SheetRows(rows: unknown, count = S13_TERRITORY_ROW_COUNT): S13SheetRow[] {
  const source = Array.isArray(rows) ? rows : [];
  return Array.from({ length: count }, (_, idx) => ({
    ...emptyRow(),
    ...(source[idx] && typeof source[idx] === 'object' ? source[idx] as Partial<S13SheetRow> : {}),
  }));
}

export function applyS13AutoDates(rows: S13SheetRow[], records: Record<string, S13Record>): S13SheetRow[] {
  return rows.map((row, idx) => {
    const sectorId = S13_ACTIVE_SECTOR_IDS[idx];
    if (sectorId === undefined) return row;

    const record = records[String(sectorId)] || records[sectorId as unknown as keyof typeof records];
    if (!record) return row;

    const firstCompleted = formatS13Date(record.firstCompletedAt || record.startDate || '');
    const lastCompleted = formatS13Date(record.lastCompletedAt || record.endDate || record.lastCompletedDate || '');

    return {
      ...row,
      lastCompleted: lastCompleted || row.lastCompleted,
      assignedDate1: firstCompleted || row.assignedDate1,
      completedDate1: lastCompleted || row.completedDate1,
    };
  });
}

function renderSlotName(row: S13SheetRow, slot: 1 | 2 | 3 | 4): string {
  return escapeHtml(row[`assignedTo${slot}` as const]);
}

function renderSlotDate(row: S13SheetRow, slot: 1 | 2 | 3 | 4, kind: 'assignedDate' | 'completedDate'): string {
  return escapeHtml(formatS13Date(row[`${kind}${slot}` as const]));
}

function renderBodyRowHtml(row: S13SheetRow, idx: number): string {
  const numberText = String(idx + 1);
  return `
      <tr>
        <td class="sheet-number" rowspan="2">${numberText}</td>
        <td class="sheet-last" rowspan="2">${escapeHtml(formatS13Date(row.lastCompleted))}</td>
        <td class="sheet-name" colspan="2">${renderSlotName(row, 1)}</td>
        <td class="sheet-name" colspan="2">${renderSlotName(row, 2)}</td>
        <td class="sheet-name" colspan="2">${renderSlotName(row, 3)}</td>
        <td class="sheet-name" colspan="2">${renderSlotName(row, 4)}</td>
      </tr>
      <tr>
        <td class="sheet-date">${renderSlotDate(row, 1, 'assignedDate')}</td>
        <td class="sheet-date">${renderSlotDate(row, 1, 'completedDate')}</td>
        <td class="sheet-date">${renderSlotDate(row, 2, 'assignedDate')}</td>
        <td class="sheet-date">${renderSlotDate(row, 2, 'completedDate')}</td>
        <td class="sheet-date">${renderSlotDate(row, 3, 'assignedDate')}</td>
        <td class="sheet-date">${renderSlotDate(row, 3, 'completedDate')}</td>
        <td class="sheet-date">${renderSlotDate(row, 4, 'assignedDate')}</td>
        <td class="sheet-date">${renderSlotDate(row, 4, 'completedDate')}</td>
      </tr>`;
}

function colgroupHtml(widths: number[]): string {
  return widths.map(width => `<col style="width:${width}px" />`).join('');
}

export function buildS13DownloadHtml(year: string, rows: S13SheetRow[]): string {
  const safeYear = year || new Date().getFullYear().toString();
  const normalizedRows = normalizeS13SheetRows(rows, S13_TERRITORY_ROW_COUNT);
  const bodyRows = normalizedRows.map((row, idx) => renderBodyRowHtml(row, idx)).join('\n');

  return `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>S-13 ${safeYear}</title>
    <style>
      @page { size: letter; margin: 0.75in; }
      :root {
        --line: #000000;
        --fill: #d9d9d9;
        --text: #404040;
      }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: var(--text);
        font-family: Arial, Helvetica, sans-serif;
      }
      body {
        padding: 24px;
      }
      .sheet {
        max-width: 720px;
        margin: 0 auto;
      }
      .title {
        margin: 0 0 12px 0;
        text-align: center;
        font-size: 14pt;
        font-weight: 700;
        color: var(--text);
      }
      .year-table {
        width: 206px;
        border-collapse: collapse;
        table-layout: fixed;
        margin-bottom: 12px;
      }
      .year-table td {
        border: 1px solid var(--line);
        padding: 4px 6px;
        font-size: 10pt;
        color: var(--text);
        vertical-align: middle;
      }
      .year-label {
        width: 132px;
        font-weight: 700;
      }
      .year-value {
        width: 74px;
      }
      .grid-wrap {
        overflow: hidden;
      }
      .sheet-table {
        width: 100%;
        border-collapse: collapse;
        table-layout: fixed;
      }
      .sheet-table th,
      .sheet-table td {
        border: 1px solid var(--line);
        padding: 4px 4px;
        text-align: center;
        vertical-align: middle;
        font-size: 9pt;
        color: var(--text);
        background: #ffffff;
        word-break: break-word;
      }
      .sheet-table thead th {
        background: var(--fill);
        font-weight: 700;
      }
      .sheet-table thead tr:first-child th {
        font-size: 9.5pt;
        padding-top: 6px;
        padding-bottom: 6px;
      }
      .sheet-table thead tr:nth-child(2) th {
        font-size: 8.5pt;
        line-height: 1.15;
      }
      .sheet-number,
      .sheet-last {
        background: var(--fill);
        font-weight: 700;
      }
      .sheet-number {
        width: 47px;
      }
      .sheet-last {
        width: 85px;
      }
      .sheet-name {
        height: 28px;
      }
      .sheet-date {
        height: 24px;
        font-size: 8.5pt;
      }
      .note {
        margin-top: 10px;
        font-size: 8pt;
        color: var(--text);
      }
      .note strong {
        font-weight: 700;
      }
    </style>
  </head>
  <body>
    <div class="sheet">
      <h1 class="title">REGISTRO DE ASIGNACIÓN DE TERRITORIO</h1>
      <table class="year-table" aria-label="Año de servicio">
        <colgroup>${colgroupHtml(S13_YEAR_COLUMN_WIDTHS)}</colgroup>
        <tr>
          <td class="year-label">Año de servicio:</td>
          <td class="year-value">${escapeHtml(safeYear)}</td>
        </tr>
      </table>
      <div class="grid-wrap">
        <table class="sheet-table" aria-label="Registro S-13">
          <colgroup>${colgroupHtml(S13_TABLE_COLUMN_WIDTHS)}</colgroup>
          <thead>
            <tr>
              <th>Núm. de terr.</th>
              <th>Última fecha en que se completó*</th>
              <th colspan="2">Asignado a</th>
              <th colspan="2">Asignado a</th>
              <th colspan="2">Asignado a</th>
              <th colspan="2">Asignado a</th>
            </tr>
            <tr>
              <th>Núm. de terr.</th>
              <th>Última fecha en que se completó*</th>
              <th>Fecha en que se asignó</th>
              <th>Fecha en que se completó</th>
              <th>Fecha en que se asignó</th>
              <th>Fecha en que se completó</th>
              <th>Fecha en que se asignó</th>
              <th>Fecha en que se completó</th>
              <th>Fecha en que se asignó</th>
              <th>Fecha en que se completó</th>
            </tr>
          </thead>
          <tbody>
            ${bodyRows}
          </tbody>
        </table>
      </div>
      <p class="note"><strong>*</strong>Cuando comience una nueva página, anote en esta columna la última fecha en que los territorios se completaron.</p>
    </div>
  </body>
</html>`;
}



