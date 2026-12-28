import { fetchWorkspaceApi } from './googleAuth';
import {
  RELATIONSHIPS,
  type AnniversaryFormInput,
  type AnniversaryRecord,
  type CalendarEventSummary,
  type GraveFormInput,
  type GraveRecord,
  type Relationship,
  type WorkspaceSpreadsheetInfo,
} from '../types';
import {
  buildExternalGoogleMapsPinUrl,
  parseCheckpoints,
  parsePathPoints,
  serializeCheckpoints,
  serializePathPoints,
} from '../utils/geo';
import { getNextSolarDateForLunarAnniversary } from '../utils/lunar';

export const SPREADSHEET_TITLE = 'An Lạc — Sổ Tay Mộ Gia Tiên & Ngày Giỗ';
export const GRAVES_TAB_NAME = 'MoGiaTien';
export const ANNIVERSARIES_TAB_NAME = 'NgayGio';

const GRAVES_HEADERS = [
  'ID',
  'HoTen',
  'VaiVe',
  'NghiaTrang',
  'ViTriLo',
  'NgayGioAm',
  'NamSinhMat',
  'MocNhanDien',
  'GhiChu',
  'DiaChi',
  'ViDo',
  'KinhDo',
  'SaiSoMet',
  'SoLanVieng',
  'ViengGanNhat',
  'CreatedAtMs',
  'UpdatedAtMs',
  'DuongDi',
  'MocDuongDi',
  'AnhMo',
  'HuongMo',
];

const ANNIVERSARIES_HEADERS = [
  'ID',
  'HoTen',
  'VaiVe',
  'NgayAm',
  'ThangAm',
  'ThangNhuan',
  'NhacTruocNgay',
  'GraveID',
  'GhiChu',
  'CalendarEventID',
  'CreatedAtMs',
  'UpdatedAtMs',
];

function escapeTabTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

function toSafeRelationship(val: string | undefined): Relationship {
  return RELATIONSHIPS.includes(val as Relationship)
    ? (val as Relationship)
    : 'Người thân khác';
}

function formatYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface SpreadsheetMetaResponse {
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
    };
  }>;
}

/**
 * Find the user's personal An Lac spreadsheet created by this app (drive.file scope).
 */
export async function findAnLacSpreadsheet(
  interactive = true
): Promise<WorkspaceSpreadsheetInfo | null> {
  const query = `name = '${SPREADSHEET_TITLE.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    query
  )}&fields=files(id,name,modifiedTime,webViewLink)&orderBy=modifiedTime%20desc&pageSize=5`;

  const res = await fetchWorkspaceApi<{
    files?: Array<{ id?: string; name?: string; webViewLink?: string }>;
  }>(url, {}, { interactive });

  const file = res.files?.[0];
  if (!file?.id) return null;

  return inspectSpreadsheetInfo(file.id, file.name || SPREADSHEET_TITLE, file.webViewLink, interactive);
}

/**
 * Dynamically discover sheet tab names and sheetIds (never hardcode 'Sheet1').
 */
export async function inspectSpreadsheetInfo(
  spreadsheetId: string,
  fallbackName = SPREADSHEET_TITLE,
  webViewLink?: string,
  interactive = true
): Promise<WorkspaceSpreadsheetInfo> {
  const id = encodeURIComponent(spreadsheetId);
  const meta = await fetchWorkspaceApi<SpreadsheetMetaResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    {},
    { interactive }
  );

  const sheets = meta.sheets || [];
  const gravesSheet =
    sheets.find((s) => s.properties?.title === GRAVES_TAB_NAME) || sheets[0];
  const annivSheet =
    sheets.find((s) => s.properties?.title === ANNIVERSARIES_TAB_NAME) || sheets[1] || sheets[0];

  return {
    id: meta.spreadsheetId || spreadsheetId,
    name: meta.properties?.title || fallbackName,
    webViewLink:
      webViewLink ||
      meta.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    gravesTabTitle: gravesSheet?.properties?.title || GRAVES_TAB_NAME,
    gravesSheetId: gravesSheet?.properties?.sheetId ?? 0,
    anniversariesTabTitle: annivSheet?.properties?.title || ANNIVERSARIES_TAB_NAME,
    anniversariesSheetId: annivSheet?.properties?.sheetId ?? 1,
  };
}

