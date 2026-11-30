import type { S13Record } from '../types';

type DateLikeObject = {
  toDate?: () => Date;
  toMillis?: () => number;
  seconds?: number;
  nanoseconds?: number;
};

function isDateLikeObject(value: unknown): value is DateLikeObject {
  return typeof value === 'object' && value !== null;
}

function parseDateOnly(value: string): Date | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

export function toS13Date(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

  if (typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;

    if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return null;

    const dateOnly = parseDateOnly(trimmed);
    if (dateOnly) return dateOnly;

    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (isDateLikeObject(value)) {
    if (typeof value.toDate === 'function') {
      const date = value.toDate();
      return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
    }

    if (typeof value.toMillis === 'function') {
      const millis = value.toMillis();
      const date = new Date(millis);
      return Number.isNaN(date.getTime()) ? null : date;
    }

    if (typeof value.seconds === 'number') {
      const millis = value.seconds * 1000 + (typeof value.nanoseconds === 'number' ? Math.round(value.nanoseconds / 1e6) : 0);
      const date = new Date(millis);
      return Number.isNaN(date.getTime()) ? null : date;
    }
  }

  return null;
}

export function formatS13Date(value: unknown): string {
  if (!value) return '';

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  }

  const date = toS13Date(value);
  if (!date) {
    return typeof value === 'string' ? value.trim() : '';
  }

  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export function todayS13Date(): string {
  return formatS13Date(new Date());
}

export function todayS13StorageDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function resolveS13RecordKey(records: Record<string, S13Record>, id: number): string {
  const directKey = String(id);
  if (records[directKey]) return directKey;

  const suffixMatch = Object.keys(records).find((key) => {
    const numeric = Number(key);
    if (!Number.isNaN(numeric)) return numeric === id;
    const match = key.match(/(\d+)$/);
    return match ? Number(match[1]) === id : false;
  });

  return suffixMatch || directKey;
}

export function normalizeS13Records(records: Record<string, S13Record>, completedIds: number[]) {
  const nextRecords: Record<string, S13Record> = { ...records };

  for (const id of new Set(completedIds)) {
    const key = resolveS13RecordKey(nextRecords, id);
    if (!nextRecords[key]) {
      nextRecords[key] = {};
    }
  }

  return nextRecords;
}

export function escapeHtml(value: unknown): string {
  const text = value == null ? '' : String(value);
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
