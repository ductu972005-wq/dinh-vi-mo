const EARTH_RADIUS_M = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Great-circle distance in meters using Haversine formula.
 */
export function computeDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Initial bearing in degrees clockwise from true North [0, 360).
 */
export function computeBearingDegrees(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const lambda = toRad(lng2 - lng1);
  const y = Math.sin(lambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(lambda);
  const theta = Math.atan2(y, x);
  return (toDeg(theta) + 360) % 360;
}

/**
 * Local tangent plane offset in meters (east = +x, north = +y) from origin to target.
 */
export function computeLocalOffsetMeters(
  originLat: number,
  originLng: number,
  targetLat: number,
  targetLng: number
): { east: number; north: number } {
  const dLat = toRad(targetLat - originLat);
  const dLng = toRad(targetLng - originLng);
  const meanLat = toRad((originLat + targetLat) / 2);
  return {
    east: EARTH_RADIUS_M * dLng * Math.cos(meanLat),
    north: EARTH_RADIUS_M * dLat,
  };
}

const VIETNAMESE_DIRECTIONS = [
  'Bắc',
  'Đông Bắc',
  'Đông',
  'Đông Nam',
  'Nam',
  'Tây Nam',
  'Tây',
  'Tây Bắc',
];

export function formatCardinalVi(bearingDeg: number): string {
  const idx = Math.round(((bearingDeg % 360) / 45)) % 8;
  return VIETNAMESE_DIRECTIONS[idx];
}

export function formatDistanceVi(meters: number): string {
  if (!Number.isFinite(meters)) return '—';
  if (meters < 10) return `${meters.toFixed(1)} m`;
  if (meters < 1000) return `${Math.round(meters)} m`;
  if (meters < 10000) return `${(meters / 1000).toFixed(2)} km`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatCoords(lat: number, lng: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '—';
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

export function buildExternalGoogleMapsNavUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${lat.toFixed(6)},${lng.toFixed(6)}`
  )}`;
}

export function buildExternalGoogleMapsPinUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${lat.toFixed(6)},${lng.toFixed(6)}`
  )}`;
}

/**
 * Parse raw coordinate pairs ("21.0285, 105.8542") or Google Maps links containing @lat,lng or q=lat,lng.
 */
export function parseCoordinateInput(raw: string): { lat: number; lng: number } | null {
  const text = raw.trim();
  if (!text) return null;

  // Match @lat,lng or q=lat,lng or destination=lat,lng or bare lat, lng
  const patterns = [
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|destination|ll)=(-?\d{1,2}\.\d+)(?:%2C|,)\s*(-?\d{1,3}\.\d+)/i,
    /(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)/,
  ];

  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        Math.abs(lat) <= 90 &&
        Math.abs(lng) <= 180
      ) {
        return { lat, lng };
      }
    }
  }
  return null;
}

export function formatVietnameseDate(iso: string): string {
  if (!iso) return 'Chưa ghi nhận';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * Serialize recorded GPS breadcrumb path as compact "lat,lng;lat,lng;..." string (locale-independent).
 */
export function serializePathPoints(points: Array<[number, number]>): string {
  if (!points || points.length === 0) return '';
  return simplifyPathPoints(points, 100)
    .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng))
    .map(([lat, lng]) => `${lat.toFixed(6)},${lng.toFixed(6)}`)
    .join(';');
}

/**
 * Parse serialized "lat,lng;lat,lng;..." path string back into coordinate pairs.
 */
export function parsePathPoints(raw: string): Array<[number, number]> {
  const text = (raw || '').trim();
  if (!text) return [];
  const out: Array<[number, number]> = [];
  for (const seg of text.split(';')) {
    const parts = seg.split(',');
    if (parts.length !== 2) continue;
    const lat = Number(parts[0].trim());
    const lng = Number(parts[1].trim());
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
    ) {
      out.push([lat, lng]);
    }
  }
  return out;
}

/**
 * Total walking distance along a recorded polyline in meters.
 */
export function computePolylineLengthMeters(points: Array<[number, number]>): number {
  if (!points || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += computeDistanceMeters(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  }
  return total;
}

/**
 * Downsample long trails while preserving exact start and destination points.
 */
export function simplifyPathPoints(
  points: Array<[number, number]>,
  maxPoints = 100
): Array<[number, number]> {
  if (points.length <= maxPoints) return points;
  const result: Array<[number, number]> = [points[0]];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    result.push(points[Math.round(i * step)]);
  }
  result.push(points[points.length - 1]);
  return result;
}

export function formatDurationMmSs(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

import type { PathCheckpoint, PathTurnType } from '../types';

const VALID_TURNS = new Set<PathTurnType>([
  'start',
  'left',
  'right',
  'straight',
  'row',
  'landmark',
]);

export const TURN_LABELS_VI: Record<PathTurnType, string> = {
  start: 'Xuất phát',
  left: 'Rẽ trái',
  right: 'Rẽ phải',
  straight: 'Đi thẳng',
  row: 'Vào hàng mộ',
  landmark: 'Mốc nhận diện',
};

export function serializeCheckpoints(checkpoints: PathCheckpoint[]): string {
  if (!checkpoints || checkpoints.length === 0) return '';
  const clean = checkpoints.slice(0, 20).map((cp) => ({
    lat: Number(cp.lat.toFixed(6)),
    lng: Number(cp.lng.toFixed(6)),
    turn: cp.turn,
    label: cp.label.trim().slice(0, 90),
  }));
  return JSON.stringify(clean);
}

export function parseCheckpoints(raw: string): PathCheckpoint[] {
  const text = (raw || '').trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item): PathCheckpoint | null => {
        const lat = Number(item?.lat);
        const lng = Number(item?.lng);
        const turn: PathTurnType = VALID_TURNS.has(item?.turn) ? item.turn : 'landmark';
        const label = typeof item?.label === 'string' ? item.label.trim().slice(0, 90) : '';
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          Math.abs(lat) > 90 ||
          Math.abs(lng) > 180
        ) {
          return null;
        }
        return { lat, lng, turn, label };
      })
      .filter((x): x is PathCheckpoint => Boolean(x));
  } catch {
    return [];
  }
}

/**
 * Compress a user-captured grave/headstone photo into a compact JPEG data URL (<= 40,000 chars)
 * so it stores safely in a single Google Sheets cell AND works 100% offline in the cemetery.
 */
export async function compressGravePhoto(file: File, maxChars = 40000): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');

  const widths = [480, 380, 300, 240];
  const qualities = [0.68, 0.54, 0.42, 0.32];

  for (const maxW of widths) {
    const scale = Math.min(1, maxW / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      if (dataUrl.length <= maxChars) {
        bitmap.close();
        return dataUrl;
      }
    }
  }

  const fallback = canvas.toDataURL('image/jpeg', 0.25);
  bitmap.close();
  if (fallback.length > 48000) {
    throw new Error('Ảnh quá lớn để lưu trực tiếp — vui lòng chụp ảnh khác hoặc giảm độ phân giải.');
  }
  return fallback;
}
