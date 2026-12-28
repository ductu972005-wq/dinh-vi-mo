export const RELATIONSHIPS = [
  'Ông nội',
  'Bà nội',
  'Ông ngoại',
  'Bà ngoại',
  'Bố',
  'Mẹ',
  'Cụ / Tổ tiên',
  'Người thân khác',
] as const;

export type Relationship = (typeof RELATIONSHIPS)[number];

export type PathTurnType = 'start' | 'left' | 'right' | 'straight' | 'row' | 'landmark';

export interface PathCheckpoint {
  lat: number;
  lng: number;
  turn: PathTurnType;
  label: string;
}

export interface GraveRecord {
  id: string;
  ownerId: string;
  fullName: string;
  relationship: Relationship;
  cemeteryName: string;
  plotLocation: string;
  lunarAnniversary: string;
  birthDeathYears: string;
  landmarks: string;
  notes: string;
  address: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  visitCount: number;
  lastVisitedAt: string;
  pathPoints: Array<[number, number]>;
  checkpoints: PathCheckpoint[];
  photoDataUrl: string;
  facingDirection: string;
  createdAtMs: number;
  updatedAtMs: number;
  sheetRowNumber?: number;
}

export interface GraveFormInput {
  fullName: string;
  relationship: Relationship;
  cemeteryName: string;
  plotLocation: string;
  lunarAnniversary: string;
  birthDeathYears: string;
  landmarks: string;
  notes: string;
  address: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  pathPoints?: Array<[number, number]>;
  checkpoints?: PathCheckpoint[];
  photoDataUrl?: string;
  facingDirection?: string;
  autoCreateAnniversary?: {
    lunarDay: number;
    lunarMonth: number;
    remindDaysBefore: number;
  };
}

export interface AnniversaryRecord {
  id: string;
  ownerId: string;
  deceasedName: string;
  relationship: Relationship;
  lunarDay: number;
  lunarMonth: number;
  isLeapMonth: boolean;
  remindDaysBefore: number;
  graveId: string;
  notes: string;
  calendarEventId?: string;
  createdAtMs: number;
  updatedAtMs: number;
  sheetRowNumber?: number;
}

export interface AnniversaryFormInput {
  deceasedName: string;
  relationship: Relationship;
  lunarDay: number;
  lunarMonth: number;
  isLeapMonth: boolean;
  remindDaysBefore: number;
  graveId: string;
  notes: string;
}

export interface UserPosition {
  lat: number;
  lng: number;
  accuracy: number;
  heading: number | null;
  updatedAt: number;
}

export interface WorkspaceSpreadsheetInfo {
  id: string;
  name: string;
  webViewLink: string;
  gravesTabTitle: string;
  gravesSheetId: number;
  anniversariesTabTitle: string;
  anniversariesSheetId: number;
}

export interface CalendarEventSummary {
  id: string;
  summary: string;
  startDate: string;
  htmlLink?: string;
}