/**
 * Create a new personal An Lac Google Spreadsheet with two structured tabs: MoGiaTien & NgayGio.
 * Must be invoked only after user confirmation.
 */
export async function createAnLacSpreadsheet(): Promise<WorkspaceSpreadsheetInfo> {
  const created = await fetchWorkspaceApi<SpreadsheetMetaResponse>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    {
      method: 'POST',
      body: JSON.stringify({
        properties: {
          title: SPREADSHEET_TITLE,
          locale: 'vi_VN',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        sheets: [
          {
            properties: {
              title: GRAVES_TAB_NAME,
              gridProperties: { frozenRowCount: 1 },
            },
          },
          {
            properties: {
              title: ANNIVERSARIES_TAB_NAME,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        ],
      }),
    },
    { interactive: true }
  );

  const spreadsheetId = created.spreadsheetId;
  if (!spreadsheetId) {
    throw new Error('Google Sheets không trả về mã bảng tính sau khi tạo.');
  }

  const info = await inspectSpreadsheetInfo(
    spreadsheetId,
    SPREADSHEET_TITLE,
    created.spreadsheetUrl,
    true
  );

  await fetchWorkspaceApi(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          {
            range: `${escapeTabTitle(info.gravesTabTitle)}!A1:U1`,
            values: [GRAVES_HEADERS],
          },
          {
            range: `${escapeTabTitle(info.anniversariesTabTitle)}!A1:L1`,
            values: [ANNIVERSARIES_HEADERS],
          },
        ],
      }),
    },
    { interactive: true }
  );

  return info;
}

function cellStr(row: unknown[], idx: number): string {
  const v = row[idx];
  return v === undefined || v === null ? '' : String(v).trim();
}

function parseSheetNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return fallback;
    // Handle Vietnamese locale decimals like "21,028511" as well as standard "21.028511"
    const normalized =
      trimmed.includes(',') && !trimmed.includes('.')
        ? trimmed.replace(',', '.')
        : trimmed.replace(/\.(?=\d{3}(?:[.,]|$))/g, '').replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function parseSheetBool(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  const s = String(val ?? '').trim().toUpperCase();
  return s === 'TRUE' || s === '1';
}

function rowToGrave(row: unknown[], rowNumber: number): GraveRecord | null {
  const id = cellStr(row, 0);
  const fullName = cellStr(row, 1);
  if (!id || !fullName) return null;
  const lat = parseSheetNumber(row[10], 0);
  const lng = parseSheetNumber(row[11], 0);
  const safeLat = Math.abs(lat) <= 90 ? lat : 0;
  const safeLng = Math.abs(lng) <= 180 ? lng : 0;
  return {
    id,
    ownerId: 'sheets-owner',
    fullName,
    relationship: toSafeRelationship(cellStr(row, 2)),
    cemeteryName: cellStr(row, 3),
    plotLocation: cellStr(row, 4),
    lunarAnniversary: cellStr(row, 5),
    birthDeathYears: cellStr(row, 6),
    landmarks: cellStr(row, 7),
    notes: cellStr(row, 8),
    address: cellStr(row, 9),
    latitude: safeLat,
    longitude: safeLng,
    accuracyMeters: Math.max(0, parseSheetNumber(row[12], 0)),
    visitCount: Math.max(0, Math.round(parseSheetNumber(row[13], 0))),
    lastVisitedAt: cellStr(row, 14),
    pathPoints: parsePathPoints(cellStr(row, 17)),
    checkpoints: parseCheckpoints(cellStr(row, 18)),
    photoDataUrl: cellStr(row, 19),
    facingDirection: cellStr(row, 20),
    createdAtMs: parseSheetNumber(row[15], Date.now()),
    updatedAtMs: parseSheetNumber(row[16], Date.now()),
    sheetRowNumber: rowNumber,
  };
}

function graveToRow(record: GraveRecord): Array<string | number> {
  return [
    record.id,
    record.fullName,
    record.relationship,
    record.cemeteryName,
    record.plotLocation,
    record.lunarAnniversary,
    record.birthDeathYears,
    record.landmarks,
    record.notes,
    record.address,
    record.latitude,
    record.longitude,
    record.accuracyMeters,
    record.visitCount,
    record.lastVisitedAt,
    record.createdAtMs,
    record.updatedAtMs,
    serializePathPoints(record.pathPoints || []),
    serializeCheckpoints(record.checkpoints || []),
    record.photoDataUrl || '',
    record.facingDirection || '',
  ];
}

