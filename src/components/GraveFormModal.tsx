import React, { useEffect, useRef, useState } from 'react';
import { Camera, Crosshair, Link2, MapPin, Save, Sparkles, Target, Trash2, X } from 'lucide-react';
import {
  RELATIONSHIPS,
  type GraveFormInput,
  type GraveRecord,
  type PathCheckpoint,
  type Relationship,
  type UserPosition,
} from '../types';
import {
  compressGravePhoto,
  computePolylineLengthMeters,
  formatDistanceVi,
  parseCoordinateInput,
} from '../utils/geo';
import { parseLunarDayMonthText } from '../utils/lunar';
import { formatUserFriendlyFirestoreError } from '../firebase';

const FACING_DIRECTIONS = [
  'Đông',
  'Tây',
  'Nam',
  'Bắc',
  'Đông Nam',
  'Đông Bắc',
  'Tây Nam',
  'Tây Bắc',
] as const;

interface GraveFormModalProps {
  initialRecord?: GraveRecord | null;
  initialCoords?: { lat: number; lng: number; accuracy?: number } | null;
  initialPathPoints?: Array<[number, number]> | null;
  initialCheckpoints?: PathCheckpoint[] | null;
  userPosition: UserPosition | null;
  isSignedIn: boolean;
  onClose: () => void;
  onSubmit: (data: GraveFormInput) => Promise<void>;
}

