import React, { useEffect, useMemo, useState } from 'react';
import { Compass, Crosshair, Navigation, Radar, Smartphone } from 'lucide-react';
import type { GraveRecord, UserPosition } from '../types';
import {
  computeBearingDegrees,
  computeDistanceMeters,
  computeLocalOffsetMeters,
  formatCardinalVi,
  formatDistanceVi,
} from '../utils/geo';

interface CompassRadarProps {
  selectedGrave: GraveRecord | null;
  allGraves: GraveRecord[];
  userPosition: UserPosition | null;
  gpsLoading: boolean;
  gpsError: string | null;
  onRequestGps: () => void;
  onSelectGrave: (id: string) => void;
}

type OrientationEventWithWebkit = DeviceOrientationEvent & {
  webkitCompassHeading?: number;
};

export function CompassRadar({
  selectedGrave,
  allGraves,
  userPosition,
  gpsLoading,
  gpsError,
  onRequestGps,
  onSelectGrave,
}: CompassRadarProps) {
  const [deviceHeading, setDeviceHeading] = useState<number | null>(null);
  const [compassActive, setCompassActive] = useState(false);
  const [compassNote, setCompassNote] = useState<string | null>(null);

  useEffect(() => {
    if (!compassActive) return;

    const handleOrientation = (event: DeviceOrientationEvent) => {
      const ev = event as OrientationEventWithWebkit;
      if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading)) {
        setDeviceHeading(ev.webkitCompassHeading);
      } else if (typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
        setDeviceHeading((360 - ev.alpha) % 360);
      }
    };

    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
    window.addEventListener('deviceorientation', handleOrientation, true);

    return () => {
      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, [compassActive]);

  const enableCompass = async () => {
    setCompassNote(null);
    try {
      const DeviceOrientationCtor = window.DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof DeviceOrientationCtor?.requestPermission === 'function') {
        const res = await DeviceOrientationCtor.requestPermission();
        if (res !== 'granted') {
          setCompassNote('Trình duyệt chưa cấp quyền la bàn. Hướng mũi tên vẫn hiển thị theo hướng Bắc thực.');
          return;
        }
      }
      setCompassActive(true);
    } catch {
      setCompassNote('Thiết bị này không hỗ trợ cảm biến la bàn trực tiếp; hiển thị theo hướng Bắc thực.');
    }
  };

  const distanceM = useMemo(() => {
    if (!selectedGrave || !userPosition) return null;
    return computeDistanceMeters(
      userPosition.lat,
      userPosition.lng,
      selectedGrave.latitude,
      selectedGrave.longitude
    );
  }, [selectedGrave, userPosition]);

  const bearingDeg = useMemo(() => {
    if (!selectedGrave || !userPosition) return null;
    return computeBearingDegrees(
      userPosition.lat,
      userPosition.lng,
      selectedGrave.latitude,
      selectedGrave.longitude
    );
  }, [selectedGrave, userPosition]);

  const activeHeading = deviceHeading ?? userPosition?.heading ?? null;
  const arrowRotation =
    bearingDeg === null
      ? 0
      : activeHeading !== null
        ? (bearingDeg - activeHeading + 360) % 360
        : bearingDeg;

  // Build relative plot centered on user position (or selected grave if no GPS yet)
  const plotData = useMemo(() => {
    const originLat = userPosition?.lat ?? selectedGrave?.latitude ?? allGraves[0]?.latitude ?? 21.0285;
    const originLng = userPosition?.lng ?? selectedGrave?.longitude ?? allGraves[0]?.longitude ?? 105.8542;

    const points = allGraves.map((g) => {
      const offset = computeLocalOffsetMeters(originLat, originLng, g.latitude, g.longitude);
      const dist = Math.hypot(offset.east, offset.north);
      return { grave: g, east: offset.east, north: offset.north, dist };
    });

    const focusedDist =
      selectedGrave && userPosition
        ? computeDistanceMeters(
            userPosition.lat,
            userPosition.lng,
            selectedGrave.latitude,
            selectedGrave.longitude
          )
        : Math.max(...points.map((p) => p.dist), 25);

    const maxRange = Math.max(25, Math.min(Math.max(focusedDist * 1.35, 30), 2000));
    return { points, maxRange, centeredOnUser: Boolean(userPosition) };
  }, [allGraves, selectedGrave, userPosition]);

  const proximityInfo = useMemo(() => {
    if (distanceM === null) {
      return {
        cls: 'proximity-far',
        text: 'Bật định vị GPS để đo khoảng cách và hướng đi tới mộ.',
      };
    }
    if (distanceM <= 8) {
      return {
        cls: 'proximity-arrived',
        text: 'Bạn đang ở ngay vị trí phần mộ! Hãy đối chiếu mốc nhận diện.',
      };
    }
    if (distanceM <= 30) {
      return {
        cls: 'proximity-near',
        text: 'Rất gần rồi — đi chậm và nhìn theo các mốc nhận diện xung quanh.',
      };
    }
    return {
      cls: 'proximity-far',
      text: `Đi về hướng ${formatCardinalVi(bearingDeg ?? 0)} (${Math.round(bearingDeg ?? 0)}°) khoảng ${formatDistanceVi(distanceM)}.`,
    };
  }, [distanceM, bearingDeg]);

  return (
    <div className="radar-shell">
      <div className="compass-panel">
        <div className="compass-dial" aria-label="La bàn định hướng tới mộ">
          <span className="compass-cardinal n">B</span>
          <span className="compass-cardinal e">Đ</span>
          <span className="compass-cardinal s">N</span>
          <span className="compass-cardinal w">T</span>

          <div
            className="compass-arrow-wrap"
            style={{ transform: `rotate(${arrowRotation}deg)` }}
          >
            <svg width="96" height="96" viewBox="0 0 96 96" fill="none">
              <circle cx="48" cy="48" r="42" stroke="#d4cbb9" strokeDasharray="4 4" />
              {selectedGrave && userPosition ? (
                <>
                  <path
                    d="M48 10L62 52L48 44L34 52L48 10Z"
                    fill="#1b4d3e"
                  />
                  <path
                    d="M48 86L38 56L48 61L58 56L48 86Z"
                    fill="#c8bba5"
                  />
                  <circle cx="48" cy="48" r="6" fill="#b37829" stroke="#ffffff" strokeWidth="2" />
                </>
              ) : (
                <circle cx="48" cy="48" r="8" fill="#c8bba5" />
              )}
            </svg>
          </div>
        </div>

        <div className="distance-big mono">
          {distanceM !== null ? formatDistanceVi(distanceM) : '—'}
        </div>
        <div className="bearing-sub">
          {bearingDeg !== null
            ? `Hướng ${formatCardinalVi(bearingDeg)} · ${Math.round(bearingDeg)}°`
            : selectedGrave
              ? 'Chưa có tín hiệu GPS của bạn'
              : 'Chọn một phần mộ để dẫn đường'}
        </div>

        <div className={`proximity-banner ${proximityInfo.cls}`}>{proximityInfo.text}</div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12, justifyContent: 'center' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRequestGps} disabled={gpsLoading}>
            <Crosshair size={15} />
            {gpsLoading ? 'Đang định vị...' : 'Cập nhật GPS'}
          </button>
          {!compassActive && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={enableCompass}>
              <Compass size={15} />
              Xoay theo la bàn
            </button>
          )}
        </div>

        {compassActive && (
          <div style={{ marginTop: 8, fontSize: '0.75rem', color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Smartphone size={13} />
            {activeHeading !== null
              ? `La bàn đang bật (${Math.round(activeHeading)}°)`
              : 'Đang chờ cảm biến hướng thiết bị...'}
          </div>
        )}
        {compassNote && (
          <div style={{ marginTop: 8, fontSize: '0.75rem', color: 'var(--ink-muted)' }}>{compassNote}</div>
        )}
        {gpsError && (
          <div role="alert" style={{ marginTop: 8, fontSize: '0.78rem', color: 'var(--danger)' }}>
            {gpsError}
          </div>
        )}
      </div>

      <div className="radar-plot-wrap">
        <div className="radar-plot-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Radar size={18} color="var(--primary)" />
            <strong style={{ fontSize: '0.94rem' }}>Sơ đồ khoảng cách nội khu (hướng Bắc lên trên)</strong>
          </div>
          <span className="badge-stone mono">
            Bán kính: {formatDistanceVi(plotData.maxRange)}
          </span>
        </div>

        <svg className="radar-svg" viewBox="-160 -150 320 300" role="img" aria-label="Sơ đồ vị trí các phần mộ xung quanh">
          {/* Concentric rings */}
          {[0.33, 0.66, 1].map((ratio) => (
            <g key={ratio}>
              <circle
                cx="0"
                cy="0"
                r={125 * ratio}
                fill="none"
                stroke="rgba(248, 245, 238, 0.16)"
                strokeDasharray={ratio === 1 ? undefined : '4 4'}
              />
              <text
                x="4"
                y={-125 * ratio + 12}
                fill="rgba(248, 245, 238, 0.62)"
                fontSize="9"
              >
                {formatDistanceVi(plotData.maxRange * ratio)}
              </text>
            </g>
          ))}

          {/* Axes */}
          <line x1="-132" y1="0" x2="132" y2="0" stroke="rgba(248,245,238,0.14)" />
          <line x1="0" y1="-132" x2="0" y2="132" stroke="rgba(248,245,238,0.14)" />
          <text x="0" y="-136" textAnchor="middle" fill="#f5d59e" fontSize="11" fontWeight="700">
            BẮC (N)
          </text>
          <text x="0" y="146" textAnchor="middle" fill="rgba(248,245,238,0.55)" fontSize="10">
            NAM
          </text>
          <text x="142" y="4" textAnchor="middle" fill="rgba(248,245,238,0.55)" fontSize="10">
            Đ
          </text>
          <text x="-142" y="4" textAnchor="middle" fill="rgba(248,245,238,0.55)" fontSize="10">
            T
          </text>

          {/* Line from user to selected grave */}
          {plotData.points.map(({ grave, east, north }) => {
            if (selectedGrave?.id !== grave.id) return null;
            const scale = 125 / plotData.maxRange;
            const clampedDist = Math.hypot(east, north);
            const factor = clampedDist > plotData.maxRange ? plotData.maxRange / clampedDist : 1;
            const x = east * factor * scale;
            const y = -north * factor * scale;
            return (
              <line
                key={`line-${grave.id}`}
                x1="0"
                y1="0"
                x2={x}
                y2={y}
                stroke="#f5c66d"
                strokeWidth="2.2"
                strokeDasharray="6 4"
              />
            );
          })}

          {/* Origin marker */}
          <circle cx="0" cy="0" r="11" fill="rgba(96, 198, 255, 0.25)" />
          <circle cx="0" cy="0" r="5.5" fill="#4cc3ff" stroke="#ffffff" strokeWidth="2" />
          <text x="10" y="15" fill="#bfe9ff" fontSize="9.5" fontWeight="600">
            {plotData.centeredOnUser ? 'Vị trí của bạn' : 'Tâm sơ đồ'}
          </text>

          {/* Grave markers */}
          {plotData.points.map(({ grave, east, north }) => {
            const scale = 125 / plotData.maxRange;
            const dist = Math.hypot(east, north);
            const clamped = dist > plotData.maxRange;
            const factor = clamped ? plotData.maxRange / dist : 1;
            const x = east * factor * scale;
            const y = -north * factor * scale;
            const isSelected = selectedGrave?.id === grave.id;
            return (
              <g
                key={grave.id}
                transform={`translate(${x}, ${y})`}
                style={{ cursor: 'pointer' }}
                onClick={() => onSelectGrave(grave.id)}
              >
                {isSelected && <circle r="13" fill="rgba(245, 198, 109, 0.28)" />}
                <circle
                  r={isSelected ? 7.5 : 5.5}
                  fill={isSelected ? '#f5b841' : '#e5dfd2'}
                  stroke="#132d25"
                  strokeWidth="2"
                />
                <text
                  x="10"
                  y="-4"
                  fill={isSelected ? '#ffe5a8' : '#e4efe9'}
                  fontSize={isSelected ? '10.5' : '9.5'}
                  fontWeight={isSelected ? '700' : '500'}
                >
                  {grave.fullName.length > 20 ? `${grave.fullName.slice(0, 20)}…` : grave.fullName}
                </text>
              </g>
            );
          })}
        </svg>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Navigation size={14} color="var(--accent)" />
            Chạm vào từng chấm sáng trên sơ đồ để đổi phần mộ cần dẫn đường.
          </span>
          {userPosition && (
            <span className="mono">Sai số GPS: ±{Math.round(userPosition.accuracy)}m</span>
          )}
        </div>
      </div>
    </div>
  );
}