function rowToAnniversary(row: unknown[], rowNumber: number): AnniversaryRecord | null {
  const id = cellStr(row, 0);
  const deceasedName = cellStr(row, 1);
  if (!id || !deceasedName) return null;
  return {
    id,
    ownerId: 'sheets-owner',
    deceasedName,
    relationship: toSafeRelationship(cellStr(row, 2)),
    lunarDay: Math.max(1, Math.min(30, Math.round(parseSheetNumber(row[3], 1)))),
    lunarMonth: Math.max(1, Math.min(12, Math.round(parseSheetNumber(row[4], 1)))),
    isLeapMonth: parseSheetBool(row[5]),
    remindDaysBefore: Math.max(0, Math.min(60, Math.round(parseSheetNumber(row[6], 7)))),
    graveId: cellStr(row, 7),
    notes: cellStr(row, 8),
    calendarEventId: cellStr(row, 9),
    createdAtMs: parseSheetNumber(row[10], Date.now()),
    updatedAtMs: parseSheetNumber(row[11], Date.now()),
    sheetRowNumber: rowNumber,
  };
}

function anniversaryToRow(record: AnniversaryRecord): Array<string | number | boolean> {
  return [
    record.id,
    record.deceasedName,
    record.relationship,
    record.lunarDay,
    record.lunarMonth,
    record.isLeapMonth ? 'TRUE' : 'FALSE',
    record.remindDaysBefore,
    record.graveId,
    record.notes,
    record.calendarEventId || '',
    record.createdAtMs,
    record.updatedAtMs,
  ];
}

/**
 * Load all graves and anniversaries from the user's personal Google Sheet.
 */
export async function loadWorkspaceData(
  sheetInfo: WorkspaceSpreadsheetInfo,
  interactive = true
): Promise<{ graves: GraveRecord[]; anniversaries: AnniversaryRecord[] }> {
  const id = encodeURIComponent(sheetInfo.id);
  const gravesRange = `${escapeTabTitle(sheetInfo.gravesTabTitle)}!A2:U500`;
  const annivsRange = `${escapeTabTitle(sheetInfo.anniversariesTabTitle)}!A2:L500`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${id}/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&ranges=${encodeURIComponent(
    gravesRange
  )}&ranges=${encodeURIComponent(annivsRange)}`;

  const res = await fetchWorkspaceApi<{
    valueRanges?: Array<{ values?: unknown[][] }>;
  }>(url, {}, { interactive });

  const graveRows = res.valueRanges?.[0]?.values || [];
  const annivRows = res.valueRanges?.[1]?.values || [];

  const graves = graveRows
    .map((r, idx) => rowToGrave(r, idx + 2))
    .filter((item): item is GraveRecord => Boolean(item));

  const anniversaries = annivRows
    .map((r, idx) => rowToAnniversary(r, idx + 2))
    .filter((item): item is AnniversaryRecord => Boolean(item));

  return { graves, anniversaries };
}

export async function appendGraveToSheet(
  sheetInfo: WorkspaceSpreadsheetInfo,
  form: GraveFormInput
): Promise<GraveRecord> {
  const now = Date.now();
  const record: GraveRecord = {
    id: `mo_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: 'sheets-owner',
    fullName: form.fullName,
    relationship: form.relationship,
    cemeteryName: form.cemeteryName,
    plotLocation: form.plotLocation,
    lunarAnniversary: form.lunarAnniversary,
    birthDeathYears: form.birthDeathYears,
    landmarks: form.landmarks,
    notes: form.notes,
    address: form.address,
    latitude: form.latitude,
    longitude: form.longitude,
    accuracyMeters: form.accuracyMeters,
    visitCount: 0,
    lastVisitedAt: '',
    pathPoints: form.pathPoints || [],
    checkpoints: form.checkpoints || [],
    photoDataUrl: form.photoDataUrl || '',
    facingDirection: form.facingDirection || '',
    createdAtMs: now,
    updatedAtMs: now,
  };

  const range = `${escapeTabTitle(sheetInfo.gravesTabTitle)}!A:U`;
  await fetchWorkspaceApi(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      sheetInfo.id
    )}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({ values: [graveToRow(record)] }),
    },
    { interactive: true }
  );

  return record;
}