export function GraveFormModal({
  initialRecord,
  initialCoords,
  initialPathPoints,
  initialCheckpoints,
  userPosition,
  isSignedIn,
  onClose,
  onSubmit,
}: GraveFormModalProps) {
  const [fullName, setFullName] = useState(initialRecord?.fullName ?? '');
  const [relationship, setRelationship] = useState<Relationship>(
    initialRecord?.relationship ?? 'Ông nội'
  );
  const [cemeteryName, setCemeteryName] = useState(initialRecord?.cemeteryName ?? '');
  const [plotLocation, setPlotLocation] = useState(initialRecord?.plotLocation ?? '');
  const [facingDirection, setFacingDirection] = useState(initialRecord?.facingDirection ?? '');
  const [lunarAnniversary, setLunarAnniversary] = useState(initialRecord?.lunarAnniversary ?? '');
  const [autoRemind, setAutoRemind] = useState(!initialRecord);
  const [remindDaysBefore, setRemindDaysBefore] = useState(7);
  const [birthDeathYears, setBirthDeathYears] = useState(initialRecord?.birthDeathYears ?? '');
  const [landmarks, setLandmarks] = useState(initialRecord?.landmarks ?? '');
  const [notes, setNotes] = useState(initialRecord?.notes ?? '');
  const [address, setAddress] = useState(initialRecord?.address ?? '');
  const [pathPoints] = useState<Array<[number, number]>>(
    () => initialPathPoints ?? initialRecord?.pathPoints ?? []
  );
  const [checkpoints] = useState<PathCheckpoint[]>(
    () => initialCheckpoints ?? initialRecord?.checkpoints ?? []
  );
  const [photoDataUrl, setPhotoDataUrl] = useState(initialRecord?.photoDataUrl ?? '');
  const [photoProcessing, setPhotoProcessing] = useState(false);

  const startLat = initialRecord?.latitude ?? initialCoords?.lat ?? userPosition?.lat ?? '';
  const startLng = initialRecord?.longitude ?? initialCoords?.lng ?? userPosition?.lng ?? '';
  const [latStr, setLatStr] = useState(startLat === '' ? '' : Number(startLat).toFixed(6));
  const [lngStr, setLngStr] = useState(startLng === '' ? '' : Number(startLng).toFixed(6));
  const [accuracyMeters, setAccuracyMeters] = useState<number>(
    initialRecord?.accuracyMeters ?? initialCoords?.accuracy ?? userPosition?.accuracy ?? 0
  );

  const [pasteInput, setPasteInput] = useState('');
  const [capturingGps, setCapturingGps] = useState(false);
  const [averagingGps, setAveragingGps] = useState(false);
  const [avgProgress, setAvgProgress] = useState<{
    count: number;
    target: number;
    bestAcc: number;
  } | null>(null);
  const avgWatchIdRef = useRef<number | null>(null);
  const avgTimerRef = useRef<number | null>(null);
  const avgSamplesRef = useRef<Array<{ lat: number; lng: number; acc: number }>>([]);

  const [geocoding, setGeocoding] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(() => {
    if (!initialRecord && initialPathPoints && initialPathPoints.length >= 2) {
      const cpCount = initialCheckpoints?.length ?? 0;
      const cpText = cpCount > 0 ? ` và ${cpCount} mốc rẽ chi tiết` : '';
      return `Đã ghi xong đường đi dài ${formatDistanceVi(
        computePolylineLengthMeters(initialPathPoints)
      )} (${initialPathPoints.length} điểm${cpText}) và khóa tọa độ điểm đến!`;
    }
    if (!initialRecord && initialCoords) {
      const accText =
        initialCoords.accuracy && initialCoords.accuracy > 0
          ? ` (sai số ±${Math.round(initialCoords.accuracy)}m)`
          : '';
      return `Đã khóa tọa độ ${initialCoords.lat.toFixed(6)}, ${initialCoords.lng.toFixed(6)}${accText}. Bạn có thể bấm "Đo gộp GPS siêu chính xác" hoặc nhập họ tên rồi Lưu!`;
    }
    return null;
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const clearAvgTimers = () => {
    if (avgWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(avgWatchIdRef.current);
      avgWatchIdRef.current = null;
    }
    if (avgTimerRef.current !== null) {
      window.clearTimeout(avgTimerRef.current);
      avgTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearAvgTimers();
    };
  }, []);

  const finalizeAveragingGps = (apply: boolean) => {
    clearAvgTimers();
    const samples = avgSamplesRef.current;
    setAveragingGps(false);
    setAvgProgress(null);

    if (!apply) {
      setStatusMessage('Đã dừng đo gộp GPS.');
      return;
    }

    if (samples.length === 0) {
      setErrorMessage(
        'Chưa thu được tín hiệu GPS ổn định. Hãy đứng ngoài trời thoáng (tránh tán cây rậm) rồi thử lại.'
      );
      return;
    }

    // Filter out extreme outliers if we have better samples
    const minAcc = Math.min(...samples.map((s) => s.acc));
    const usable =
      samples.length >= 3
        ? samples.filter((s) => s.acc <= Math.max(minAcc * 2.2, 20))
        : samples;
    const pool = usable.length > 0 ? usable : samples;

    let sumW = 0;
    let sumLat = 0;
    let sumLng = 0;
    for (const s of pool) {
      const clampedAcc = Math.max(s.acc, 1.5);
      const w = 1 / (clampedAcc * clampedAcc);
      sumW += w;
      sumLat += s.lat * w;
      sumLng += s.lng * w;
    }

    const avgLat = sumLat / sumW;
    const avgLng = sumLng / sumW;
    const estAcc = Math.max(1, Math.round(minAcc));

    setLatStr(avgLat.toFixed(6));
    setLngStr(avgLng.toFixed(6));
    setAccuracyMeters(estAcc);
    setStatusMessage(
      `Đã gộp ${pool.length} mẫu vệ tinh GPS (tốt nhất ±${estAcc}m). Sau khi lưu bạn vẫn có thể kéo chỉnh ghim trên ảnh vệ tinh 22x!`
    );
  };

  const handleStartHighPrecisionGps = () => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!navigator.geolocation) {
      setErrorMessage('Trình duyệt không hỗ trợ định vị GPS.');
      return;
    }
    clearAvgTimers();
    const TARGET_SAMPLES = 6;
    avgSamplesRef.current = [];
    setAveragingGps(true);
    setAvgProgress({ count: 0, target: TARGET_SAMPLES, bestAcc: 0 });
    setStatusMessage('Đứng yên ngay trước bia mộ khoảng 6 giây để máy gom nhiều mẫu GPS chuẩn nhất...');

    avgWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const acc = Math.round(pos.coords.accuracy || 15);
        avgSamplesRef.current.push({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          acc: Math.max(acc, 1),
        });
        const bestAcc = Math.min(...avgSamplesRef.current.map((s) => s.acc));
        const count = avgSamplesRef.current.length;
        setAvgProgress({ count, target: TARGET_SAMPLES, bestAcc });

        if (count >= TARGET_SAMPLES) {
          finalizeAveragingGps(true);
        }
      },
      (err) => {
        if (avgSamplesRef.current.length > 0) {
          finalizeAveragingGps(true);
          return;
        }
        clearAvgTimers();
        setAveragingGps(false);
        setAvgProgress(null);
        setErrorMessage(
          err.code === err.PERMISSION_DENIED
            ? 'Bạn chưa cấp quyền vị trí cho trình duyệt. Hãy cho phép truy cập GPS hoặc dán tọa độ bên dưới.'
            : 'Không thể lấy tín hiệu GPS lúc này. Hãy thử lại ngoài trời thoáng.'
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );

    avgTimerRef.current = window.setTimeout(() => {
      finalizeAveragingGps(true);
    }, 7500);
  };

  const handleCaptureGps = () => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!navigator.geolocation) {
      setErrorMessage('Trình duyệt không hỗ trợ định vị GPS.');
      return;
    }
    setCapturingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatStr(pos.coords.latitude.toFixed(6));
        setLngStr(pos.coords.longitude.toFixed(6));
        const acc = Math.round(pos.coords.accuracy || 0);
        setAccuracyMeters(acc);
        setCapturingGps(false);
        if (acc > 20) {
          setStatusMessage(
            `Đã lấy tọa độ nhanh (sai số ±${acc}m). Khi nhiều mộ sát nhau, nên bấm "Đo gộp GPS siêu chính xác" để giảm lệch.`
          );
        } else {
          setStatusMessage(`Đã khóa tọa độ GPS chính xác cao (sai số ±${acc}m).`);
        }
      },
      (err) => {
        setCapturingGps(false);
        setErrorMessage(
          err.code === err.PERMISSION_DENIED
            ? 'Bạn chưa cấp quyền vị trí cho trình duyệt. Hãy cho phép truy cập GPS hoặc dán tọa độ bên dưới.'
            : 'Không thể lấy tín hiệu GPS lúc này. Hãy thử lại ngoài trời hoặc nhập tọa độ thủ công.'
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMessage(null);
    setPhotoProcessing(true);
    try {
      const compressed = await compressGravePhoto(file, 40000);
      setPhotoDataUrl(compressed);
      setStatusMessage('Đã nén gọn ảnh nhận diện bia mộ — sẽ tự hiện ra khi bạn đi tới gần mộ 18m!');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể xử lý ảnh này. Hãy chọn ảnh chụp khác.'
      );
    } finally {
      setPhotoProcessing(false);
    }
  };

  const handleApplyPaste = () => {
    const parsed = parseCoordinateInput(pasteInput);
    if (!parsed) {
      setErrorMessage(
        'Không nhận diện được tọa độ. Ví dụ hợp lệ: 21.028511, 105.854221 hoặc đường link Google Maps.'
      );
      return;
    }
    setErrorMessage(null);
    setLatStr(parsed.lat.toFixed(6));
    setLngStr(parsed.lng.toFixed(6));
    setAccuracyMeters(0);
    setPasteInput('');
    setStatusMessage('Đã trích xuất tọa độ thành công.');
  };

  const handleReverseGeocode = async () => {
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setErrorMessage('Cần có tọa độ vĩ độ và kinh độ trước khi tra cứu địa chỉ.');
      return;
    }
    setGeocoding(true);
    setErrorMessage(null);
    try {
      const resp = await fetch(
        `/api/reverse-geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
      );
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        setStatusMessage(
          data?.error || 'Chưa tra cứu được địa chỉ tự động — bạn có thể tự gõ tên xã/huyện.'
        );
        return;
      }
      const formatted = data?.results?.[0]?.formattedAddress;
      if (formatted) {
        setAddress(String(formatted).slice(0, 240));
        setStatusMessage('Đã điền địa chỉ theo tọa độ.');
      } else {
        setStatusMessage('Không tìm thấy tên địa chỉ cụ thể cho tọa độ này.');
      }
    } catch {
      setStatusMessage('Không thể tra cứu địa chỉ tự động lúc này.');
    } finally {
      setGeocoding(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setErrorMessage('Vui lòng nhập họ tên hoặc danh xưng người đã khuất.');
      return;
    }

    const lat = Number(latStr.trim().replace(',', '.'));
    const lng = Number(lngStr.trim().replace(',', '.'));
    if (
      !latStr.trim() ||
      !lngStr.trim() ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      setErrorMessage(
        'Vui lòng bấm "Đo gộp GPS siêu chính xác" hoặc nhập tọa độ vĩ độ/kinh độ hợp lệ.'
      );
      return;
    }

    setSaving(true);
    try {
      const parsedLunar = !initialRecord && autoRemind ? parseLunarDayMonthText(lunarAnniversary) : null;
      await onSubmit({
        fullName: trimmedName.slice(0, 120),
        relationship,
        cemeteryName: cemeteryName.trim().slice(0, 160),
        plotLocation: plotLocation.trim().slice(0, 120),
        facingDirection: facingDirection.trim().slice(0, 40),
        lunarAnniversary: lunarAnniversary.trim().slice(0, 40),
        birthDeathYears: birthDeathYears.trim().slice(0, 40),
        landmarks: landmarks.trim().slice(0, 600),
        notes: notes.trim().slice(0, 600),
        address: address.trim().slice(0, 240),
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
        accuracyMeters: Math.max(0, Math.min(100000, Math.round(accuracyMeters || 0))),
        pathPoints,
        checkpoints,
        photoDataUrl,
        ...(parsedLunar
          ? {
              autoCreateAnniversary: {
                lunarDay: parsedLunar.day,
                lunarMonth: parsedLunar.month,
                remindDaysBefore,
              },
            }
          : {}),
      });
    } catch (err) {
      setErrorMessage(
        formatUserFriendlyFirestoreError(err, 'Không thể lưu thông tin lúc này. Vui lòng thử lại.')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="grave-form-title">
      <div className="modal-sheet">
        <div className="modal-header">
          <h2 id="grave-form-title">
            {initialRecord ? 'Chỉnh sửa vị trí mộ' : 'Lưu vị trí phần mộ mới'}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} style={{ display: 'contents' }}>
          <div className="modal-body">
            {/* Step 1: GPS Location */}
            <div className="gps-capture-box">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <strong style={{ color: 'var(--primary)', fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <MapPin size={17} />
                  1. Tọa độ phần mộ (GPS)
                </strong>
                {accuracyMeters > 0 && (
                  <span className="badge-jade mono">Sai số ±{accuracyMeters}m</span>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {averagingGps ? (
                  <button
                    type="button"
                    className="btn btn-accent"
                    onClick={() => finalizeAveragingGps(true)}
                    style={{ flex: 1, minWidth: 200 }}
                  >
                    <Target size={18} />
                    {avgProgress && avgProgress.count > 0
                      ? `Đang gom mẫu ${avgProgress.count}/${avgProgress.target} (±${avgProgress.bestAcc}m) · Bấm để khóa ngay`
                      : 'Đang gom mẫu vệ tinh GPS (~6 giây)...'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleStartHighPrecisionGps}
                    disabled={capturingGps}
                    style={{ flex: 1, minWidth: 200 }}
                  >
                    <Target size={18} />
                    Đo gộp GPS siêu chính xác (~6s)
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCaptureGps}
                  disabled={capturingGps || averagingGps}
                  title="Lấy nhanh 1 lần tín hiệu GPS"
                >
                  <Crosshair size={16} />
                  {capturingGps ? 'Đang lấy...' : 'Lấy nhanh'}
                </button>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="grave-lat">Vĩ độ (Latitude) *</label>
                  <input
                    id="grave-lat"
                    className="input mono"
                    type="text"
                    inputMode="decimal"
                    placeholder="21.028511"
                    value={latStr}
                    onChange={(e) => {
                      setLatStr(e.target.value);
                      setAccuracyMeters(0);
                    }}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="grave-lng">Kinh độ (Longitude) *</label>
                  <input
                    id="grave-lng"
                    className="input mono"
                    type="text"
                    inputMode="decimal"
                    placeholder="105.854221"
                    value={lngStr}
                    onChange={(e) => {
                      setLngStr(e.target.value);
                      setAccuracyMeters(0);
                    }}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  className="input"
                  placeholder="Hoặc dán link Google Maps / cặp tọa độ (vd: 21.0285, 105.8542)"
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleApplyPaste}
                  disabled={!pasteInput.trim()}
                >
                  <Link2 size={15} />
                  Dán
                </button>
              </div>

              {statusMessage && (
                <div style={{ fontSize: '0.8rem', color: 'var(--primary)' }}>{statusMessage}</div>
              )}
            </div>

            {/* Step 2: Deceased & Cemetery Details */}
            <div className="form-grid">
              <div className="field">
                <label htmlFor="grave-name">Họ tên / Danh xưng *</label>
                <input
                  id="grave-name"
                  className="input"
                  type="text"
                  maxLength={120}
                  placeholder="Vd: Ông nội Nguyễn Văn An"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="grave-rel">Vai vế / Mối quan hệ</label>
                <select
                  id="grave-rel"
                  className="select"
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value as Relationship)}
                >
                  {RELATIONSHIPS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="grave-cemetery">Tên nghĩa trang / Khu mộ</label>
                <input
                  id="grave-cemetery"
                  className="input"
                  type="text"
                  maxLength={160}
                  placeholder="Vd: Nghĩa trang nhân dân xã Tân Lập"
                  value={cemeteryName}
                  onChange={(e) => setCemeteryName(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="grave-plot">Khu / Hàng / Số mộ</label>
                <input
                  id="grave-plot"
                  className="input"
                  type="text"
                  maxLength={120}
                  placeholder="Vd: Khu B · Hàng 4 · Mộ thứ 3 từ lối vào"
                  value={plotLocation}
                  onChange={(e) => setPlotLocation(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="grave-facing">Hướng bia mộ (nhận diện 5m cuối)</label>
                <select
                  id="grave-facing"
                  className="select"
                  value={facingDirection}
                  onChange={(e) => setFacingDirection(e.target.value)}
                >
                  <option value="">-- Chưa chọn --</option>
                  {FACING_DIRECTIONS.map((dir) => (
                    <option key={dir} value={dir}>
                      Quay hướng {dir}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="grave-lunar">Ngày giỗ (Âm lịch)</label>
                <input
                  id="grave-lunar"
                  className="input"
                  type="text"
                  maxLength={40}
                  placeholder="Vd: 15/08 Âm lịch"
                  value={lunarAnniversary}
                  onChange={(e) => setLunarAnniversary(e.target.value)}
                />
                {!initialRecord && parseLunarDayMonthText(lunarAnniversary) && (
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4, fontSize: '0.78rem', color: 'var(--primary)' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={autoRemind}
                        onChange={(e) => setAutoRemind(e.target.checked)}
                      />
                      Tự động nhắc trước
                    </label>
                    {autoRemind && (
                      <select
                        aria-label="Số ngày nhắc trước"
                        value={remindDaysBefore}
                        onChange={(e) => setRemindDaysBefore(Number(e.target.value))}
                        style={{ borderRadius: 6, border: '1px solid var(--border-strong)', padding: '2px 6px', fontSize: '0.78rem' }}
                      >
                        <option value={3}>3 ngày</option>
                        <option value={7}>7 ngày</option>
                        <option value={14}>14 ngày</option>
                      </select>
                    )}
                  </div>
                )}
              </div>

              <div className="field">
                <label htmlFor="grave-years">Năm sinh – Năm mất</label>
                <input
                  id="grave-years"
                  className="input"
                  type="text"
                  maxLength={40}
                  placeholder="Vd: 1932 – 2018"
                  value={birthDeathYears}
                  onChange={(e) => setBirthDeathYears(e.target.value)}
                />
              </div>

              <div className="field full">
                <label htmlFor="grave-photo">Ảnh chụp bia mộ &amp; khung cảnh xung quanh (chống nhầm khi nhiều mộ sát nhau)</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <label
                    htmlFor="grave-photo"
                    className="btn btn-secondary btn-sm"
                    style={{ cursor: 'pointer' }}
                  >
                    <Camera size={15} />
                    {photoProcessing
                      ? 'Đang nén ảnh...'
                      : photoDataUrl
                        ? 'Chụp / Đổi ảnh khác'
                        : 'Chụp ảnh bia mộ hoặc chọn ảnh'}
                  </label>
                  <input
                    id="grave-photo"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoSelected}
                    disabled={photoProcessing}
                    style={{ display: 'none' }}
                  />
                  {photoDataUrl && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setPhotoDataUrl('')}
                    >
                      <Trash2 size={14} />
                      Xóa ảnh
                    </button>
                  )}
                </div>
                {photoDataUrl && (
                  <img
                    src={photoDataUrl}
                    alt="Ảnh nhận diện phần mộ"
                    className="grave-photo-preview"
                  />
                )}
                <span className="field-hint">
                  Ảnh sẽ tự nén gọn để lưu trong Google Sheets và tự hiện ra khi bạn đi tới sát mộ (dưới 18m) kể cả khi mất sóng.
                </span>
              </div>

              <div className="field full">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <label htmlFor="grave-address">Địa chỉ (xã / huyện / tỉnh)</label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleReverseGeocode}
                    disabled={geocoding || !latStr || !lngStr}
                    style={{ minHeight: 28, padding: '0 8px' }}
                  >
                    <Sparkles size={13} />
                    {geocoding ? 'Đang tra...' : 'Tự điền từ tọa độ'}
                  </button>
                </div>
                <input
                  id="grave-address"
                  className="input"
                  type="text"
                  maxLength={240}
                  placeholder="Vd: Thôn Đông, Xã Tân Lập, Huyện Đan Phượng, Hà Nội"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>

              <div className="field full">
                <label htmlFor="grave-landmarks">Mốc nhận diện xung quanh (rất hữu ích khi tìm)</label>
                <textarea
                  id="grave-landmarks"
                  className="textarea"
                  rows={3}
                  maxLength={600}
                  placeholder="Vd: Đi từ cổng chính vào 50m, rẽ trái ngay gốc cây đa lớn, mộ ốp đá granite đen quay mặt hướng Đông Nam..."
                  value={landmarks}
                  onChange={(e) => setLandmarks(e.target.value)}
                />
                <span className="field-hint">
                  Ghi lại cây cối, cổng, cột điện, màu đá bia mộ giúp lần sau nhận ra ngay trong 10 giây.
                </span>
              </div>

              <div className="field full">
                <label htmlFor="grave-notes">Ghi chú thêm</label>
                <textarea
                  id="grave-notes"
                  className="textarea"
                  rows={2}
                  maxLength={600}
                  placeholder="Vd: Lần tới nhớ mang kéo cắt cỏ và 2 bó hoa cúc vàng..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            {!isSignedIn && (
              <div className="alert-banner alert-info">
                <span>
                  Khi bấm <strong>Lưu vị trí</strong>, ứng dụng sẽ mở đăng nhập Google để lưu danh sách mộ an toàn vào tài khoản riêng của bạn.
                </span>
              </div>
            )}

            {errorMessage && (
              <div role="alert" className="alert-banner alert-error">
                <span>{errorMessage}</span>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Hủy
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={16} />
              {saving
                ? 'Đang lưu...'
                : initialRecord
                  ? 'Cập nhật thay đổi'
                  : isSignedIn
                    ? 'Lưu vị trí mộ'
                    : 'Đăng nhập Google & Lưu'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
