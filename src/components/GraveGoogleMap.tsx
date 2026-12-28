import React, { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Layers, MapPin, Route as RouteIcon, Search } from 'lucide-react';
import type { GraveRecord, UserPosition } from '../types';
import { formatCoords } from '../utils/geo';

interface GraveGoogleMapProps {
  graves: GraveRecord[];
  selectedGrave: GraveRecord | null;
  userPosition: UserPosition | null;
  onSelectGrave: (id: string) => void;
  onPickCoordinates?: (lat: number, lng: number) => void;
}

interface AutocompleteSuggestion {
  placeId: string;
  text: string;
}

interface RouteSummary {
  encodedPolyline: string;
  distanceMeters: number;
  duration: string;
}

function RoutePolylineOverlay({ encodedPolyline }: { encodedPolyline: string | null }) {
  const map = useMap();
  const geometryLib = useMapsLibrary('geometry');

  useEffect(() => {
    if (!map || !geometryLib || !encodedPolyline) return;
    const path = geometryLib.encoding.decodePath(encodedPolyline);
    const polyline = new google.maps.Polyline({
      path,
      map,
      strokeColor: '#1b4d3e',
      strokeWeight: 5,
      strokeOpacity: 0.9,
    });
    const bounds = new google.maps.LatLngBounds();
    path.forEach((pt) => bounds.extend(pt));
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, 48);
    }
    return () => {
      polyline.setMap(null);
    };
  }, [map, geometryLib, encodedPolyline]);

  return null;
}

function MapViewportController({
  target,
}: {
  target: { lat: number; lng: number; zoom?: number } | null;
}) {
  const map = useMap();
  useEffect(() => {
    if (!map || !target) return;
    map.panTo({ lat: target.lat, lng: target.lng });
    if (target.zoom) {
      map.setZoom(target.zoom);
    }
  }, [map, target]);
  return null;
}

