import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Activity, Check, CircleAlert, FileSpreadsheet, MapPin, RotateCcw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import type { S13Record, S13SheetRow } from '../types';
import {
  loadLocalS13,
  saveS13DataStrict,
  subscribeS13DataStrict,
  type CustomPin,
  type S13Data,
} from '../services/s13Service';
import { applyS13AutoDates, createEmptyS13SheetRows, normalizeS13SheetRows, S13_TERRITORY_ROW_COUNT } from '../utils/s13Sheet';
import { formatS13Date } from '../utils/s13Dates';

type WorkspaceTab = 'Planilla' | 'Territorios' | 'Subterritorios' | 'Marcas';
type RecordField = keyof S13Record;

const tabs: { name: WorkspaceTab; icon: typeof FileSpreadsheet }[] = [
  { name: 'Planilla', icon: FileSpreadsheet },
  { name: 'Territorios', icon: Activity },
  { name: 'Subterritorios', icon: Check },
  { name: 'Marcas', icon: MapPin },
];

const recordFields: { key: RecordField; label: string; numeric?: boolean }[] = [
  { key: 'sectorName', label: 'Nombre del territorio' },
  { key: 'assignedTo', label: 'Asignado a' },
  { key: 'sectorId', label: 'ID del sector', numeric: true },
  { key: 'totalSubterritories', label: 'Subterritorios totales', numeric: true },
  { key: 'completedSubterritories', label: 'Subterritorios completados', numeric: true },
  { key: 'startDate', label: 'Fecha inicial' },
  { key: 'endDate', label: 'Fecha final' },
  { key: 'lastCompletedDate', label: 'Última fecha completado' },
  { key: 'firstCompletedAt', label: 'Primera fecha registrada' },
  { key: 'lastCompletedAt', label: 'Última fecha registrada' },
];

const emptyData = (): S13Data => ({ completedSubIds: [], customPins: [], s13Records: {}, s13SheetYear: '', s13SheetRows: createEmptyS13SheetRows() });

function localS13Fallback(): S13Data {
  const saved = loadLocalS13();
  let year = '';
  let rows = createEmptyS13SheetRows();
  try {
    const raw = localStorage.getItem('s13_sheet_state');
    if (raw) {
      const parsed = JSON.parse(raw) as { year?: string; rows?: unknown };
      year = parsed.year || '';
      rows = normalizeS13SheetRows(parsed.rows);
    }
  } catch { /* Use the empty template when the local copy is invalid. */ }
  return { ...saved, s13SheetYear: year, s13SheetRows: rows };
}

