import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Flag,
  Footprints,
  Layers,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Move,
  Navigation,
  Play,
  Route as RouteIcon,
  Save,
  Square,
  X,
} from 'lucide-react';
import type { GraveRecord, PathCheckpoint, PathTurnType, UserPosition } from '../types';
import {
  buildExternalGoogleMapsNavUrl,
  computeBearingDegrees,
  computeDistanceMeters,
  computePolylineLengthMeters,
  formatCardinalVi,
  formatDistanceVi,
  formatDurationMmSs,
  TURN_LABELS_VI,
} from '../utils/geo';

interface LiveCemeteryMapProps {
  graves: GraveRecord[];
  selectedGrave: GraveRecord | null;
  userPosition: UserPosition | null;
  gpsLoading: boolean;
  gpsError: string | null;
  savingCurrentLoc?: boolean;
  onRequestGps: () => void;
  onSaveCurrentLocation: () => void;
  onSaveRecordedPathNewGrave: (
    pathPoints: Array<[number, number]>,
    checkpoints: PathCheckpoint[],
    endAccuracy?: number
  ) => void;
  onAttachPathToGrave: (
    grave: GraveRecord,
    pathPoints: Array<[number, number]>,
    checkpoints: PathCheckpoint[]
  ) => void;
  onFineTuneGravePin: (grave: GraveRecord, lat: number, lng: number) => void;
  onSelectGrave: (id: string) => void;
  onPickCoordinates: (lat: number, lng: number) => void;
}

type MapLayerMode = 'satellite' | 'street';

const TURN_OPTIONS: Array<{ type: PathTurnType; short: string }> = [
  { type: 'left', short: '← Rẽ trái' },
  { type: 'right', short: '→ Rẽ phải' },
  { type: 'straight', short: '↑ Đi thẳng' },
  { type: 'row', short: '⇶ Vào hàng mộ' },
  { type: 'landmark', short: '★ Mốc nhận diện' },
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createGravePinIcon(label: string, isSelected: boolean, draggable = false): L.DivIcon {
  const fill = draggable ? '#dc2626' : isSelected ? '#b37829' : '#1b4d3e';
  const stroke = draggable ? '#7f1d1d' : isSelected ? '#6d430c' : '#0f2d24';
  const shortLabel = draggable
    ? 'Kéo ghim tới đúng mộ'
    : label.length > 22
      ? `${label.slice(0, 22)}…`
      : label;

  return L.divIcon({
    className: 'anlac-pin-wrapper',
    iconSize: [34, 42],
    iconAnchor: [17, 40],
    popupAnchor: [0, -38],
    html: `
      <div class="anlac-pin ${isSelected ? 'selected' : ''}">
        <svg width="34" height="42" viewBox="0 0 34 42" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M17 1C8.716 1 2 7.716 2 16C2 26.8 17 40.5 17 40.5C17 40.5 32 26.8 32 16C32 7.716 25.284 1 17 1Z" fill="${fill}" stroke="#ffffff" stroke-width="2.5"/>
          <circle cx="17" cy="15.5" r="5.5" fill="#ffffff" stroke="${stroke}" stroke-width="1.5"/>
        </svg>
        <div class="anlac-pin-label ${isSelected ? 'selected' : ''}">${escapeHtml(shortLabel)}</div>
      </div>
    `,
  });
}

function createStartFlagIcon(label = 'Xuất phát'): L.DivIcon {
  return L.divIcon({
    className: 'anlac-pin-wrapper',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    html: `
      <div class="anlac-pin">
        <div class="anlac-start-dot"></div>
        <div class="anlac-pin-label start">${escapeHtml(label)}</div>
      </div>
    `,
  });
}

function createCheckpointIcon(index: number, label: string, passed: boolean): L.DivIcon {
  const short = label.length > 20 ? `${label.slice(0, 20)}…` : label;
  return L.divIcon({
    className: 'anlac-pin-wrapper',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    html: `
      <div class="anlac-pin">
        <div class="anlac-cp-badge ${passed ? 'passed' : ''}">${passed ? '✓' : index}</div>
        ${short ? `<div class="anlac-pin-label cp">${escapeHtml(short)}</div>` : ''}
      </div>
    `,
  });
}

function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'anlac-user-dot-wrapper',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `
      <div class="anlac-user-dot">
        <span class="anlac-user-pulse"></span>
        <span class="anlac-user-core"></span>
      </div>
    `,
  });
}

const isValidCoord = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