export function GraveGoogleMap({
  graves,
  selectedGrave,
  userPosition,
  onSelectGrave,
  onPickCoordinates,
}: GraveGoogleMapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const mapId = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';

  const [authError, setAuthError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [mapTypeId, setMapTypeId] = useState<'hybrid' | 'roadmap' | 'satellite'>('hybrid');
  const [infoGraveId, setInfoGraveId] = useState<string | null>(selectedGrave?.id ?? null);
  const [pickMode, setPickMode] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestion[]>([]);
  const [panTarget, setPanTarget] = useState<{ lat: number; lng: number; zoom?: number } | null>(null);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);

  const sessionTokenRef = useRef<string | null>(null);

  useEffect(() => {
    const win = window as unknown as { gm_authFailure?: () => void };
    win.gm_authFailure = () => {
      setAuthError(
        'Xác thực Google Maps thất bại (gm_authFailure). Hãy kiểm tra khóa API và giới hạn tên miền HTTP Referrer.'
      );
    };
    return () => {
      if (win.gm_authFailure) {
        delete win.gm_authFailure;
      }
    };
  }, []);

  useEffect(() => {
    if (selectedGrave) {
      setInfoGraveId(selectedGrave.id);
      setPanTarget({ lat: selectedGrave.latitude, lng: selectedGrave.longitude, zoom: 18 });
      setRouteSummary(null);
    }
  }, [selectedGrave?.id]);

  // Proxied Places Autocomplete
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        sessionTokenRef.current ??= crypto.randomUUID();
        const resp = await fetch('/api/places/autocomplete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: q, sessionToken: sessionTokenRef.current }),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok) {
          setApiError(data?.error || `Không thể tìm địa điểm (${resp.status}).`);
          setSuggestions([]);
          return;
        }
        setApiError(null);
        const list: AutocompleteSuggestion[] = (data?.suggestions ?? [])
          .map(
            (s: {
              placePrediction?: { placeId?: string; text?: { text?: string } };
            }) => ({
              placeId: s.placePrediction?.placeId ?? '',
              text: s.placePrediction?.text?.text ?? '',
            })
          )
          .filter((item: AutocompleteSuggestion) => item.placeId && item.text);
        setSuggestions(list);
      } catch {
        setApiError('Không thể kết nối máy chủ tìm kiếm địa điểm.');
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const handleSelectSuggestion = async (item: AutocompleteSuggestion) => {
    setSearchQuery(item.text);
    setSuggestions([]);
    try {
      const qs = sessionTokenRef.current
        ? `?sessionToken=${encodeURIComponent(sessionTokenRef.current)}`
        : '';
      const resp = await fetch(`/api/places/${encodeURIComponent(item.placeId)}${qs}`);
      sessionTokenRef.current = null;
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        setApiError(data?.error || `Không thể lấy chi tiết địa điểm (${resp.status}).`);
        return;
      }
      if (data?.location) {
        setApiError(null);
        setPanTarget({
          lat: data.location.latitude,
          lng: data.location.longitude,
          zoom: 17,
        });
      }
    } catch {
      setApiError('Không thể tải tọa độ địa điểm đã chọn.');
    }
  };

  const handleComputeRoute = async (travelMode: 'WALK' | 'DRIVE') => {
    if (!selectedGrave || !userPosition) {
      setApiError('Cần bật định vị GPS của bạn và chọn một phần mộ để vẽ tuyến đường.');
      return;
    }
    setLoadingRoute(true);
    setApiError(null);
    try {
      const resp = await fetch('/api/routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: { lat: userPosition.lat, lng: userPosition.lng },
          destination: { lat: selectedGrave.latitude, lng: selectedGrave.longitude },
          travelMode,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        setApiError(data?.error || `Không thể tính tuyến đường (${resp.status}).`);
        return;
      }
      const first = data?.routes?.[0];
      if (!first?.polyline?.encodedPolyline) {
        setApiError('Không tìm thấy tuyến đường bộ phù hợp tới tọa độ này.');
        return;
      }
      setRouteSummary({
        encodedPolyline: first.polyline.encodedPolyline,
        distanceMeters: Number(first.distanceMeters) || 0,
        duration: String(first.duration || ''),
      });
    } catch {
      setApiError('Lỗi mạng khi yêu cầu tuyến đường.');
    } finally {
      setLoadingRoute(false);
    }
  };

  if (!apiKey || authError) {
    return (
      <div className="map-container-shell">
        <div role="alert" className="alert-banner alert-warning">
          <div>
            <strong>Chế độ Bản đồ Vệ tinh chưa được kích hoạt khóa API</strong>
            <p style={{ margin: '6px 0 0' }}>
              {authError ??
                'Thiếu biến môi trường VITE_GOOGLE_MAPS_API_KEY. Sau khi nâng cấp dự án và cấu hình khóa Google Maps (Client Key giới hạn theo tên miền), bản đồ vệ tinh chi tiết sẽ hiển thị ngay tại đây.'}
            </p>
            <p style={{ margin: '6px 0 0', fontSize: '0.84rem' }}>
              Trong lúc này, bạn vẫn có thể dùng đầy đủ <strong>La bàn &amp; Sơ đồ GPS</strong> để dẫn đường trực tiếp ngoài nghĩa trang và nhấn nút <strong>Mở chỉ đường Google Maps</strong> bên trên.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const defaultCenter = selectedGrave
    ? { lat: selectedGrave.latitude, lng: selectedGrave.longitude }
    : userPosition
      ? { lat: userPosition.lat, lng: userPosition.lng }
      : { lat: 21.0285, lng: 105.8542 };

  const activeInfoGrave = graves.find((g) => g.id === infoGraveId) ?? null;

  return (
    <div className="map-container-shell">
      <div className="map-toolbar">
        <div className="map-search-box">
          <div className="search-row">
            <Search size={16} />
            <input
              type="text"
              className="input"
              placeholder="Tìm nghĩa trang, xã/phường..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          {suggestions.length > 0 && (
            <ul className="autocomplete-list">
              {suggestions.map((s) => (
                <li key={s.placeId}>
                  <button
                    type="button"
                    className="autocomplete-item"
                    onClick={() => handleSelectSuggestion(s)}
                  >
                    {s.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() =>
              setMapTypeId((prev) =>
                prev === 'hybrid' ? 'roadmap' : prev === 'roadmap' ? 'satellite' : 'hybrid'
              )
            }
          >
            <Layers size={15} />
            {mapTypeId === 'hybrid'
              ? 'Vệ tinh + Tên đường'
              : mapTypeId === 'satellite'
                ? 'Chỉ ảnh vệ tinh'
                : 'Bản đồ đường'}
          </button>

          {selectedGrave && userPosition && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleComputeRoute('WALK')}
              disabled={loadingRoute}
            >
              <RouteIcon size={15} />
              {loadingRoute ? 'Đang tính...' : 'Vẽ đường đi bộ'}
            </button>
          )}

          {onPickCoordinates && (
            <button
              type="button"
              className={`btn btn-sm ${pickMode ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setPickMode((v) => !v)}
            >
              <MapPin size={15} />
              {pickMode ? 'Đang chọn điểm: Chạm bản đồ' : 'Chấm vị trí mộ mới'}
            </button>
          )}
        </div>
      </div>

      {apiError && (
        <div role="alert" className="alert-banner alert-error">
          <span>{apiError}</span>
        </div>
      )}

      {routeSummary && (
        <div className="alert-banner alert-info">
          <span>
            Quãng đường ước tính:{' '}
            <strong className="mono">
              {routeSummary.distanceMeters >= 1000
                ? `${(routeSummary.distanceMeters / 1000).toFixed(2)} km`
                : `${routeSummary.distanceMeters} m`}
            </strong>
          </span>
        </div>
      )}

      <APIProvider apiKey={apiKey} language="vi" region="VN">
        <div className="map-canvas">
          <GoogleMap
            defaultCenter={defaultCenter}
            defaultZoom={selectedGrave ? 18 : 14}
            mapId={mapId}
            mapTypeId={mapTypeId}
            internalUsageAttributionIds={['gmp_git_agentskills_v1']}
            gestureHandling="greedy"
            style={{ width: '100%', height: '100%' }}
            onClick={(ev) => {
              if (pickMode && onPickCoordinates && ev.detail.latLng) {
                onPickCoordinates(ev.detail.latLng.lat, ev.detail.latLng.lng);
                setPickMode(false);
              }
            }}
          >
            <MapViewportController target={panTarget} />
            <RoutePolylineOverlay encodedPolyline={routeSummary?.encodedPolyline ?? null} />

            {userPosition && (
              <AdvancedMarker
                position={{ lat: userPosition.lat, lng: userPosition.lng }}
                title="Vị trí hiện tại của bạn"
              >
                <div
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    background: '#1a73e8',
                    border: '3px solid #ffffff',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
                  }}
                />
              </AdvancedMarker>
            )}

            {graves.map((grave) => {
              const isSelected = selectedGrave?.id === grave.id;
              return (
                <AdvancedMarker
                  key={grave.id}
                  position={{ lat: grave.latitude, lng: grave.longitude }}
                  title={grave.fullName}
                  onClick={() => {
                    onSelectGrave(grave.id);
                    setInfoGraveId(grave.id);
                  }}
                >
                  <Pin
                    background={isSelected ? '#b37829' : '#1b4d3e'}
                    borderColor={isSelected ? '#7a4f12' : '#0f3026'}
                    glyphColor="#ffffff"
                  />
                </AdvancedMarker>
              );
            })}

            {activeInfoGrave && (
              <InfoWindow
                position={{
                  lat: activeInfoGrave.latitude,
                  lng: activeInfoGrave.longitude,
                }}
                onCloseClick={() => setInfoGraveId(null)}
              >
                <div style={{ maxWidth: 230, color: '#1f2421' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                    {activeInfoGrave.fullName}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#5b635d', marginTop: 2 }}>
                    {activeInfoGrave.relationship}
                    {activeInfoGrave.plotLocation ? ` · ${activeInfoGrave.plotLocation}` : ''}
                  </div>
                  <div style={{ fontSize: '0.75rem', marginTop: 4 }} className="mono">
                    {formatCoords(activeInfoGrave.latitude, activeInfoGrave.longitude)}
                  </div>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        </div>
      </APIProvider>
    </div>
  );
}