export default function AdminS13Workspace() {
  const [data, setData] = useState<S13Data>(() => localS13Fallback());
  const [tab, setTab] = useState<WorkspaceTab>('Planilla');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [completedDraft, setCompletedDraft] = useState(() => data.completedSubIds.join(', '));
  const [pinLat, setPinLat] = useState('');
  const [pinLng, setPinLng] = useState('');
  const [pinName, setPinName] = useState('');
  const dirty = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeS13DataStrict(remote => {
      if (!active) return;
      const fallback = localS13Fallback();
      if (!remote) {
        setLoading(false);
        const hasLocalData = fallback.completedSubIds.length > 0 || fallback.customPins?.length || Object.keys(fallback.s13Records).length || fallback.s13SheetRows?.some(row => Object.values(row).some(Boolean));
        if (hasLocalData) void persist(fallback).catch(() => undefined);
        return;
      }
      const hydrated: S13Data = {
        ...emptyData(),
        ...remote,
        completedSubIds: Array.isArray(remote.completedSubIds) ? remote.completedSubIds.map(Number) : fallback.completedSubIds,
        customPins: Array.isArray(remote.customPins) ? remote.customPins : fallback.customPins,
        s13Records: remote.s13Records && typeof remote.s13Records === 'object' ? remote.s13Records : fallback.s13Records,
        s13SheetYear: typeof remote.s13SheetYear === 'string' ? remote.s13SheetYear : fallback.s13SheetYear,
        s13SheetRows: Array.isArray(remote.s13SheetRows) ? normalizeS13SheetRows(remote.s13SheetRows) : fallback.s13SheetRows,
      };
      setData(hydrated);
      setCompletedDraft(hydrated.completedSubIds.join(', '));
      setLoading(false);
      const sheetNeedsMigration = !Array.isArray(remote.s13SheetRows) && fallback.s13SheetRows?.some(row => Object.values(row).some(Boolean));
      if (sheetNeedsMigration) void persist({ s13SheetYear: hydrated.s13SheetYear, s13SheetRows: hydrated.s13SheetRows });
    }, err => {
      if (!active) return;
      setError(`No se pudieron leer los datos compartidos del S-13: ${err.message}`);
      setLoading(false);
    });
    return () => { active = false; unsubscribe(); if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, []);

  useEffect(() => {
    if (!dirty.current || loading) return;
    dirty.current = false;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaving(true);
    saveTimer.current = setTimeout(() => {
      void persist(data).catch(() => undefined).finally(() => setSaving(false));
    }, 550);
  }, [data, loading]);

  async function persist(next: Partial<S13Data>) {
    try {
      await saveS13DataStrict(next);
      if (next.s13SheetYear !== undefined || next.s13SheetRows !== undefined) {
        localStorage.setItem('s13_sheet_state', JSON.stringify({ year: next.s13SheetYear ?? data.s13SheetYear, rows: next.s13SheetRows ?? data.s13SheetRows }));
      }
      setError('');
    } catch (err) {
      setError(`No se pudo guardar en Firebase. ${err instanceof Error ? err.message : 'Revisa los permisos de Firestore.'}`);
      throw err;
    }
  }

  function updateData(patch: Partial<S13Data>) {
    dirty.current = true;
    setData(current => ({ ...current, ...patch }));
  }

  function updateSheetCell(rowIndex: number, field: keyof S13SheetRow, value: string) {
    const rows = normalizeS13SheetRows(data.s13SheetRows).map((row, index) => index === rowIndex ? { ...row, [field]: value } : row);
    updateData({ s13SheetRows: rows });
  }

  function updateRecord(key: string, field: RecordField, rawValue: string, numeric = false) {
    const value = numeric ? (rawValue === '' ? undefined : Number(rawValue)) : rawValue;
    const next = { ...data.s13Records, [key]: { ...(data.s13Records[key] || {}), [field]: value } };
    const rowIndex = Number(key);
    if (Number.isInteger(rowIndex) && rowIndex >= 0 && rowIndex < 7 && !numeric) {
      const rows = normalizeS13SheetRows(data.s13SheetRows);
      const date = formatS13Date(rawValue);
      if (field === 'firstCompletedAt' || field === 'startDate') rows[rowIndex] = { ...rows[rowIndex], assignedDate1: date };
      if (field === 'lastCompletedAt' || field === 'endDate' || field === 'lastCompletedDate') rows[rowIndex] = { ...rows[rowIndex], lastCompleted: date, completedDate1: date };
      updateData({ s13Records: next, s13SheetRows: rows });
      return;
    }
    updateData({ s13Records: next });
  }

  function applyCompletedIds() {
    const ids = Array.from(new Set(completedDraft.split(/[\s,;]+/).map(value => Number(value.trim())).filter(value => Number.isInteger(value) && value >= 0))).sort((a, b) => a - b);
    updateData({ completedSubIds: ids });
    setCompletedDraft(ids.join(', '));
  }

  function addPin(event: FormEvent) {
    event.preventDefault();
    const lat = Number(pinLat); const lng = Number(pinLng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setError('Ingresa una latitud entre -90 y 90 y una longitud entre -180 y 180.');
      return;
    }
    const newPin: CustomPin = { id: `${Date.now()}`, lat, lng, ...(pinName.trim() ? { name: pinName.trim() } : {}) };
    updateData({ customPins: [...(data.customPins || []), newPin] });
    setPinLat(''); setPinLng(''); setPinName(''); setError('');
  }

  const rows = applyS13AutoDates(normalizeS13SheetRows(data.s13SheetRows), data.s13Records);
  const recordKeys = Array.from(new Set([...Array.from({ length: 7 }, (_, index) => String(index)), ...Object.keys(data.s13Records || {})])).sort((a, b) => Number(a) - Number(b));

  return <div className="s13-admin">
    <div className="s13-admin-heading">
      <div><div className="admin-eyebrow">LA MESA · DATOS COMPARTIDOS</div><h1>Gestión completa del S-13</h1><p>Edición directa de la planilla, territorios, subterritorios y marcas de Firebase.</p></div>
      <div className={`s13-sync-state ${saving ? 'is-saving' : ''}`}><span/>{loading ? 'Cargando datos' : saving ? 'Guardando cambios' : error ? 'Revisar conexión' : 'Sincronizado con Firebase'}</div>
    </div>
    <div className="s13-admin-tabs" role="tablist" aria-label="Secciones del S-13">
      {tabs.map(item => <button key={item.name} className={tab === item.name ? 'active' : ''} role="tab" aria-selected={tab === item.name} onClick={() => setTab(item.name)}><item.icon size={16}/>{item.name}</button>)}
    </div>
    {error && <div className="s13-admin-error"><CircleAlert size={17}/><span>{error}</span></div>}
    {loading ? <div className="s13-admin-empty">Cargando la información compartida…</div> : <>
      {tab === 'Planilla' && <section className="s13-admin-section">
        <div className="s13-admin-toolbar"><div><h2>Planilla de asignaciones</h2><p>{S13_TERRITORY_ROW_COUNT} filas · Los cambios se guardan en Firestore y quedan disponibles en la web.</p></div><label className="s13-year-field">Año de servicio<input value={data.s13SheetYear || ''} onChange={event => updateData({ s13SheetYear: event.target.value })} placeholder="2026" /></label></div>
        <div className="s13-rows">{rows.map((row, index) => <article className="s13-row-card" key={index}>
          <header><b>Territorio {index + 1}</b><label>Última fecha completado<input value={row.lastCompleted} onChange={event => updateSheetCell(index, 'lastCompleted', event.target.value)} placeholder="dd/mm/aaaa" /></label></header>
          <div className="s13-slots">{([1, 2, 3, 4] as const).map(slot => <div className="s13-slot" key={slot}><span>Asignación {slot}</span>
            <label>Persona<input value={row[`assignedTo${slot}`]} onChange={event => updateSheetCell(index, `assignedTo${slot}`, event.target.value)} placeholder="Nombre" /></label>
            <label>Asignado<input value={row[`assignedDate${slot}`]} onChange={event => updateSheetCell(index, `assignedDate${slot}`, event.target.value)} placeholder="dd/mm/aaaa" /></label>
            <label>Completado<input value={row[`completedDate${slot}`]} onChange={event => updateSheetCell(index, `completedDate${slot}`, event.target.value)} placeholder="dd/mm/aaaa" /></label>
          </div>)}</div>
        </article>)}</div>
      </section>}
      {tab === 'Territorios' && <section className="s13-admin-section"><div className="s13-admin-toolbar"><div><h2>Registros por territorio</h2><p>Controla asignaciones, fechas y progreso que alimentan los indicadores del mapa.</p></div><span className="s13-count-chip">{recordKeys.length} registros</span></div>
        <div className="s13-record-grid">{recordKeys.map(key => { const record = data.s13Records[key] || {}; return <article className="s13-record-card" key={key}><header><b>Territorio {Number(key) + 1}</b><span>ID {key}</span></header><div className="s13-record-fields">{recordFields.map(field => <label key={field.key}>{field.label}<input type={field.numeric ? 'number' : 'text'} value={record[field.key] ?? ''} onChange={event => updateRecord(key, field.key, event.target.value, field.numeric)} /></label>)}</div></article>; })}</div>
      </section>}
      {tab === 'Subterritorios' && <section className="s13-admin-section s13-data-card"><div className="s13-admin-toolbar"><div><h2>Subterritorios completados</h2><p>Reemplaza la lista de IDs guardada por el mapa. Separa los números con coma, espacio o salto de línea.</p></div><span className="s13-count-chip">{data.completedSubIds.length} marcados</span></div><textarea className="s13-id-editor" value={completedDraft} onChange={event => setCompletedDraft(event.target.value)} placeholder="Ej. 0, 1, 2, 25, 26…" /><div className="s13-actions"><button className="admin-primary" onClick={applyCompletedIds}><Save size={15}/> Aplicar lista</button><button className="admin-secondary" onClick={() => { setCompletedDraft(''); updateData({ completedSubIds: [] }); }}><RotateCcw size={15}/> Limpiar lista</button></div></section>}
      {tab === 'Marcas' && <section className="s13-admin-section"><div className="s13-admin-toolbar"><div><h2>Marcas personalizadas</h2><p>Administra las ubicaciones adicionales guardadas para el mapa de La Mesa.</p></div><span className="s13-count-chip">{data.customPins?.length || 0} marcas</span></div><form className="s13-pin-form" onSubmit={addPin}><label>Nombre (opcional)<input value={pinName} onChange={event => setPinName(event.target.value)} placeholder="Nombre de la marca" /></label><label>Latitud<input inputMode="decimal" value={pinLat} onChange={event => setPinLat(event.target.value)} placeholder="6.90" /></label><label>Longitud<input inputMode="decimal" value={pinLng} onChange={event => setPinLng(event.target.value)} placeholder="-73.05" /></label><button className="admin-primary" type="submit"><MapPin size={15}/> Añadir marca</button></form><div className="s13-pin-list">{(data.customPins || []).map((pin, index) => <article className="s13-pin-row" key={pin.id}><MapPin size={17}/><div><b>{'name' in pin ? String(pin.name) : `Marca ${index + 1}`}</b><small>{pin.lat}, {pin.lng}</small></div><button className="s13-delete-button" aria-label={`Eliminar marca ${index + 1}`} onClick={() => updateData({ customPins: (data.customPins || []).filter(item => item.id !== pin.id) })}><Trash2 size={16}/></button></article>)}{!data.customPins?.length && <div className="s13-admin-empty">No hay marcas personalizadas guardadas.</div>}</div></section>}
      <div className="s13-admin-footnote"><ShieldCheck size={15}/><span>Guardado automático · Última versión compartida por la web y el administrador</span><span>{saving ? 'Pendiente…' : <><Check size={14}/> Lista</>}</span></div>
    </>}
  </div>;
}