export function LiveCemeteryMap({
  graves,
  selectedGrave,
  userPosition,
  gpsLoading,
  gpsError,
  savingCurrentLoc = false,
  onRequestGps,
  onSaveCurrentLocation,
  onSaveRecordedPathNewGrave,
  onAttachPathToGrave,
  onFineTuneGravePin,
  onSelectGrave,
  onPickCoordinates,
}: LiveCemeteryMapProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayersRef = useRef<{
    satellite: L.LayerGroup;
    street: L.TileLayer;
  } | null>(null);
  const graveMarkersRef = useRef<L.LayerGroup | null>(null);
  const savedTrailLayerRef = useRef<L.LayerGroup | null>(null);
  const recordingLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const guideLayerRef = useRef<L.LayerGroup | null>(null);
  const pickModeRef = useRef(false);
  const onPickRef = useRef(onPickCoordinates);
  const hasAutoFittedRef = useRef(false);

  const [layerMode, setLayerMode] = useState<MapLayerMode>('satellite');
  const [followMe, setFollowMe] = useState(true);
  const [pickMode, setPickMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Draggable fine-tune pin state (for adjusting 1-2m precision on 22x satellite view)
  const [fineTuneMode, setFineTuneMode] = useState(false);
  const [fineTuneCoords, setFineTuneCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Live walking path + checkpoint recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordedPoints, setRecordedPoints] = useState<Array<[number, number]>>([]);
  const [recordedCheckpoints, setRecordedCheckpoints] = useState<PathCheckpoint[]>([]);
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordingHint, setRecordingHint] = useState<string | null>(null);

  // Quick inline checkpoint composer while walking
  const [cpComposerOpen, setCpComposerOpen] = useState(false);
  const [cpTurn, setCpTurn] = useState<PathTurnType>('left');
  const [cpLabel, setCpLabel] = useState('');

  // Track which saved checkpoints user has already walked past during live navigation
  const [passedCpIndices, setPassedCpIndices] = useState<number[]>([]);

  onPickRef.current = onPickCoordinates;
  pickModeRef.current = pickMode;

  // Reset fine-tune and passed checkpoints when switching graves
  useEffect(() => {
    setFineTuneMode(false);
    setFineTuneCoords(null);
    setPassedCpIndices([]);
  }, [selectedGrave?.id]);

  // Sync Leaflet canvas dimensions & lock body scroll when toggling fullscreen mode
  useEffect(() => {
    const map = mapRef.current;
    if (isFullscreen) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setIsFullscreen(false);
      };
      window.addEventListener('keydown', handleKeyDown);
      const t1 = window.setTimeout(() => map?.invalidateSize(), 60);
      const t2 = window.setTimeout(() => map?.invalidateSize(), 260);
      return () => {
        document.body.style.overflow = prevOverflow;
        window.removeEventListener('keydown', handleKeyDown);
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }
    const t1 = window.setTimeout(() => map?.invalidateSize(), 60);
    const t2 = window.setTimeout(() => map?.invalidateSize(), 240);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isFullscreen]);

  // Initialize Leaflet map once with Ultra-Zoom 22x + Metric Scale Bar
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const initialCenter: [number, number] =
      selectedGrave && isValidCoord(selectedGrave.latitude, selectedGrave.longitude)
        ? [selectedGrave.latitude, selectedGrave.longitude]
        : userPosition && isValidCoord(userPosition.lat, userPosition.lng)
          ? [userPosition.lat, userPosition.lng]
          : [21.0285, 105.8542];

    const initialZoom = selectedGrave || userPosition ? 19 : 6;

    const map = L.map(mapElRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: true,
      maxZoom: 22,
    });

    // Metric scale bar so user clearly sees 2m / 5m / 10m scale among dense graves
    L.control.scale({ imperial: false, metric: true, position: 'topleft' }).addTo(map);

    const esriImagery = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Ảnh vệ tinh © Esri, Maxar, Earthstar Geographics',
        maxNativeZoom: 19,
        maxZoom: 22,
      }
    );

    const esriLabels = L.tileLayer(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      {
        maxNativeZoom: 18,
        maxZoom: 22,
        opacity: 0.85,
      }
    );

    const satelliteGroup = L.layerGroup([esriImagery, esriLabels]);

    const streetLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxNativeZoom: 19,
      maxZoom: 22,
    });

    satelliteGroup.addTo(map);
    baseLayersRef.current = { satellite: satelliteGroup, street: streetLayer };

    savedTrailLayerRef.current = L.layerGroup().addTo(map);
    guideLayerRef.current = L.layerGroup().addTo(map);
    recordingLayerRef.current = L.layerGroup().addTo(map);
    graveMarkersRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);

    map.on('dragstart', () => {
      setFollowMe(false);
    });

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (pickModeRef.current) {
        onPickRef.current(
          Number(ev.latlng.lat.toFixed(6)),
          Number(ev.latlng.lng.toFixed(6))
        );
        setPickMode(false);
      }
    });

    mapRef.current = map;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 180);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch between Satellite & Street layers
  useEffect(() => {
    const map = mapRef.current;
    const layers = baseLayersRef.current;
    if (!map || !layers) return;

    if (layerMode === 'satellite') {
      if (map.hasLayer(layers.street)) map.removeLayer(layers.street);
      if (!map.hasLayer(layers.satellite)) layers.satellite.addTo(map);
    } else {
      if (map.hasLayer(layers.satellite)) map.removeLayer(layers.satellite);
      if (!map.hasLayer(layers.street)) layers.street.addTo(map);
    }
  }, [layerMode]);

  // Live timer during path recording
  useEffect(() => {
    if (!isRecording || !recordingStartedAt) return;
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - recordingStartedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording, recordingStartedAt]);

  // High-precision breadcrumb capture (1.2m step, rejecting blurry > 18m spikes when locked)
  useEffect(() => {
    if (!isRecording || !userPosition || !isValidCoord(userPosition.lat, userPosition.lng)) return;

    const pt: [number, number] = [
      Number(userPosition.lat.toFixed(6)),
      Number(userPosition.lng.toFixed(6)),
    ];

    setRecordedPoints((prev) => {
      // Skip very noisy readings once we already have a good start point
      if (prev.length > 0 && userPosition.accuracy > 18) {
        return prev;
      }
      if (prev.length === 0) return [pt];
      const last = prev[prev.length - 1];
      const moved = computeDistanceMeters(last[0], last[1], pt[0], pt[1]);
      if (moved < 1.2) return prev;
      return [...prev, pt];
    });
  }, [isRecording, userPosition]);

  // Auto-mark checkpoints as passed when walking within 7m
  useEffect(() => {
    if (
      isRecording ||
      !userPosition ||
      !selectedGrave?.checkpoints ||
      selectedGrave.checkpoints.length === 0 ||
      !isValidCoord(userPosition.lat, userPosition.lng)
    ) {
      return;
    }
    selectedGrave.checkpoints.forEach((cp, idx) => {
      if (!isValidCoord(cp.lat, cp.lng)) return;
      const d = computeDistanceMeters(userPosition.lat, userPosition.lng, cp.lat, cp.lng);
      if (d <= 7) {
        setPassedCpIndices((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
      }
    });
  }, [isRecording, userPosition, selectedGrave]);

  // Render grave markers (with draggable fine-tune pin on selected grave when enabled)
  useEffect(() => {
    const group = graveMarkersRef.current;
    if (!group) return;
    group.clearLayers();

    for (const grave of graves) {
      if (!isValidCoord(grave.latitude, grave.longitude)) continue;
      const isSelected = selectedGrave?.id === grave.id;
      const isDraggingThis = isSelected && fineTuneMode;
      const pos: [number, number] =
        isDraggingThis && fineTuneCoords
          ? [fineTuneCoords.lat, fineTuneCoords.lng]
          : [grave.latitude, grave.longitude];

      const marker = L.marker(pos, {
        icon: createGravePinIcon(grave.fullName, isSelected, isDraggingThis),
        zIndexOffset: isDraggingThis ? 950 : isSelected ? 500 : 100,
        draggable: isDraggingThis,
      });

      if (isDraggingThis) {
        marker.on('dragend', () => {
          const ll = marker.getLatLng();
          setFineTuneCoords({
            lat: Number(ll.lat.toFixed(6)),
            lng: Number(ll.lng.toFixed(6)),
          });
        });
      } else {
        marker.on('click', () => {
          onSelectGrave(grave.id);
        });
      }

      marker.addTo(group);
    }
  }, [graves, selectedGrave?.id, fineTuneMode, fineTuneCoords, onSelectGrave]);

  // Render saved walking trail + numbered checkpoints for selectedGrave
  useEffect(() => {
    const trailGroup = savedTrailLayerRef.current;
    if (!trailGroup) return;
    trailGroup.clearLayers();

    if (!selectedGrave) return;

    const validPts = (selectedGrave.pathPoints || []).filter(([lat, lng]) =>
      isValidCoord(lat, lng)
    );
    if (validPts.length >= 2) {
      L.polyline(validPts, {
        color: '#0c281e',
        weight: 8,
        opacity: 0.65,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(trailGroup);

      L.polyline(validPts, {
        color: '#34d399',
        weight: 4.5,
        opacity: 0.98,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(trailGroup);

      L.marker(validPts[0], {
        icon: createStartFlagIcon('Điểm xuất phát'),
        zIndexOffset: 420,
        interactive: false,
      }).addTo(trailGroup);
    }

    const cps = selectedGrave.checkpoints || [];
    cps.forEach((cp, idx) => {
      if (!isValidCoord(cp.lat, cp.lng)) return;
      const text = cp.label
        ? `${TURN_LABELS_VI[cp.turn]}: ${cp.label}`
        : TURN_LABELS_VI[cp.turn];
      L.marker([cp.lat, cp.lng], {
        icon: createCheckpointIcon(idx + 1, text, passedCpIndices.includes(idx)),
        zIndexOffset: 460,
        interactive: false,
      }).addTo(trailGroup);
    });
  }, [selectedGrave, passedCpIndices]);

  // Render live recording trail + live checkpoints in real time
  useEffect(() => {
    const recGroup = recordingLayerRef.current;
    if (!recGroup) return;
    recGroup.clearLayers();

    if (!isRecording) return;

    if (recordedPoints.length > 0) {
      L.marker(recordedPoints[0], {
        icon: createStartFlagIcon('Bắt đầu đi'),
        zIndexOffset: 650,
        interactive: false,
      }).addTo(recGroup);
    }

    if (recordedPoints.length >= 2) {
      L.polyline(recordedPoints, {
        color: '#2b100e',
        weight: 8,
        opacity: 0.55,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(recGroup);

      L.polyline(recordedPoints, {
        color: '#fb923c',
        weight: 4.5,
        opacity: 0.98,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(recGroup);
    }

    for (let i = 1; i < recordedPoints.length; i++) {
      L.circleMarker(recordedPoints[i], {
        radius: 3,
        color: '#ffffff',
        weight: 1.2,
        fillColor: '#f97316',
        fillOpacity: 1,
      }).addTo(recGroup);
    }

    recordedCheckpoints.forEach((cp, idx) => {
      if (!isValidCoord(cp.lat, cp.lng)) return;
      const text = cp.label
        ? `${TURN_LABELS_VI[cp.turn]}: ${cp.label}`
        : TURN_LABELS_VI[cp.turn];
      L.marker([cp.lat, cp.lng], {
        icon: createCheckpointIcon(idx + 1, text, false),
        zIndexOffset: 720,
        interactive: false,
      }).addTo(recGroup);
    });
  }, [isRecording, recordedPoints, recordedCheckpoints]);

  // Fly/fit to selected grave (and its saved path if present) when user switches graves
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      isRecording ||
      fineTuneMode ||
      !selectedGrave ||
      !isValidCoord(selectedGrave.latitude, selectedGrave.longitude)
    ) {
      return;
    }

    try {
      const boundsPoints: Array<[number, number]> = [
        [selectedGrave.latitude, selectedGrave.longitude],
      ];

      (selectedGrave.pathPoints || []).forEach(([lat, lng]) => {
        if (isValidCoord(lat, lng)) boundsPoints.push([lat, lng]);
      });

      (selectedGrave.checkpoints || []).forEach((cp) => {
        if (isValidCoord(cp.lat, cp.lng)) boundsPoints.push([cp.lat, cp.lng]);
      });

      if (userPosition && isValidCoord(userPosition.lat, userPosition.lng)) {
        const dist = computeDistanceMeters(
          userPosition.lat,
          userPosition.lng,
          selectedGrave.latitude,
          selectedGrave.longitude
        );
        if (dist > 5 && dist <= 3000) {
          boundsPoints.push([userPosition.lat, userPosition.lng]);
        }
      }

      if (boundsPoints.length >= 2) {
        const bounds = L.latLngBounds(boundsPoints);
        map.fitBounds(bounds, { padding: [64, 64], maxZoom: 20 });
      } else {
        map.flyTo([selectedGrave.latitude, selectedGrave.longitude], 20, { duration: 0.7 });
      }
    } catch {
      // Ignore Leaflet animation race conditions
    }
  }, [selectedGrave?.id, selectedGrave?.pathPoints?.length, selectedGrave?.checkpoints?.length]);

  // Render user live GPS dot + accuracy circle + auto-follow camera
  useEffect(() => {
    const map = mapRef.current;
    const userGroup = userLayerRef.current;
    if (!map || !userGroup) return;

    userGroup.clearLayers();
    if (!userPosition || !isValidCoord(userPosition.lat, userPosition.lng)) return;

    const accRadius = Math.min(Math.max(userPosition.accuracy || 4, 2), 250);
    L.circle([userPosition.lat, userPosition.lng], {
      radius: accRadius,
      color: '#1a73e8',
      weight: 1.5,
      fillColor: '#4285f4',
      fillOpacity: 0.16,
    }).addTo(userGroup);

    L.marker([userPosition.lat, userPosition.lng], {
      icon: createUserLocationIcon(),
      zIndexOffset: 900,
      interactive: false,
    }).addTo(userGroup);

    try {
      if (!hasAutoFittedRef.current) {
        hasAutoFittedRef.current = true;
        if (selectedGrave && isValidCoord(selectedGrave.latitude, selectedGrave.longitude)) {
          const dist = computeDistanceMeters(
            userPosition.lat,
            userPosition.lng,
            selectedGrave.latitude,
            selectedGrave.longitude
          );
          if (dist > 5 && dist <= 3000) {
            const bounds = L.latLngBounds([
              [userPosition.lat, userPosition.lng],
              [selectedGrave.latitude, selectedGrave.longitude],
            ]);
            map.fitBounds(bounds, { padding: [64, 64], maxZoom: 20 });
          } else {
            map.flyTo([userPosition.lat, userPosition.lng], 20, { duration: 0.8 });
          }
        } else {
          map.flyTo([userPosition.lat, userPosition.lng], 20, { duration: 0.8 });
        }
      } else if (followMe && !fineTuneMode) {
        map.panTo([userPosition.lat, userPosition.lng], { animate: true });
      }
    } catch {
      // Ignore map pan/zoom race conditions
    }
  }, [userPosition, followMe, fineTuneMode, selectedGrave?.id]);

  // Draw golden dashed direct guide line from user -> next target (next unpassed checkpoint or grave)
  useEffect(() => {
    const guideGroup = guideLayerRef.current;
    if (!guideGroup) return;
    guideGroup.clearLayers();
    if (
      isRecording ||
      fineTuneMode ||
      !userPosition ||
      !selectedGrave ||
      !isValidCoord(userPosition.lat, userPosition.lng) ||
      !isValidCoord(selectedGrave.latitude, selectedGrave.longitude)
    ) {
      return;
    }

    const latlngs: L.LatLngExpression[] = [
      [userPosition.lat, userPosition.lng],
      [selectedGrave.latitude, selectedGrave.longitude],
    ];

    L.polyline(latlngs, {
      color: '#102b23',
      weight: 5,
      opacity: 0.4,
    }).addTo(guideGroup);

    L.polyline(latlngs, {
      color: '#f5c25b',
      weight: 3,
      opacity: 0.92,
      dashArray: '8 8',
    }).addTo(guideGroup);
  }, [isRecording, fineTuneMode, userPosition, selectedGrave]);

  const distanceM = useMemo(() => {
    if (
      !userPosition ||
      !selectedGrave ||
      !isValidCoord(userPosition.lat, userPosition.lng) ||
      !isValidCoord(selectedGrave.latitude, selectedGrave.longitude)
    ) {
      return null;
    }
    return computeDistanceMeters(
      userPosition.lat,
      userPosition.lng,
      selectedGrave.latitude,
      selectedGrave.longitude
    );
  }, [userPosition, selectedGrave]);

  const bearingDeg = useMemo(() => {
    if (
      !userPosition ||
      !selectedGrave ||
      !isValidCoord(userPosition.lat, userPosition.lng) ||
      !isValidCoord(selectedGrave.latitude, selectedGrave.longitude)
    ) {
      return null;
    }
    return computeBearingDegrees(
      userPosition.lat,
      userPosition.lng,
      selectedGrave.latitude,
      selectedGrave.longitude
    );
  }, [userPosition, selectedGrave]);

  const recordedLengthM = useMemo(
    () => computePolylineLengthMeters(recordedPoints),
    [recordedPoints]
  );

  const savedPathLengthM = useMemo(
    () => computePolylineLengthMeters(selectedGrave?.pathPoints || []),
    [selectedGrave?.pathPoints]
  );

  // Next active checkpoint during live navigation
  const nextCheckpointInfo = useMemo(() => {
    const cps = selectedGrave?.checkpoints || [];
    if (cps.length === 0) return null;
    const nextIdx = cps.findIndex((_, idx) => !passedCpIndices.includes(idx));
    if (nextIdx === -1) return null;
    const cp = cps[nextIdx];
    const dist =
      userPosition && isValidCoord(userPosition.lat, userPosition.lng)
        ? computeDistanceMeters(userPosition.lat, userPosition.lng, cp.lat, cp.lng)
        : null;
    return { index: nextIdx + 1, total: cps.length, cp, dist };
  }, [selectedGrave?.checkpoints, passedCpIndices, userPosition]);

  const handleStartRecording = () => {
    setPickMode(false);
    setFineTuneMode(false);
    setRecordingHint(null);
    setFollowMe(true);
    setIsRecording(true);
    setRecordingStartedAt(Date.now());
    setElapsedSec(0);
    setRecordedCheckpoints([]);
    setCpComposerOpen(false);

    if (userPosition && isValidCoord(userPosition.lat, userPosition.lng)) {
      const startPt: [number, number] = [
        Number(userPosition.lat.toFixed(6)),
        Number(userPosition.lng.toFixed(6)),
      ];
      setRecordedPoints([startPt]);
      mapRef.current?.flyTo(startPt, 20, { duration: 0.6 });
    } else {
      setRecordedPoints([]);
      onRequestGps();
    }
  };

  const handleConfirmAddCheckpoint = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!userPosition || !isValidCoord(userPosition.lat, userPosition.lng)) {
      onRequestGps();
      setRecordingHint('Đang chờ tín hiệu GPS để ghim mốc rẽ...');
      return;
    }
    const lat = Number(userPosition.lat.toFixed(6));
    const lng = Number(userPosition.lng.toFixed(6));

    // Also ensure path polyline contains this exact corner point
    setRecordedPoints((prev) => {
      if (prev.length > 0) {
        const last = prev[prev.length - 1];
        if (last[0] === lat && last[1] === lng) return prev;
      }
      return [...prev, [lat, lng]];
    });

    const newCp: PathCheckpoint = {
      lat,
      lng,
      turn: cpTurn,
      label: cpLabel.trim().slice(0, 90),
    };
    setRecordedCheckpoints((prev) => [...prev, newCp]);
    setCpLabel('');
    setCpComposerOpen(false);
    setRecordingHint(
      `Đã lưu Mốc ${recordedCheckpoints.length + 1}: ${TURN_LABELS_VI[cpTurn]}${
        newCp.label ? ` — ${newCp.label}` : ''
      }`
    );
    window.setTimeout(() => setRecordingHint(null), 2800);
  };

  const buildFinalPoints = (): Array<[number, number]> => {
    const pts = [...recordedPoints];
    if (userPosition && isValidCoord(userPosition.lat, userPosition.lng)) {
      const endPt: [number, number] = [
        Number(userPosition.lat.toFixed(6)),
        Number(userPosition.lng.toFixed(6)),
      ];
      if (pts.length === 0) {
        pts.push(endPt);
      } else {
        const last = pts[pts.length - 1];
        if (computeDistanceMeters(last[0], last[1], endPt[0], endPt[1]) >= 0.8) {
          pts.push(endPt);
        }
      }
    }
    return pts;
  };

  const handleFinishRecordingAsNew = () => {
    const finalPts = buildFinalPoints();
    if (finalPts.length === 0) {
      setRecordingHint('Chưa ghi nhận được tọa độ GPS nào. Hãy đợi GPS khóa vị trí rồi thử lại.');
      return;
    }
    const cps = [...recordedCheckpoints];
    setIsFullscreen(false);
    setIsRecording(false);
    setCpComposerOpen(false);
    setRecordedPoints([]);
    setRecordedCheckpoints([]);
    setRecordingStartedAt(null);
    setElapsedSec(0);
    onSaveRecordedPathNewGrave(
      finalPts,
      cps,
      userPosition ? Math.round(userPosition.accuracy) : 0
    );
  };

  const handleFinishRecordingAttachSelected = () => {
    if (!selectedGrave) return;
    const finalPts = buildFinalPoints();
    if (finalPts.length === 0) {
      setRecordingHint('Chưa ghi nhận được tọa độ GPS nào. Hãy đợi GPS khóa vị trí rồi thử lại.');
      return;
    }
    const last = finalPts[finalPts.length - 1];
    if (
      isValidCoord(selectedGrave.latitude, selectedGrave.longitude) &&
      computeDistanceMeters(last[0], last[1], selectedGrave.latitude, selectedGrave.longitude) >= 1
    ) {
      finalPts.push([selectedGrave.latitude, selectedGrave.longitude]);
    }
    const cps = [...recordedCheckpoints];
    setIsFullscreen(false);
    setIsRecording(false);
    setCpComposerOpen(false);
    setRecordedPoints([]);
    setRecordedCheckpoints([]);
    setRecordingStartedAt(null);
    setElapsedSec(0);
    onAttachPathToGrave(selectedGrave, finalPts, cps);
  };

  const handleCancelRecording = () => {
    setIsRecording(false);
    setCpComposerOpen(false);
    setRecordedPoints([]);
    setRecordedCheckpoints([]);
    setRecordingStartedAt(null);
    setElapsedSec(0);
    setRecordingHint(null);
  };

  const handleStartFineTune = () => {
    if (!selectedGrave) return;
    setPickMode(false);
    setFollowMe(false);
    setFineTuneMode(true);
    setFineTuneCoords({ lat: selectedGrave.latitude, lng: selectedGrave.longitude });
    mapRef.current?.flyTo([selectedGrave.latitude, selectedGrave.longitude], 21, {
      duration: 0.6,
    });
  };

  const handleSaveFineTune = () => {
    if (!selectedGrave || !fineTuneCoords) return;
    setIsFullscreen(false);
    onFineTuneGravePin(selectedGrave, fineTuneCoords.lat, fineTuneCoords.lng);
    setFineTuneMode(false);
    setFineTuneCoords(null);
  };

  const handleCenterUser = () => {
    if (!userPosition) {
      onRequestGps();
      setFollowMe(true);
      return;
    }
    setFollowMe(true);
    mapRef.current?.flyTo([userPosition.lat, userPosition.lng], 20, { duration: 0.6 });
  };

  const handleFitBoth = () => {
    const map = mapRef.current;
    if (!map) return;
    setFollowMe(false);
    const pts: Array<[number, number]> = [];
    if (selectedGrave && isValidCoord(selectedGrave.latitude, selectedGrave.longitude)) {
      pts.push([selectedGrave.latitude, selectedGrave.longitude]);
      (selectedGrave.pathPoints || []).forEach(([lat, lng]) => {
        if (isValidCoord(lat, lng)) pts.push([lat, lng]);
      });
      (selectedGrave.checkpoints || []).forEach((cp) => {
        if (isValidCoord(cp.lat, cp.lng)) pts.push([cp.lat, cp.lng]);
      });
    }
    if (userPosition && isValidCoord(userPosition.lat, userPosition.lng)) {
      pts.push([userPosition.lat, userPosition.lng]);
    }
    if (pts.length >= 2) {
      map.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 20 });
    } else if (pts.length === 1) {
      map.flyTo(pts[0], 20, { duration: 0.6 });
    }
  };

  const isNearFinalGrave = distanceM !== null && distanceM <= 18;

  const hudCardContent = isRecording ? (
    <div className="map-hud-card recording-hud">
      <div className="map-hud-left">
        <div className="map-hud-target" style={{ color: '#fed7aa' }}>
          <span className="rec-dot" />
          <span>Đang ghi đường đi chi tiết (1,2m/điểm)…</span>
        </div>
        <div className="map-hud-metrics">
          <strong className="mono">{formatDistanceVi(recordedLengthM)}</strong>
          <span>· {recordedPoints.length} điểm</span>
          <span>· {recordedCheckpoints.length} mốc rẽ</span>
          <span className="mono">· {formatDurationMmSs(elapsedSec)}</span>
        </div>
        <div style={{ fontSize: '0.76rem', color: 'rgba(255,255,255,0.8)' }}>
          {userPosition && userPosition.accuracy > 18
            ? `Tín hiệu GPS đang yếu (±${Math.round(userPosition.accuracy)}m) — đi chậm hoặc đứng thoáng trời.`
            : 'Mỗi khi rẽ trái/phải hoặc vào hàng mộ, bấm "Ghi mốc rẽ" để lần sau tìm đúng từng mét.'}
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, flexShrink: 0 }}>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setCpComposerOpen((v) => !v)}
        >
          <Flag size={14} />
          + Ghi mốc rẽ
        </button>

        {selectedGrave && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleFinishRecordingAttachSelected}
            style={{ background: '#1f8a5b', borderColor: '#34d399' }}
          >
            <RouteIcon size={14} />
            Gắn vào &ldquo;{selectedGrave.fullName.slice(0, 14)}&rdquo;
          </button>
        )}

        <button
          type="button"
          className="btn btn-accent btn-sm"
          onClick={handleFinishRecordingAsNew}
        >
          <Square size={13} />
          Đến nơi &amp; Lưu mộ mới
        </button>
      </div>
    </div>
  ) : selectedGrave ? (
    <div className="map-hud-card">
      <div className="map-hud-left">
        <div className="map-hud-target">
          <Navigation size={15} color="#f5c25b" />
          <span>{selectedGrave.fullName}</span>
          {selectedGrave.pathPoints && selectedGrave.pathPoints.length >= 2 && (
            <span className="hud-trail-badge">
              <Footprints size={12} />
              {formatDistanceVi(savedPathLengthM)}
            </span>
          )}
        </div>

        {nextCheckpointInfo && !isNearFinalGrave ? (
          <div className="map-hud-metrics">
            <span style={{ color: '#fde68a', fontWeight: 700 }}>
              Mốc {nextCheckpointInfo.index}/{nextCheckpointInfo.total}:{' '}
              {TURN_LABELS_VI[nextCheckpointInfo.cp.turn]}
              {nextCheckpointInfo.cp.label ? ` — ${nextCheckpointInfo.cp.label}` : ''}
            </span>
            {nextCheckpointInfo.dist !== null && (
              <strong className="mono">
                (còn {formatDistanceVi(nextCheckpointInfo.dist)})
              </strong>
            )}
          </div>
        ) : distanceM !== null && bearingDeg !== null ? (
          <div className="map-hud-metrics">
            <strong className="mono">{formatDistanceVi(distanceM)}</strong>
            <span>
              · Hướng {formatCardinalVi(bearingDeg)} ({Math.round(bearingDeg)}°)
            </span>
            {distanceM <= 6 && <span className="map-hud-arrived">Đang ở ngay sát mộ!</span>}
          </div>
        ) : (
          <div className="map-hud-metrics">
            <span>
              {selectedGrave.pathPoints && selectedGrave.pathPoints.length >= 2
                ? 'Bật GPS để chấm xanh đi theo đúng vạch xanh & các mốc rẽ đã lưu'
                : 'Bật GPS để xem hướng đi bộ hoặc bấm "Bắt đầu đi & ghi đường"'}
            </span>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, flexShrink: 0 }}>
        {!userPosition && (
          <button
            type="button"
            className="btn btn-accent btn-sm"
            onClick={onRequestGps}
            disabled={gpsLoading}
          >
            <Crosshair size={14} />
            Đi theo đường này
          </button>
        )}
        <a
          href={buildExternalGoogleMapsNavUrl(selectedGrave.latitude, selectedGrave.longitude)}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-secondary btn-sm"
          title="Mở dẫn đường bằng ứng dụng Google Maps"
        >
          <ExternalLink size={14} />
          Google Maps
        </a>
      </div>
    </div>
  ) : (
    <div className="map-hud-card">
      <div className="map-hud-left">
        <div className="map-hud-target">
          <Footprints size={15} color="#f5c25b" />
          <span>
            {userPosition
              ? `Vị trí hiện tại (±${Math.round(userPosition.accuracy)}m)`
              : 'Đang ở cổng nghĩa trang hay trước mộ?'}
          </span>
        </div>
        <div className="map-hud-metrics">
          <span>
            Bấm <strong>Bắt đầu đi &amp; ghi đường</strong> từ cổng (đánh dấu từng khúc rẽ) để lần sau tìm chuẩn từng mét.
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="button" className="btn btn-record btn-sm" onClick={handleStartRecording}>
          <Play size={14} />
          Bắt đầu đi
        </button>
        <button
          type="button"
          className="btn btn-accent btn-sm"
          onClick={onSaveCurrentLocation}
          disabled={savingCurrentLoc}
        >
          <BookmarkPlus size={15} />
          Lưu tại đây
        </button>
      </div>
    </div>
  );

  const fineTuneBanner =
    fineTuneMode && selectedGrave && fineTuneCoords ? (
      <div className="alert-banner alert-warning" style={{ padding: '10px 14px' }}>
        <div>
          <strong>Chế độ chỉnh ghim từng mét (siêu zoom):</strong> Giữ và kéo ghim màu đỏ đặt đúng lên nóc/bia mộ <strong>{selectedGrave.fullName}</strong> trên ảnh vệ tinh.
          <div className="mono" style={{ fontSize: '0.8rem', marginTop: 3 }}>
            Tọa độ mới: {fineTuneCoords.lat.toFixed(6)}, {fineTuneCoords.lng.toFixed(6)}
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveFineTune}>
          <Save size={14} />
          Lưu vị trí ghim mới
        </button>
      </div>
    ) : null;

  const checkpointComposer =
    isRecording && cpComposerOpen ? (
      <form onSubmit={handleConfirmAddCheckpoint} className="cp-composer-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <strong style={{ fontSize: '0.88rem', color: 'var(--primary)' }}>
            Đánh dấu Mốc {recordedCheckpoints.length + 1} tại vị trí đang đứng
          </strong>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ minHeight: 28, padding: '0 8px' }}
            onClick={() => setCpComposerOpen(false)}
          >
            <X size={15} />
          </button>
        </div>
        <div className="turn-pill-row">
          {TURN_OPTIONS.map((opt) => (
            <button
              key={opt.type}
              type="button"
              className={`turn-pill ${cpTurn === opt.type ? 'active' : ''}`}
              onClick={() => setCpTurn(opt.type)}
            >
              {opt.short}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            className="input"
            style={{ flex: 1, minWidth: 180 }}
            maxLength={90}
            placeholder="Mô tả mốc (vd: Gốc cây đa, Cột điện 4, Hàng thứ 3 bên phải...)"
            value={cpLabel}
            onChange={(e) => setCpLabel(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm">
            <Check size={15} />
            Lưu mốc này
          </button>
        </div>
      </form>
    ) : null;

  return (
    <div className="live-map-shell">
      {/* Toolbar */}
      <div className="live-map-toolbar">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm ${layerMode === 'satellite' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() =>
              setLayerMode((prev) => (prev === 'satellite' ? 'street' : 'satellite'))
            }
          >
            <Layers size={15} />
            {layerMode === 'satellite' ? 'Ảnh Vệ Tinh (22x)' : 'Bản đồ Đường'}
          </button>

          <button
            type="button"
            className={`btn btn-sm ${followMe && userPosition ? 'btn-primary' : 'btn-secondary'}`}
            onClick={handleCenterUser}
            disabled={gpsLoading}
          >
            <LocateFixed size={15} />
            {gpsLoading
              ? 'Đang lấy GPS...'
              : userPosition
                ? followMe
                  ? 'Đang bám theo tôi'
                  : 'Về vị trí tôi'
                : 'Bật GPS đi theo'}
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setIsFullscreen(true)}
            title="Phóng to bản đồ phủ kín toàn màn hình để dễ nhìn"
          >
            <Maximize2 size={14} />
            Toàn màn hình
          </button>

          {selectedGrave && !isRecording && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleFitBoth}
                title="Thu phóng để nhìn rõ toàn bộ đường đi và phần mộ"
              >
                <RouteIcon size={14} />
                Xem toàn tuyến
              </button>

              {!fineTuneMode ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleStartFineTune}
                  title="Phóng to tối đa và kéo ghim mộ chính xác từng mét trên ảnh vệ tinh"
                >
                  <Move size={14} />
                  Chỉnh ghim chính xác
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setFineTuneMode(false);
                    setFineTuneCoords(null);
                  }}
                >
                  <X size={14} />
                  Hủy chỉnh ghim
                </button>
              )}
            </>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {!isRecording ? (
            <button
              type="button"
              className="btn btn-record btn-sm"
              onClick={handleStartRecording}
              title="Bắt đầu từ cổng nghĩa trang, đi bộ từng bước & đánh dấu góc rẽ tới mộ"
            >
              <Play size={14} />
              Bắt đầu đi &amp; ghi đường
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-danger-soft btn-sm"
              onClick={handleCancelRecording}
            >
              <X size={14} />
              Hủy ghi đường
            </button>
          )}

          {!isRecording && !fineTuneMode && (
            <>
              <button
                type="button"
                className="btn btn-accent btn-sm"
                onClick={onSaveCurrentLocation}
                disabled={savingCurrentLoc}
              >
                <BookmarkPlus size={15} />
                {savingCurrentLoc ? 'Đang lấy tọa độ...' : 'Lưu vị trí hiện tại'}
              </button>

              <button
                type="button"
                className={`btn btn-sm ${pickMode ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setPickMode((v) => !v)}
              >
                <MapPin size={15} />
                {pickMode ? 'Hủy chấm' : 'Chấm bản đồ'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline banners when not in fullscreen */}
      {!isFullscreen && fineTuneBanner}

      {!isFullscreen && pickMode && (
        <div className="alert-banner alert-warning" style={{ padding: '10px 14px' }}>
          <span>
            <strong>Đang bật chế độ chấm điểm:</strong> Phóng to tối đa (22x) vào đúng ngôi mộ ông bà rồi <strong>chạm 1 lần</strong> lên ảnh vệ tinh để lưu tọa độ ngay!
          </span>
        </div>
      )}

      {!isFullscreen && recordingHint && (
        <div className="alert-banner alert-info" style={{ padding: '9px 14px' }}>
          <span>{recordingHint}</span>
        </div>
      )}

      {!isFullscreen && checkpointComposer}

      {gpsError && (
        <div role="alert" className="alert-banner alert-error" style={{ padding: '10px 14px' }}>
          <span>{gpsError}</span>
        </div>
      )}

      {/* Map Canvas (100% unobstructed in normal view, full viewport in fullscreen) */}
      <div className={`live-map-stage ${pickMode ? 'picking' : ''} ${isFullscreen ? 'fullscreen' : ''}`}>
        <div ref={mapElRef} className="live-map-canvas" />

        {/* Floating Quick Expand / Fullscreen Controls */}
        <div className="map-floating-controls">
          <button
            type="button"
            className={`map-float-btn ${isFullscreen ? 'active' : ''}`}
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Thu nhỏ bản đồ' : 'Phóng to bản đồ toàn màn hình'}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            <span>{isFullscreen ? 'Thu nhỏ' : 'Phóng to'}</span>
          </button>

          {isFullscreen && (
            <>
              <button
                type="button"
                className="map-float-btn"
                onClick={() =>
                  setLayerMode((prev) => (prev === 'satellite' ? 'street' : 'satellite'))
                }
              >
                <Layers size={15} />
                <span>{layerMode === 'satellite' ? 'Vệ tinh' : 'Đường'}</span>
              </button>
              <button
                type="button"
                className={`map-float-btn ${followMe && userPosition ? 'active' : ''}`}
                onClick={handleCenterUser}
              >
                <LocateFixed size={15} />
                <span>Về tôi</span>
              </button>
              {selectedGrave && !isRecording && (
                <button type="button" className="map-float-btn" onClick={handleFitBoth}>
                  <RouteIcon size={15} />
                  <span>Toàn tuyến</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Fullscreen top overlay for fine-tune / checkpoint composer */}
        {isFullscreen && (fineTuneBanner || checkpointComposer || recordingHint) && (
          <div className="map-fullscreen-overlay-top">
            {fineTuneBanner}
            {checkpointComposer}
            {recordingHint && (
              <div className="alert-banner alert-info" style={{ padding: '8px 12px' }}>
                <span>{recordingHint}</span>
              </div>
            )}
          </div>
        )}

        {/* In fullscreen, keep HUD docked at bottom of map */}
        {isFullscreen && hudCardContent}
      </div>

      {/* In normal view, render HUD cleanly BELOW the map so it never covers the satellite imagery */}
      {!isFullscreen && hudCardContent}

      {/* Final 18m Visual Identification Banner (helps distinguish among dense adjacent graves!) */}
      {selectedGrave && isNearFinalGrave && (selectedGrave.photoDataUrl || selectedGrave.landmarks || selectedGrave.plotLocation || selectedGrave.facingDirection) && (
        <div className="final-arrival-card">
          {selectedGrave.photoDataUrl && (
            <img
              src={selectedGrave.photoDataUrl}
              alt={`Ảnh nhận diện mộ ${selectedGrave.fullName}`}
              className="final-arrival-photo"
            />
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, color: 'var(--primary)', fontSize: '0.92rem' }}>
              Bạn đang ở rất gần ({formatDistanceVi(distanceM!)}) — Đối chiếu chi tiết tại chỗ:
            </div>
            <div style={{ fontSize: '0.84rem', marginTop: 4, lineHeight: 1.5, color: 'var(--ink)' }}>
              {selectedGrave.plotLocation && (
                <div>
                  <strong>Hàng / Vị trí:</strong> {selectedGrave.plotLocation}
                </div>
              )}
              {selectedGrave.facingDirection && (
                <div>
                  <strong>Hướng bia mộ:</strong> Quay mặt hướng {selectedGrave.facingDirection}
                </div>
              )}
              {selectedGrave.landmarks && (
                <div>
                  <strong>Mốc sát bên:</strong> {selectedGrave.landmarks}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Step-by-Step Saved Checkpoints Guide List */}
      {!isRecording &&
        selectedGrave &&
        selectedGrave.checkpoints &&
        selectedGrave.checkpoints.length > 0 && (
          <div className="checkpoint-guide-box">
            <div className="checkpoint-guide-title">
              <RouteIcon size={15} color="var(--primary)" />
              <strong>Chỉ dẫn từng chặng vào mộ ({selectedGrave.checkpoints.length} mốc rẽ)</strong>
            </div>
            <ol className="checkpoint-steps">
              {selectedGrave.checkpoints.map((cp, idx) => {
                const passed = passedCpIndices.includes(idx);
                const cpDist =
                  userPosition && isValidCoord(userPosition.lat, userPosition.lng)
                    ? computeDistanceMeters(userPosition.lat, userPosition.lng, cp.lat, cp.lng)
                    : null;
                return (
                  <li
                    key={`${cp.lat}-${cp.lng}-${idx}`}
                    className={`checkpoint-step-item ${passed ? 'passed' : ''}`}
                    onClick={() => {
                      setFollowMe(false);
                      mapRef.current?.flyTo([cp.lat, cp.lng], 21, { duration: 0.5 });
                    }}
                  >
                    <span className={`cp-step-num ${passed ? 'passed' : ''}`}>
                      {passed ? <CheckCircle2 size={14} /> : idx + 1}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong>{TURN_LABELS_VI[cp.turn]}</strong>
                      {cp.label && <span> — {cp.label}</span>}
                    </div>
                    {cpDist !== null && (
                      <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--primary)', fontWeight: 700 }}>
                        {formatDistanceVi(cpDist)}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        )}
    </div>
  );
}