export async function updateGraveInSheet(
  sheetInfo: WorkspaceSpreadsheetInfo,
  existing: GraveRecord,
  patch: Partial<GraveRecord>
): Promise<GraveRecord> {
  if (!existing.sheetRowNumber) {
    throw new Error('Không xác định được số dòng trong Google Sheets để cập nhật.');
  }
  const updated: GraveRecord = {
    ...existing,
    ...patch,
    updatedAtMs: Date.now(),
  };
  const range = `${escapeTabTitle(sheetInfo.gravesTabTitle)}!A${existing.sheetRowNumber}:U${existing.sheetRowNumber}`;
  await fetchWorkspaceApi(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      sheetInfo.id
    )}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      body: JSON.stringify({ values: [graveToRow(updated)] }),
    },
    { interactive: true }
  );
  return updated;
}

export async function deleteRowInSheet(
  spreadsheetId: string,
  sheetId: number,
  rowNumber: number
): Promise<void> {
  await fetchWorkspaceApi(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: rowNumber - 1,
                endIndex: rowNumber,
              },
            },
          },
        ],
      }),
    },
    { interactive: true }
  );
}

export async function appendAnniversaryToSheet(
  sheetInfo: WorkspaceSpreadsheetInfo,
  form: AnniversaryFormInput,
  calendarEventId = ''
): Promise<AnniversaryRecord> {
  const now = Date.now();
  const record: AnniversaryRecord = {
    id: `gio_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: 'sheets-owner',
    deceasedName: form.deceasedName,
    relationship: form.relationship,
    lunarDay: form.lunarDay,
    lunarMonth: form.lunarMonth,
    isLeapMonth: form.isLeapMonth,
    remindDaysBefore: form.remindDaysBefore,
    graveId: form.graveId,
    notes: form.notes,
    calendarEventId,
    createdAtMs: now,
    updatedAtMs: now,
  };

  const range = `${escapeTabTitle(sheetInfo.anniversariesTabTitle)}!A:L`;
  await fetchWorkspaceApi(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      sheetInfo.id
    )}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({ values: [anniversaryToRow(record)] }),
    },
    { interactive: true }
  );

  return record;
}

export async function updateAnniversaryInSheet(
  sheetInfo: WorkspaceSpreadsheetInfo,
  existing: AnniversaryRecord,
  patch: Partial<AnniversaryRecord>
): Promise<AnniversaryRecord> {
  if (!existing.sheetRowNumber) {
    throw new Error('Không xác định được số dòng ngày giỗ trong Google Sheets.');
  }
  const updated: AnniversaryRecord = {
    ...existing,
    ...patch,
    updatedAtMs: Date.now(),
  };
  const range = `${escapeTabTitle(sheetInfo.anniversariesTabTitle)}!A${existing.sheetRowNumber}:L${existing.sheetRowNumber}`;
  await fetchWorkspaceApi(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      sheetInfo.id
    )}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      body: JSON.stringify({ values: [anniversaryToRow(updated)] }),
    },
    { interactive: true }
  );
  return updated;
}

/**
 * Create or update a Google Calendar reminder event on the user's primary calendar
 * for the upcoming solar date of a lunar death anniversary.
 */
export async function upsertGoogleCalendarReminder(
  anniversary: AnniversaryRecord,
  linkedGrave: GraveRecord | null
): Promise<{ eventId: string; htmlLink: string }> {
  const next = getNextSolarDateForLunarAnniversary(
    anniversary.lunarDay,
    anniversary.lunarMonth,
    anniversary.isLeapMonth
  );
  const startStr = formatYmd(next.solarDate);
  const endDate = new Date(
    next.solarDate.getFullYear(),
    next.solarDate.getMonth(),
    next.solarDate.getDate() + 1
  );
  const endStr = formatYmd(endDate);

  const lunarLabel = `${anniversary.lunarDay}/${anniversary.lunarMonth}${
    anniversary.isLeapMonth ? ' nhuận' : ''
  } ÂL`;

  const descriptionLines = [
    `Ngày giỗ ${anniversary.deceasedName} (${anniversary.relationship})`,
    `Ngày Âm lịch: ${lunarLabel}`,
    anniversary.notes ? `Ghi chú chuẩn bị: ${anniversary.notes}` : '',
    linkedGrave?.cemeteryName ? `Nghĩa trang: ${linkedGrave.cemeteryName}` : '',
    linkedGrave?.plotLocation ? `Vị trí khu/hàng/lô: ${linkedGrave.plotLocation}` : '',
    linkedGrave?.landmarks ? `Mốc nhận diện: ${linkedGrave.landmarks}` : '',
    linkedGrave
      ? `Mở bản đồ dẫn đường: ${buildExternalGoogleMapsPinUrl(linkedGrave.latitude, linkedGrave.longitude)}`
      : '',
  ].filter(Boolean);

  const reminderOverrides: Array<{ method: 'popup'; minutes: number }> = [];
  if (anniversary.remindDaysBefore > 0) {
    reminderOverrides.push({
      method: 'popup',
      minutes: Math.min(40320, anniversary.remindDaysBefore * 1440),
    });
  }
  if (anniversary.remindDaysBefore !== 1) {
    reminderOverrides.push({ method: 'popup', minutes: 1440 });
  }

  const eventBody = {
    summary: `Ngày giỗ ${anniversary.deceasedName} (${lunarLabel})`,
    description: descriptionLines.join('\n'),
    location: linkedGrave?.cemeteryName || linkedGrave?.address || undefined,
    start: { date: startStr },
    end: { date: endStr },
    reminders: {
      useDefault: false,
      overrides: reminderOverrides,
    },
  };

  if (anniversary.calendarEventId) {
    try {
      const updated = await fetchWorkspaceApi<{ id?: string; htmlLink?: string }>(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
          anniversary.calendarEventId
        )}`,
        {
          method: 'PATCH',
          body: JSON.stringify(eventBody),
        },
        { interactive: true }
      );
      if (updated.id) {
        return { eventId: updated.id, htmlLink: updated.htmlLink || '' };
      }
    } catch {
      // If previously deleted on Google Calendar, fall through to create a fresh event
    }
  }

  const created = await fetchWorkspaceApi<{ id?: string; htmlLink?: string }>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      body: JSON.stringify(eventBody),
    },
    { interactive: true }
  );

  if (!created.id) {
    throw new Error('Google Calendar không trả về mã sự kiện sau khi tạo.');
  }
  return { eventId: created.id, htmlLink: created.htmlLink || '' };
}

