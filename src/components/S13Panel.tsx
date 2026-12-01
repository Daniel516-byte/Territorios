import { Fragment, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { CheckCircle2, Clock3, Download, FileText, PencilLine, X } from 'lucide-react';
import type { AppState } from '../hooks/useAppState';
import type { S13SheetRow } from '../types';
import {
  applyS13AutoDates,
  buildS13DownloadHtml,
  createEmptyS13SheetRows,
  normalizeS13SheetRows,
  S13_ACTIVE_SECTOR_IDS,
  S13_TABLE_COLUMN_WIDTHS,
  S13_TERRITORY_ROW_COUNT,
  S13_YEAR_COLUMN_WIDTHS,
} from '../utils/s13Sheet';
import { saveS13Data } from '../services/s13Service';


interface S13PanelProps {
  state: AppState;
  onUpdate: (patch: Partial<AppState>) => void;
  reportsEnabled: boolean;
}


export default function S13Panel({ state, onUpdate, reportsEnabled }: S13PanelProps) {
  const [isCompact, setIsCompact] = useState(() => typeof window !== 'undefined' ? window.innerWidth < 980 : false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const queueCloudSave = (patch: { s13SheetYear?: string; s13SheetRows?: S13SheetRow[] }) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { void saveS13Data(patch); }, 650);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => setIsCompact(window.innerWidth < 980);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hasSharedRows = Boolean(state.s13SheetYear) || state.s13SheetRows.some(row => Object.values(row).some(Boolean));
    if (hasSharedRows) return;
    const loaded = window.localStorage.getItem('s13_sheet_state');
    if (!loaded) return;
    try {
      const parsed = JSON.parse(loaded) as { year?: string; rows?: unknown };
      onUpdate({
        s13SheetYear: parsed.year || '',
        s13SheetRows: normalizeS13SheetRows(parsed.rows, S13_TERRITORY_ROW_COUNT),
      });
    } catch {
      onUpdate({ s13SheetRows: createEmptyS13SheetRows() });
    }
  }, [onUpdate]);

  const displayRows = applyS13AutoDates(state.s13SheetRows, state.s13Records);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('s13_sheet_state', JSON.stringify({ year: state.s13SheetYear, rows: state.s13SheetRows }));
  }, [state.s13SheetRows, state.s13SheetYear]);

  useEffect(() => () => { if (saveTimer.current) clearTimeout(saveTimer.current); }, []);

  useEffect(() => {
    const changed = displayRows.some((row, idx) => {
      const current = state.s13SheetRows[idx];
      return !current || Object.entries(row).some(([key, value]) => (current as S13SheetRow)[key as keyof S13SheetRow] !== value);
    });

    if (changed) {
      onUpdate({ s13SheetRows: displayRows });
    }
  }, [displayRows, onUpdate, state.s13SheetRows]);

  const total = state.subCount || 503;
  const completed = state.s13CompletedSubIds.size;
  const pending = Math.max(0, total - completed);
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

  const updateSheetCell = (rowIndex: number, field: keyof S13SheetRow, value: string) => {
    const nextRows = state.s13SheetRows.map((row, idx) => (idx === rowIndex ? { ...row, [field]: value } : row));
    onUpdate({ s13SheetRows: nextRows });
    queueCloudSave({ s13SheetRows: nextRows });
  };

  const handleDownloadSheet = () => {
    const html = buildS13DownloadHtml(state.s13SheetYear, displayRows);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `S13-Registo-${state.s13SheetYear || new Date().getFullYear()}.html`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const handleResetMap = () => {
    window._resetMapView?.();
  };

  if (!state.s13PanelOpen) return null;

  const rootWidth = isCompact ? 'calc(100vw - 8px)' : 'min(1260px, calc(100vw - 24px))';
  const rootHeight = isCompact ? 'calc(100vh - 8px)' : 'calc(100vh - 24px)';
  const paperScale = isCompact ? 0.98 : 1;
  const paperWidth = 'min(746px, 100%)';

  return (
    <div style={overlayStyle}>
      <div style={{ ...panelStyle, width: rootWidth, height: rootHeight }}>
        <header style={toolbarStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div style={iconWrapStyle}>
              <FileText size={20} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#fff', lineHeight: 1.1 }}>Registro S-13</div>
              <div style={{ fontSize: 12, color: '#A1A1AA', marginTop: 2 }}>Plantilla oficial sincronizada en Firebase</div>
            </div>
          </div>
          <div style={statsRowStyle}>
            <span style={statPillStyle}>{S13_ACTIVE_SECTOR_IDS.length} activos</span>
            <span style={statPillStyle}>{S13_TERRITORY_ROW_COUNT} espacios</span>
            <span style={statPillStyle}>{percent}%</span>
            <button onClick={handleResetMap} style={secondaryButtonStyle}>
              Reiniciar mapa
            </button>
            <button onClick={() => {
              if (!state.isS13EditMode) {
                if (window.prompt("Ingrese la contraseña para activar el modo de edición:") === "CafeCaliente#45") {
                  onUpdate({ isS13EditMode: true });
                } else {
                  alert("Contraseña incorrecta.");
                }
              } else {
                onUpdate({ isS13EditMode: false });
              }
            }} style={state.isS13EditMode ? primaryButtonActiveStyle : primaryButtonStyle}>
              <PencilLine size={16} />
              {state.isS13EditMode ? 'Salir de edición' : 'Modo edición'}
            </button>
            {reportsEnabled && <button onClick={handleDownloadSheet} style={downloadButtonStyle}>
              <Download size={16} />
              Descargar S-13
            </button>}
            <button onClick={() => onUpdate({ s13PanelOpen: false })} style={closeButtonStyle} aria-label="Cerrar S-13">
              <X size={18} />
            </button>
          </div>
        </header>

        <section style={progressCardStyle}>
          <div style={progressMetaStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle2 size={16} />
              <span>{completed} completados</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clock3 size={16} />
              <span>{pending} pendientes</span>
            </div>
          </div>
          <div style={progressTrackStyle}>
            <div style={{ ...progressFillStyle, width: `${percent}%` }} />
          </div>
        </section>

        <div style={{ ...paperShellStyle, width: paperWidth, transform: `scale(${paperScale})` }}>
          <div style={paperInnerStyle}>
            <h1 style={titleStyle}>REGISTRO DE ASIGNACIÓN DE TERRITORIO</h1>

            <table style={yearTableStyle} aria-label="Año de servicio">
              <colgroup>
                <col style={{ width: `${S13_YEAR_COLUMN_WIDTHS[0]}px` }} />
                <col style={{ width: `${S13_YEAR_COLUMN_WIDTHS[1]}px` }} />
              </colgroup>
              <tbody>
                <tr>
                  <td style={yearLabelStyle}>Año de servicio:</td>
                  <td style={yearValueStyle}>
                    <input
                      value={state.s13SheetYear}
                      onChange={(e) => { const year = e.target.value; onUpdate({ s13SheetYear: year }); queueCloudSave({ s13SheetYear: year }); }}
                      placeholder="2026"
                      readOnly={!state.isS13EditMode}
                      style={sheetInputStyle(state.isS13EditMode, false)}
                    />
                  </td>
                </tr>
              </tbody>
            </table>

            <div style={tableWrapStyle}>
              <table style={sheetTableStyle}>
                <colgroup>
                  {S13_TABLE_COLUMN_WIDTHS.map((width, idx) => (
                    <col key={idx} style={{ width: `${width}px` }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    <th style={headerCellStyle}>Núm. de terr.</th>
                    <th style={headerCellStyle}>Última fecha en que se completó*</th>
                    <th colSpan={2} style={headerCellStyle}>Asignado a</th>
                    <th colSpan={2} style={headerCellStyle}>Asignado a</th>
                    <th colSpan={2} style={headerCellStyle}>Asignado a</th>
                    <th colSpan={2} style={headerCellStyle}>Asignado a</th>
                  </tr>
                  <tr>
                    <th style={subHeaderCellStyle}>Núm. de terr.</th>
                    <th style={subHeaderCellStyle}>Última fecha en que se completó*</th>
                    <th style={subHeaderCellStyle}>Fecha en que se asignó</th>
                    <th style={subHeaderCellStyle}>Fecha en que se completó</th>
                    <th style={subHeaderCellStyle}>Fecha en que se asignó</th>
                    <th style={subHeaderCellStyle}>Fecha en que se completó</th>
                    <th style={subHeaderCellStyle}>Fecha en que se asignó</th>
                    <th style={subHeaderCellStyle}>Fecha en que se completó</th>
                    <th style={subHeaderCellStyle}>Fecha en que se asignó</th>
                    <th style={subHeaderCellStyle}>Fecha en que se completó</th>
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((row, idx) => {
                    const activeSectorId = S13_ACTIVE_SECTOR_IDS[idx];
                    const isAutoRow = activeSectorId !== undefined;
                    const autoLastCompleted = isAutoRow && Boolean(row.lastCompleted);
                    const autoFirstDate = isAutoRow && Boolean(row.assignedDate1);
                    const autoCompletedDate = isAutoRow && Boolean(row.completedDate1);

                    return (
                      <Fragment key={idx}>
                        <tr key={`top-${idx}`}>
                          <td style={numberCellStyle()} rowSpan={2}>{idx + 1}</td>
                          <td style={numberCellStyle()} rowSpan={2}>
                            <input
                              value={row.lastCompleted}
                              onChange={(e) => updateSheetCell(idx, 'lastCompleted', e.target.value)}
                              placeholder="dd/mm/aaaa"
                              readOnly={!state.isS13EditMode || autoLastCompleted}
                              style={sheetInputStyle(state.isS13EditMode && !autoLastCompleted, autoLastCompleted)}
                            />
                          </td>
                          <td style={bodyNameCellStyle()} colSpan={2}>
                            <input
                              value={row.assignedTo1}
                              onChange={(e) => updateSheetCell(idx, 'assignedTo1', e.target.value)}
                              placeholder={state.isS13EditMode ? 'Asignado a' : ''}
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                          <td style={bodyNameCellStyle()} colSpan={2}>
                            <input
                              value={row.assignedTo2}
                              onChange={(e) => updateSheetCell(idx, 'assignedTo2', e.target.value)}
                              placeholder={state.isS13EditMode ? 'Asignado a' : ''}
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                          <td style={bodyNameCellStyle()} colSpan={2}>
                            <input
                              value={row.assignedTo3}
                              onChange={(e) => updateSheetCell(idx, 'assignedTo3', e.target.value)}
                              placeholder={state.isS13EditMode ? 'Asignado a' : ''}
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                          <td style={bodyNameCellStyle()} colSpan={2}>
                            <input
                              value={row.assignedTo4}
                              onChange={(e) => updateSheetCell(idx, 'assignedTo4', e.target.value)}
                              placeholder={state.isS13EditMode ? 'Asignado a' : ''}
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                        </tr>
                        <tr key={`bottom-${idx}`}>
                          <td style={bodyDateCellStyle()}>
                            <input
                              value={row.assignedDate1}
                              onChange={(e) => updateSheetCell(idx, 'assignedDate1', e.target.value)}
                              placeholder="dd/mm/aaaa"
                              readOnly={!state.isS13EditMode || autoFirstDate}
                              style={sheetInputStyle(state.isS13EditMode && !autoFirstDate, autoFirstDate)}
                            />
                          </td>
                          <td style={bodyDateCellStyle()}>
                            <input
                              value={row.completedDate1}
                              onChange={(e) => updateSheetCell(idx, 'completedDate1', e.target.value)}
                              placeholder="dd/mm/aaaa"
                              readOnly={!state.isS13EditMode || autoCompletedDate}
                              style={sheetInputStyle(state.isS13EditMode && !autoCompletedDate, autoCompletedDate)}
                            />
                          </td>
                          <td style={bodyDateCellStyle()}>
                            <input
                              value={row.assignedDate2}
                              onChange={(e) => updateSheetCell(idx, 'assignedDate2', e.target.value)}
                              placeholder="dd/mm/aaaa"
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                          <td style={bodyDateCellStyle()}>
                            <input
                              value={row.completedDate2}
                              onChange={(e) => updateSheetCell(idx, 'completedDate2', e.target.value)}
                              placeholder="dd/mm/aaaa"
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                          <td style={bodyDateCellStyle()}>
                            <input
                              value={row.assignedDate3}
                              onChange={(e) => updateSheetCell(idx, 'assignedDate3', e.target.value)}
                              placeholder="dd/mm/aaaa"
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                          <td style={bodyDateCellStyle()}>
                            <input
                              value={row.completedDate3}
                              onChange={(e) => updateSheetCell(idx, 'completedDate3', e.target.value)}
                              placeholder="dd/mm/aaaa"
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                          <td style={bodyDateCellStyle()}>
                            <input
                              value={row.assignedDate4}
                              onChange={(e) => updateSheetCell(idx, 'assignedDate4', e.target.value)}
                              placeholder="dd/mm/aaaa"
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                          <td style={bodyDateCellStyle()}>
                            <input
                              value={row.completedDate4}
                              onChange={(e) => updateSheetCell(idx, 'completedDate4', e.target.value)}
                              placeholder="dd/mm/aaaa"
                              readOnly={!state.isS13EditMode}
                              style={sheetInputStyle(state.isS13EditMode, false)}
                            />
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p style={noteStyle}><strong>*</strong>Cuando comience una nueva página, anote en esta columna la última fecha en que los Territorios se completaron.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function sheetInputStyle(editable: boolean, autoFilled: boolean) {
  return {
    width: '100%',
    border: 'none',
    outline: 'none',
    background: 'transparent',
    color: autoFilled ? '#1f2937' : '#404040',
    textAlign: 'center' as const,
    fontFamily: 'Arial, Helvetica, sans-serif',
    fontSize: 12,
    fontWeight: autoFilled ? 700 : 400,
    cursor: editable ? 'text' : 'default',
    caretColor: editable ? '#111827' : 'transparent',
    padding: 0,
  };
}

function numberCellStyle() {
  return {
    background: '#d9d9d9',
    color: '#404040',
    fontFamily: 'Arial, Helvetica, sans-serif',
    fontSize: 12,
    fontWeight: 700,
    textAlign: 'center' as const,
    verticalAlign: 'middle' as const,
    border: '1px solid #000',
    padding: '4px 4px',
  };
}

function bodyNameCellStyle() {
  return {
    background: '#ffffff',
    border: '1px solid #000',
    padding: '2px 4px',
    verticalAlign: 'middle' as const,
    height: 30,
  };
}

function bodyDateCellStyle() {
  return {
    background: '#ffffff',
    border: '1px solid #000',
    padding: '2px 4px',
    verticalAlign: 'middle' as const,
    height: 28,
  };
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 120,
  background: 'rgba(10, 10, 10, 0.72)',
  backdropFilter: 'blur(10px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 8,
  pointerEvents: 'all',
};

const panelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
  minHeight: 0,
};

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
};

const iconWrapStyle: CSSProperties = {
  width: 42,
  height: 42,
  borderRadius: 999,
  background: '#fff',
  color: '#000',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

const statsRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
};

const statPillStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 999,
  border: '1px solid rgba(255,255,255,0.12)',
  background: 'rgba(255,255,255,0.08)',
  color: '#fff',
  padding: '8px 12px',
  fontSize: 12,
  fontWeight: 700,
};

const secondaryButtonStyle: CSSProperties = {
  border: '1px solid rgba(255,255,255,0.14)',
  background: 'rgba(255,255,255,0.08)',
  color: '#fff',
  borderRadius: 999,
  padding: '9px 14px',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
};

const primaryButtonStyle: CSSProperties = {
  border: '1px solid rgba(255,255,255,0.14)',
  background: '#fff',
  color: '#111827',
  borderRadius: 999,
  padding: '9px 14px',
  fontSize: 12,
  fontWeight: 800,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
};

const primaryButtonActiveStyle: CSSProperties = {
  ...primaryButtonStyle,
  background: '#dbeafe',
};

const downloadButtonStyle: CSSProperties = {
  border: '1px solid rgba(59,130,246,0.45)',
  background: '#1d4ed8',
  color: '#fff',
  borderRadius: 999,
  padding: '9px 14px',
  fontSize: 12,
  fontWeight: 800,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
};

const closeButtonStyle: CSSProperties = {
  width: 36,
  height: 36,
  borderRadius: 999,
  border: '1px solid rgba(255,255,255,0.14)',
  background: 'rgba(255,255,255,0.08)',
  color: '#fff',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const progressCardStyle: CSSProperties = {
  borderRadius: 18,
  padding: '12px 14px',
  background: 'rgba(255,255,255,0.08)',
  border: '1px solid rgba(255,255,255,0.08)',
  color: '#fff',
  display: 'grid',
  gap: 10,
};

const progressMetaStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
  fontSize: 13,
  fontWeight: 700,
};

const progressTrackStyle: CSSProperties = {
  width: '100%',
  height: 10,
  borderRadius: 999,
  overflow: 'hidden',
  background: 'rgba(255,255,255,0.14)',
};

const progressFillStyle: CSSProperties = {
  height: '100%',
  background: '#fff',
  borderRadius: 999,
  transition: 'width 0.22s ease',
};

const paperShellStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  margin: '0 auto',
  borderRadius: 20,
  background: '#ffffff',
  border: '1px solid rgba(255,255,255,0.18)',
  boxShadow: '0 22px 70px rgba(0,0,0,0.38)',
  overflow: 'hidden',
};

const paperInnerStyle: CSSProperties = {
  width: '100%',
  height: '100%',
  overflow: 'auto',
  padding: 20,
  boxSizing: 'border-box',
  color: '#404040',
  fontFamily: 'Arial, Helvetica, sans-serif',
};

const titleStyle: CSSProperties = {
  margin: '0 0 12px 0',
  textAlign: 'center',
  fontSize: 14,
  fontWeight: 700,
  letterSpacing: 0,
  color: '#404040',
};

const yearTableStyle: CSSProperties = {
  width: 206,
  borderCollapse: 'collapse',
  tableLayout: 'fixed',
  marginBottom: 12,
};

const yearLabelStyle: CSSProperties = {
  border: '1px solid #000',
  padding: '4px 6px',
  fontSize: 12,
  fontWeight: 700,
  color: '#404040',
  verticalAlign: 'middle',
};

const yearValueStyle: CSSProperties = {
  border: '1px solid #000',
  padding: '4px 6px',
  verticalAlign: 'middle',
};

const tableWrapStyle: CSSProperties = {
  width: '100%',
  overflowX: 'auto',
};

const sheetTableStyle: CSSProperties = {
  width: '100%',
  minWidth: 700,
  borderCollapse: 'collapse',
  tableLayout: 'fixed',
  color: '#404040',
};

const headerCellStyle: CSSProperties = {
  border: '1px solid #000',
  background: '#d9d9d9',
  color: '#404040',
  fontSize: 12,
  fontWeight: 700,
  textAlign: 'center',
  verticalAlign: 'middle',
  padding: '6px 4px',
  lineHeight: 1.1,
};

const subHeaderCellStyle: CSSProperties = {
  border: '1px solid #000',
  background: '#d9d9d9',
  color: '#404040',
  fontSize: 11,
  fontWeight: 700,
  textAlign: 'center',
  verticalAlign: 'middle',
  padding: '4px 4px',
  lineHeight: 1.1,
};

const noteStyle: CSSProperties = {
  margin: '10px 0 0 0',
  fontSize: 11,
  color: '#404040',
  lineHeight: 1.35,
};