export async function deleteGoogleCalendarEvent(eventId: string): Promise<void> {
  if (!eventId) return;
  try {
    await fetchWorkspaceApi(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
        eventId
      )}`,
      { method: 'DELETE' },
      { interactive: true }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('(404)') || msg.includes('(410)')) return;
    throw err;
  }
}

export async function listUpcomingCalendarEvents(
  interactive = false
): Promise<CalendarEventSummary[]> {
  const timeMin = new Date().toISOString();
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(
    timeMin
  )}&maxResults=8`;
  const data = await fetchWorkspaceApi<{
    items?: Array<{
      id?: string;
      summary?: string;
      start?: { date?: string; dateTime?: string };
      htmlLink?: string;
    }>;
  }>(url, {}, { interactive });

  return (data.items || [])
    .filter((ev) => Boolean(ev.id && ev.summary))
    .map((ev) => ({
      id: ev.id!,
      summary: ev.summary!,
      startDate: ev.start?.date || ev.start?.dateTime || '',
      htmlLink: ev.htmlLink,
    }));
}

/**
 * Read signed-in user display name & email from Drive About endpoint (covered by drive.file scope).
 * Used purely as a non-secret UI label and GSI login_hint to skip account selection on reconnect.
 */
export async function fetchWorkspaceUserProfile(
  interactive = false
): Promise<{ displayName: string; emailAddress: string } | null> {
  try {
    const data = await fetchWorkspaceApi<{
      user?: { displayName?: string; emailAddress?: string };
    }>(
      'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)',
      {},
      { interactive }
    );
    if (!data?.user?.emailAddress) return null;
    return {
      displayName: data.user.displayName || '',
      emailAddress: data.user.emailAddress,
    };
  } catch {
    return null;
  }
}
