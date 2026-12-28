import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Bell,
  BellRing,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Compass,
  Copy,
  Crosshair,
  ExternalLink,
  FileSpreadsheet,
  Flame,
  LogOut,
  Map as MapIcon,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { auth, signOutUser } from './firebase';
import {
  clearAccessToken,
  getAccessToken,
  hasValidAccessToken,
  initGoogleAuth,
  isWorkspaceClientConfigured,
  revokeAccessToken,
} from './services/googleAuth';
import {
  ANNIVERSARIES_TAB_NAME,
  appendAnniversaryToSheet,
  appendGraveToSheet,
  createAnLacSpreadsheet,
  deleteGoogleCalendarEvent,
  deleteRowInSheet,
  fetchWorkspaceUserProfile,
  findAnLacSpreadsheet,
  GRAVES_TAB_NAME,
  listUpcomingCalendarEvents,
  loadWorkspaceData,
  SPREADSHEET_TITLE,
  updateAnniversaryInSheet,
  updateGraveInSheet,
  upsertGoogleCalendarReminder,
} from './services/workspaceDb';
import type {
  AnniversaryFormInput,
  AnniversaryRecord,
  CalendarEventSummary,
  GraveFormInput,
  GraveRecord,
  PathCheckpoint,
  UserPosition,
  WorkspaceSpreadsheetInfo,
} from './types';
import {
  buildExternalGoogleMapsNavUrl,
  buildExternalGoogleMapsPinUrl,
  computeDistanceMeters,
  formatCoords,
  formatDistanceVi,
  formatVietnameseDate,
} from './utils/geo';
import {
  convertSolar2Lunar,
  formatLunarShort,
  formatSolarVi,
  getNextSolarDateForLunarAnniversary,
  getUpcomingHolidays,
  startOfDay,
} from './utils/lunar';
import { CompassRadar } from './components/CompassRadar';
import { LiveCemeteryMap } from './components/LiveCemeteryMap';
import { GraveFormModal } from './components/GraveFormModal';
import { CalendarAnniversaryView } from './components/CalendarAnniversaryView';
import { AnniversaryFormModal } from './components/AnniversaryFormModal';
import { InstallAppModal } from './components/InstallAppModal';
import { GoogleAuthorizeButton } from './components/GoogleAuthorizeButton';
import {
  WorkspaceConfirmModal,
  type WorkspacePendingAction,
} from './components/WorkspaceConfirmModal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Non-secret local offline snapshot of already-synced Google Sheets data for instant cemetery viewing.
// OAuth access tokens are NEVER stored here (strictly in-memory in googleAuth.ts).
const OFFLINE_SNAPSHOT_KEY = 'anlac_offline_snapshot_v1';

interface OfflineSnapshot {
  accountEmail: string;
  spreadsheetInfo: WorkspaceSpreadsheetInfo | null;
  graves: GraveRecord[];
  anniversaries: AnniversaryRecord[];
  syncedAtMs: number;
}

function readOfflineSnapshot(): OfflineSnapshot | null {
  try {
    const raw = window.localStorage.getItem(OFFLINE_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineSnapshot>;
    return {
      accountEmail: typeof parsed.accountEmail === 'string' ? parsed.accountEmail : '',
      spreadsheetInfo: parsed.spreadsheetInfo ?? null,
      graves: Array.isArray(parsed.graves) ? parsed.graves : [],
      anniversaries: Array.isArray(parsed.anniversaries) ? parsed.anniversaries : [],
      syncedAtMs: typeof parsed.syncedAtMs === 'number' ? parsed.syncedAtMs : 0,
    };
  } catch {
    return null;
  }
}

function writeOfflineSnapshot(snapshot: OfflineSnapshot): void {
  try {
    window.localStorage.setItem(OFFLINE_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

function clearOfflineSnapshot(): void {
  try {
    window.localStorage.removeItem(OFFLINE_SNAPSHOT_KEY);
  } catch {
    // Ignore
  }
}

type SortOption = 'distance' | 'recent' | 'name';
type NavTab = 'map' | 'compass';
type AppSection = 'graves' | 'calendar';

export default function App() {
  const initialSnapshot = useMemo(() => readOfflineSnapshot(), []);
  const [section, setSection] = useState<AppSection>('graves');

  // Google Workspace (Drive + Sheets + Calendar) state
  const workspaceClientReady = useMemo(() => isWorkspaceClientConfigured(), []);
  const [workspaceConnected, setWorkspaceConnected] = useState(false);
  const [accountEmail, setAccountEmail] = useState<string>(initialSnapshot?.accountEmail ?? '');
  const [spreadsheetInfo, setSpreadsheetInfo] = useState<WorkspaceSpreadsheetInfo | null>(
    initialSnapshot?.spreadsheetInfo ?? null
  );
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventSummary[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  // Mandatory confirmation dialog for every Google Sheets / Calendar mutation
  const [pendingAction, setPendingAction] = useState<WorkspacePendingAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [graves, setGraves] = useState<GraveRecord[]>(initialSnapshot?.graves ?? []);
  const [anniversaries, setAnniversaries] = useState<AnniversaryRecord[]>(
    initialSnapshot?.anniversaries ?? []
  );

  const [selectedId, setSelectedId] = useState<string | null>(
    initialSnapshot?.graves?.[0]?.id ?? null
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [cemeteryFilter, setCemeteryFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('distance');
  const [navTab, setNavTab] = useState<NavTab>('map');

  // Live GPS state
  const [userPosition, setUserPosition] = useState<UserPosition | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Grave modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<GraveRecord | null>(null);
  const [pickedCoords, setPickedCoords] = useState<{
    lat: number;
    lng: number;
    accuracy?: number;
  } | null>(null);
  const [pickedPathPoints, setPickedPathPoints] = useState<Array<[number, number]> | null>(null);
  const [pickedCheckpoints, setPickedCheckpoints] = useState<PathCheckpoint[] | null>(null);
  const [savingCurrentLoc, setSavingCurrentLoc] = useState(false);

  // Anniversary modal state
  const [annivModalOpen, setAnnivModalOpen] = useState(false);
  const [editingAnniv, setEditingAnniv] = useState<AnniversaryRecord | null>(null);
  const [presetLunar, setPresetLunar] = useState<{
    day: number;
    month: number;
    isLeap?: boolean;
  } | null>(null);

  // Browser notification permission
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () =>
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported'
  );
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  // PWA Home Screen Install state
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const isIos = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return /iphone|ipad|ipod/i.test(navigator.userAgent);
  }, []);

  // Toast
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3600);
  };

  // Keep Firebase Auth sign-out cleanly synced with Workspace in-memory token
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      if (!firebaseUser) {
        clearAccessToken();
      }
    });
    return () => unsub();
  }, []);

  // Initialize GSI silently when script loads (never trigger popup on mount)
  useEffect(() => {
    initGoogleAuth();
    const timer = window.setInterval(() => {
      if (window.google?.accounts?.oauth2) {
        initGoogleAuth();
        window.clearInterval(timer);
      }
    }, 400);
    return () => window.clearInterval(timer);
  }, []);

  // Check standalone PWA mode & beforeinstallprompt
  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((navigator as unknown as { standalone?: boolean }).standalone);
    setIsStandalone(standalone);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsStandalone(true);
      setDeferredInstallPrompt(null);
      setInstallModalOpen(false);
      showToast('Đã cài An Lạc lên Màn hình chính!');
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  // Fast token acquisition: returning users reuse login hint + prompt='' to skip consent screen
  const requestWorkspaceTokenFast = async (interactive: boolean): Promise<string> => {
    if (hasValidAccessToken()) return getAccessToken({ interactive: false });
    if (!interactive) return getAccessToken({ interactive: false });
    if (accountEmail) {
      try {
        return await getAccessToken({ interactive: true, prompt: '', hint: accountEmail });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.includes('consent_required') ||
          msg.includes('interaction_required') ||
          msg.includes('login_required')
        ) {
          return getAccessToken({ interactive: true, prompt: 'consent', hint: accountEmail });
        }
        throw err;
      }
    }
    return getAccessToken({ interactive: true });
  };

  // Refresh data from user's personal Google Sheet + Google Calendar
  const refreshFromWorkspace = async (
    interactive: boolean,
    knownSheet?: WorkspaceSpreadsheetInfo | null
  ): Promise<WorkspaceSpreadsheetInfo | null> => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      await requestWorkspaceTokenFast(interactive);
      setWorkspaceConnected(true);

      let activeEmail = accountEmail;
      if (!activeEmail) {
        const profile = await fetchWorkspaceUserProfile(false);
        if (profile?.emailAddress) {
          activeEmail = profile.emailAddress;
          setAccountEmail(activeEmail);
        }
      }

      const sheet = knownSheet ?? (await findAnLacSpreadsheet(interactive));
      setSpreadsheetInfo(sheet);

      if (sheet) {
        const data = await loadWorkspaceData(sheet, interactive);
        setGraves(data.graves);
        setAnniversaries(data.anniversaries);
        setSelectedId((prev) => {
          if (prev && data.graves.some((g) => g.id === prev)) return prev;
          return data.graves[0]?.id ?? null;
        });
        writeOfflineSnapshot({
          accountEmail: activeEmail,
          spreadsheetInfo: sheet,
          graves: data.graves,
          anniversaries: data.anniversaries,
          syncedAtMs: Date.now(),
        });
      } else {
        setGraves([]);
        setAnniversaries([]);
        setSelectedId(null);
        writeOfflineSnapshot({
          accountEmail: activeEmail,
          spreadsheetInfo: null,
          graves: [],
          anniversaries: [],
          syncedAtMs: Date.now(),
        });
      }

      try {
        const events = await listUpcomingCalendarEvents(false);
        setCalendarEvents(events);
      } catch {
        // Non-fatal if calendar preview fails
      }

      return sheet;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Not authenticated') && !interactive) {
        setWorkspaceConnected(false);
        return null;
      }
      if (msg.includes('401')) {
        clearAccessToken();
        setWorkspaceConnected(false);
        setWorkspaceError(
          'Phiên kết nối Google Workspace đã hết hạn (401). Vui lòng bấm "Đồng bộ Google" để cấp quyền lại.'
        );
        return null;
      }
      if (msg.includes('popup_closed') || msg.includes('interaction_required')) {
        setWorkspaceError(
          'Cửa sổ cấp quyền Google bị đóng hoặc bị chặn. Vui lòng bấm nút "Kết nối Google" để thử lại.'
        );
        return null;
      }
      setWorkspaceError(msg);
      return null;
    } finally {
      setLoadingWorkspace(false);
    }
  };

  // Resilient non-interactive check on mount (never launches popup or shows fake data)
  useEffect(() => {
    if (!workspaceClientReady) return;
    if (hasValidAccessToken()) {
      void refreshFromWorkspace(false);
    }
  }, [workspaceClientReady]);

  const handleAuthorizeWorkspace = async () => {
    if (!workspaceClientReady) {
      setWorkspaceError(
        'Chưa cấu hình Google OAuth Client ID (VITE_GOOGLE_CLIENT_ID). Hãy sao chép Web Client ID từ Google Cloud Console để kích hoạt kết nối Google Sheets & Lịch Google.'
      );
      return;
    }
    const sheet = await refreshFromWorkspace(true);
    if (hasValidAccessToken()) {
      if (sheet) {
        showToast('Đã đồng bộ dữ liệu từ Google Sheets cá nhân của bạn!');
      } else {
        showToast('Đã kết nối Google! Bấm "Tạo bảng tính An Lạc" để bắt đầu lưu mộ & ngày giỗ.');
      }
    }
  };

  const handleDisconnectWorkspace = async () => {
    revokeAccessToken();
    clearOfflineSnapshot();
    try {
      await signOutUser();
    } catch {
      // Ignore if Firebase wasn't signed in
    }
    setWorkspaceConnected(false);
    setAccountEmail('');
    setSpreadsheetInfo(null);
    setGraves([]);
    setAnniversaries([]);
    setCalendarEvents([]);
    setSelectedId(null);
    setWorkspaceError(null);
    showToast('Đã đăng xuất và xóa bản lưu tạm trên thiết bị này.');
  };

  const handleExecuteConfirmedAction = async () => {
    if (!pendingAction) return;
    setConfirmBusy(true);
    setWorkspaceError(null);
    try {
      await pendingAction.onConfirm();
      setPendingAction(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Thao tác với Google Workspace thất bại.';
      if (msg.includes('401')) {
        clearAccessToken();
        setWorkspaceConnected(false);
      }
      setWorkspaceError(msg);
      setPendingAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const requestCreateSpreadsheet = () => {
    setPendingAction({
      title: 'Tạo bảng tính An Lạc trên Google Drive',
      actionLabel: 'Tạo mới Google Spreadsheet (2 trang: MoGiaTien, NgayGio)',
      targetName: SPREADSHEET_TITLE,
      itemCount: 1,
      summary:
        'Ứng dụng sẽ tạo một tệp Google Sheets riêng trong Google Drive cá nhân của bạn để lưu danh sách mộ gia tiên và ngày giỗ. Bạn có thể mở xem và sao lưu trực tiếp trên Google Sheets bất cứ lúc nào.',
      onConfirm: async () => {
        const created = await createAnLacSpreadsheet();
        setSpreadsheetInfo(created);
        await refreshFromWorkspace(true, created);
        showToast('Đã tạo bảng tính An Lạc trên Google Drive của bạn!');
      },
    });
  };

  // Compute today's lunar info, due reminders & near holidays
  const today = useMemo(() => startOfDay(new Date()), []);
  const todayLunar = useMemo(
    () => convertSolar2Lunar(today.getDate(), today.getMonth() + 1, today.getFullYear()),
    [today]
  );

  const dueAnniversaryReminders = useMemo(() => {
    return anniversaries
      .map((item) => {
        const next = getNextSolarDateForLunarAnniversary(
          item.lunarDay,
          item.lunarMonth,
          item.isLeapMonth,
          today
        );
        return {
          record: item,
          nextSolarDate: next.solarDate,
          daysUntil: next.daysUntil,
        };
      })
      .filter((entry) => entry.daysUntil <= entry.record.remindDaysBefore)
      .sort((a, b) => a.daysUntil - b.daysUntil);
  }, [anniversaries, today]);

  const soonHolidays = useMemo(() => getUpcomingHolidays(today, 10), [today]);

  useEffect(() => {
    if (notifPermission !== 'granted' || typeof Notification === 'undefined') return;
    const todayKey = today.toISOString().slice(0, 10);

    for (const item of dueAnniversaryReminders) {
      const key = `anniv-${item.record.id}-${todayKey}`;
      if (notifiedIdsRef.current.has(key)) continue;
      notifiedIdsRef.current.add(key);
      const when =
        item.daysUntil === 0
          ? 'Hôm nay'
          : item.daysUntil === 1
            ? 'Ngày mai'
            : `Còn ${item.daysUntil} ngày`;
      try {
        new Notification(`${when}: Giỗ ${item.record.deceasedName}`, {
          body: `${item.record.lunarDay}/${item.record.lunarMonth} ÂL (${formatSolarVi(item.nextSolarDate)})`,
        });
      } catch {
        // Ignore
      }
    }
  }, [notifPermission, dueAnniversaryReminders, today]);

  const handleRequestNotificationPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('Trình duyệt không hỗ trợ thông báo đẩy; hãy dùng nút "Nhắc trên Lịch Google" hoặc "Tải .ics".');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      if (perm === 'granted') {
        showToast('Đã bật thông báo nhắc trên thiết bị này!');
      } else {
        showToast('Bạn chưa cấp quyền thông báo trình duyệt; hãy dùng nút "Nhắc trên Lịch Google".');
      }
    } catch {
      showToast('Không thể bật thông báo trên trình duyệt này.');
    }
  };

  // GPS live location
  const requestGps = () => {
    if (!navigator.geolocation) {
      setGpsError('Trình duyệt không hỗ trợ định vị GPS.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading: pos.coords.heading,
          updatedAt: Date.now(),
        });
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'Hãy cấp quyền vị trí để ứng dụng đo khoảng cách và dẫn đường.'
            : 'Chưa lấy được tín hiệu GPS. Vui lòng thử lại ngoài trời.'
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );
  };

  useEffect(() => {
    if (!userPosition || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setUserPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading: pos.coords.heading,
          updatedAt: Date.now(),
        });
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [Boolean(userPosition)]);

  const ensureWorkspaceSheetReady = async (): Promise<WorkspaceSpreadsheetInfo | null> => {
    if (!workspaceClientReady) {
      throw new Error(
        'Chưa cấu hình VITE_GOOGLE_CLIENT_ID để kết nối Google Sheets. Vui lòng cung cấp OAuth Web Client ID từ Google Cloud Console.'
      );
    }
    if (!hasValidAccessToken()) {
      await requestWorkspaceTokenFast(true);
      setWorkspaceConnected(true);
    }
    if (spreadsheetInfo) return spreadsheetInfo;
    const existing = await findAnLacSpreadsheet(true);
    if (existing) {
      setSpreadsheetInfo(existing);
      return existing;
    }
    return null;
  };

  const openNewGraveModal = (
    coords?: { lat: number; lng: number; accuracy?: number },
    pathPoints?: Array<[number, number]>,
    checkpoints?: PathCheckpoint[]
  ) => {
    setEditingRecord(null);
    setPickedCoords(coords ?? null);
    setPickedPathPoints(pathPoints ?? null);
    setPickedCheckpoints(checkpoints ?? null);
    setFormOpen(true);
  };

  const handleSaveRecordedPathNewGrave = (
    pathPoints: Array<[number, number]>,
    checkpoints: PathCheckpoint[],
    endAccuracy?: number
  ) => {
    const endPt = pathPoints[pathPoints.length - 1];
    if (!endPt) return;
    openNewGraveModal(
      { lat: endPt[0], lng: endPt[1], accuracy: endAccuracy ?? 0 },
      pathPoints,
      checkpoints
    );
  };

  const handleAttachPathToGrave = async (
    grave: GraveRecord,
    pathPoints: Array<[number, number]>,
    checkpoints: PathCheckpoint[]
  ) => {
    try {
      const existingSheet = await ensureWorkspaceSheetReady();
      const cpSummary =
        checkpoints.length > 0 ? ` và ${checkpoints.length} mốc rẽ chi tiết` : '';
      setPendingAction({
        title: 'Lưu đường đi bộ & mốc rẽ vào phần mộ',
        actionLabel: 'Cập nhật tuyến đường đi (DuongDi, MocDuongDi) trong Google Sheets',
        targetName: `${existingSheet?.name || SPREADSHEET_TITLE} (${existingSheet?.gravesTabTitle || GRAVES_TAB_NAME})`,
        itemCount: 1,
        summary: `Gắn tuyến đường đi bộ chi tiết vừa ghi (${pathPoints.length} điểm${cpSummary}) vào phần mộ "${grave.fullName}" để lần sau mở bản đồ là đi theo đúng từng ngã rẽ.`,
        onConfirm: async () => {
          const sheet = existingSheet ?? (await createAnLacSpreadsheet());
          setSpreadsheetInfo(sheet);
          await updateGraveInSheet(sheet, grave, { pathPoints, checkpoints });
          await refreshFromWorkspace(true, sheet);
          showToast(`Đã lưu đường đi chi tiết tới mộ ${grave.fullName} vào Google Sheets!`);
        },
      });
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Cần kết nối Google Sheets để lưu đường đi.');
    }
  };

  const handleFineTuneGravePin = async (grave: GraveRecord, lat: number, lng: number) => {
    try {
      const existingSheet = await ensureWorkspaceSheetReady();
      const fixedLat = Number(lat.toFixed(6));
      const fixedLng = Number(lng.toFixed(6));
      setPendingAction({
        title: 'Lưu vị trí ghim mộ vừa tinh chỉnh',
        actionLabel: 'Cập nhật tọa độ chính xác từng mét trong Google Sheets',
        targetName: `${existingSheet?.name || SPREADSHEET_TITLE} (${existingSheet?.gravesTabTitle || GRAVES_TAB_NAME})`,
        itemCount: 1,
        summary: `Di chuyển ghim mộ "${grave.fullName}" tới đúng tọa độ vừa kéo chọn trên ảnh vệ tinh (${fixedLat.toFixed(6)}, ${fixedLng.toFixed(6)}).`,
        onConfirm: async () => {
          const sheet = existingSheet ?? (await createAnLacSpreadsheet());
          setSpreadsheetInfo(sheet);
          await updateGraveInSheet(sheet, grave, {
            latitude: fixedLat,
            longitude: fixedLng,
            accuracyMeters: 1,
          });
          await refreshFromWorkspace(true, sheet);
          showToast(`Đã tinh chỉnh chính xác vị trí ghim mộ ${grave.fullName}!`);
        },
      });
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Cần kết nối Google Sheets để lưu tọa độ mới.'
      );
    }
  };

  const handleSaveCurrentLocation = () => {
    // Use recent live GPS fix immediately if fresh (< 8s) and accurate
    if (userPosition && Date.now() - userPosition.updatedAt < 8000 && userPosition.accuracy <= 35) {
      openNewGraveModal({
        lat: Number(userPosition.lat.toFixed(6)),
        lng: Number(userPosition.lng.toFixed(6)),
        accuracy: Math.round(userPosition.accuracy),
      });
      return;
    }

    if (!navigator.geolocation) {
      showToast('Trình duyệt không hỗ trợ GPS — bạn có thể chấm trực tiếp trên bản đồ.');
      openNewGraveModal();
      return;
    }

    setSavingCurrentLoc(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextPos: UserPosition = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading: pos.coords.heading,
          updatedAt: Date.now(),
        };
        setUserPosition(nextPos);
        setSavingCurrentLoc(false);
        openNewGraveModal({
          lat: Number(nextPos.lat.toFixed(6)),
          lng: Number(nextPos.lng.toFixed(6)),
          accuracy: Math.round(nextPos.accuracy || 0),
        });
      },
      (err) => {
        setSavingCurrentLoc(false);
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'Bạn chưa cấp quyền vị trí GPS. Hãy cho phép GPS hoặc chấm trực tiếp trên bản đồ.'
            : 'Chưa lấy được tín hiệu GPS lúc này. Bạn có thể thử lại hoặc chấm trên bản đồ.';
        setGpsError(msg);
        showToast(msg);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const openEditGraveModal = (record: GraveRecord) => {
    setEditingRecord(record);
    setPickedCoords(null);
    setPickedPathPoints(null);
    setPickedCheckpoints(null);
    setFormOpen(true);
  };

  // Every Google Sheets / Calendar mutation goes through WorkspaceConfirmModal
  const handleSaveGrave = async (form: GraveFormInput) => {
    const existingSheet = await ensureWorkspaceSheetReady();
    const { autoCreateAnniversary, ...graveFields } = form;

    setFormOpen(false);
    const targetEdit = editingRecord;
    setEditingRecord(null);
    setPickedCoords(null);
    setPickedPathPoints(null);
    setPickedCheckpoints(null);

    if (targetEdit) {
      setPendingAction({
        title: 'Xác nhận cập nhật phần mộ trên Google Sheets',
        actionLabel: 'Cập nhật dòng dữ liệu mộ phần',
        targetName: `${existingSheet?.name || SPREADSHEET_TITLE} (${existingSheet?.gravesTabTitle || GRAVES_TAB_NAME})`,
        itemCount: 1,
        summary: `Ghi đè thông tin mới cho phần mộ "${graveFields.fullName}" vào Google Sheets cá nhân của bạn.`,
        onConfirm: async () => {
          const sheet = existingSheet ?? (await createAnLacSpreadsheet());
          setSpreadsheetInfo(sheet);
          await updateGraveInSheet(sheet, targetEdit, graveFields);
          await refreshFromWorkspace(true, sheet);
          showToast(`Đã cập nhật mộ ${graveFields.fullName} trên Google Sheets!`);
        },
      });
    } else {
      const willAlsoCreateAnniv = Boolean(autoCreateAnniversary);
      setPendingAction({
        title: 'Xác nhận lưu phần mộ vào Google Sheets',
        actionLabel: willAlsoCreateAnniv
          ? 'Thêm phần mộ mới + Lưu ngày giỗ + Tạo nhắc trên Google Calendar'
          : 'Thêm phần mộ mới vào Google Sheets',
        targetName: willAlsoCreateAnniv
          ? `${existingSheet?.name || SPREADSHEET_TITLE} & Google Calendar (Lịch chính)`
          : `${existingSheet?.name || SPREADSHEET_TITLE} (${existingSheet?.gravesTabTitle || GRAVES_TAB_NAME})`,
        itemCount: willAlsoCreateAnniv ? 2 : 1,
        summary: existingSheet
          ? `Lưu tọa độ GPS và thông tin mộ "${graveFields.fullName}" vào Google Sheets cá nhân của bạn${
              willAlsoCreateAnniv
                ? ' đồng thời tạo lịch nhắc ngày giỗ tự động trên Google Calendar.'
                : '.'
            }`
          : `Tạo bảng tính "${SPREADSHEET_TITLE}" trên Google Drive cá nhân và lưu phần mộ "${graveFields.fullName}"${
              willAlsoCreateAnniv ? ' cùng lịch nhắc ngày giỗ trên Google Calendar.' : '.'
            }`,
        onConfirm: async () => {
          const sheet = existingSheet ?? (await createAnLacSpreadsheet());
          setSpreadsheetInfo(sheet);
          const createdGrave = await appendGraveToSheet(sheet, form);
          if (autoCreateAnniversary) {
            const draftAnniv: AnniversaryRecord = {
              id: `gio_${crypto.randomUUID().slice(0, 12)}`,
              ownerId: 'sheets-owner',
              deceasedName: graveFields.fullName,
              relationship: graveFields.relationship,
              lunarDay: autoCreateAnniversary.lunarDay,
              lunarMonth: autoCreateAnniversary.lunarMonth,
              isLeapMonth: false,
              remindDaysBefore: autoCreateAnniversary.remindDaysBefore,
              graveId: createdGrave.id,
              notes: graveFields.notes.slice(0, 500),
              createdAtMs: Date.now(),
              updatedAtMs: Date.now(),
            };
            const cal = await upsertGoogleCalendarReminder(draftAnniv, createdGrave);
            await appendAnniversaryToSheet(
              sheet,
              {
                deceasedName: draftAnniv.deceasedName,
                relationship: draftAnniv.relationship,
                lunarDay: draftAnniv.lunarDay,
                lunarMonth: draftAnniv.lunarMonth,
                isLeapMonth: false,
                remindDaysBefore: draftAnniv.remindDaysBefore,
                graveId: createdGrave.id,
                notes: draftAnniv.notes,
              },
              cal.eventId
            );
          }
          await refreshFromWorkspace(true, sheet);
          setSelectedId(createdGrave.id);
          showToast(
            willAlsoCreateAnniv
              ? `Đã lưu mộ ${graveFields.fullName} vào Google Sheets & tạo nhắc trên Google Calendar!`
              : `Đã lưu vị trí mộ ${graveFields.fullName} vào Google Sheets!`
          );
        },
      });
    }
  };

  const handleSaveAnniversary = async (form: AnniversaryFormInput) => {
    const existingSheet = await ensureWorkspaceSheetReady();
    const targetEdit = editingAnniv;
    const linkedGrave = form.graveId ? graves.find((g) => g.id === form.graveId) ?? null : null;

    setAnnivModalOpen(false);
    setEditingAnniv(null);
    setPresetLunar(null);

    if (targetEdit) {
      setPendingAction({
        title: 'Xác nhận cập nhật ngày giỗ & Lịch Google',
        actionLabel: 'Cập nhật dòng ngày giỗ trong Google Sheets & sự kiện Google Calendar',
        targetName: `${existingSheet?.name || SPREADSHEET_TITLE} (${existingSheet?.anniversariesTabTitle || ANNIVERSARIES_TAB_NAME}) & Google Calendar`,
        itemCount: 1,
        summary: `Cập nhật ngày giỗ "${form.deceasedName}" (${form.lunarDay}/${form.lunarMonth} ÂL, nhắc trước ${form.remindDaysBefore} ngày) trong Google Sheets và đồng bộ lại sự kiện nhắc trên Google Calendar.`,
        onConfirm: async () => {
          const sheet = existingSheet ?? (await createAnLacSpreadsheet());
          setSpreadsheetInfo(sheet);
          const merged: AnniversaryRecord = { ...targetEdit, ...form };
          const cal = await upsertGoogleCalendarReminder(merged, linkedGrave);
          await updateAnniversaryInSheet(sheet, targetEdit, {
            ...form,
            calendarEventId: cal.eventId,
          });
          await refreshFromWorkspace(true, sheet);
          showToast(`Đã cập nhật ngày giỗ ${form.deceasedName} & đồng bộ Google Calendar!`);
        },
      });
    } else {
      setPendingAction({
        title: 'Xác nhận lưu ngày giỗ & tạo nhắc trên Google Calendar',
        actionLabel: 'Lưu vào Google Sheets + Tạo sự kiện nhắc trước trên Google Calendar',
        targetName: `${existingSheet?.name || SPREADSHEET_TITLE} (${existingSheet?.anniversariesTabTitle || ANNIVERSARIES_TAB_NAME}) & Google Calendar (Lịch chính)`,
        itemCount: 1,
        summary: `Lưu ngày giỗ "${form.deceasedName}" (${form.lunarDay}/${form.lunarMonth} ÂL) vào Google Sheets và tự động đặt chuông nhắc trước ${form.remindDaysBefore} ngày trên Google Calendar.`,
        onConfirm: async () => {
          const sheet = existingSheet ?? (await createAnLacSpreadsheet());
          setSpreadsheetInfo(sheet);
          const draft: AnniversaryRecord = {
            id: `gio_${crypto.randomUUID().slice(0, 12)}`,
            ownerId: 'sheets-owner',
            ...form,
            createdAtMs: Date.now(),
            updatedAtMs: Date.now(),
          };
          const cal = await upsertGoogleCalendarReminder(draft, linkedGrave);
          await appendAnniversaryToSheet(sheet, form, cal.eventId);
          await refreshFromWorkspace(true, sheet);
          showToast(`Đã lưu ngày giỗ ${form.deceasedName} & đặt lịch nhắc Google Calendar!`);
        },
      });
    }
  };

  const handleSyncCalendarReminder = (
    record: AnniversaryRecord,
    linkedGrave: GraveRecord | null
  ) => {
    const next = getNextSolarDateForLunarAnniversary(
      record.lunarDay,
      record.lunarMonth,
      record.isLeapMonth
    );
    setPendingAction({
      title: record.calendarEventId
        ? 'Cập nhật lịch nhắc trên Google Calendar'
        : 'Tạo lịch nhắc trên Google Calendar',
      actionLabel: record.calendarEventId
        ? 'Cập nhật sự kiện Google Calendar'
        : 'Tạo sự kiện nhắc trước trên Google Calendar',
      targetName: 'Google Calendar (Lịch chính của bạn)',
      itemCount: 1,
      summary: `Đặt sự kiện "Ngày giỗ ${record.deceasedName}" vào ngày ${formatSolarVi(
        next.solarDate
      )} (${record.lunarDay}/${record.lunarMonth} ÂL) kèm thông báo nhắc trước ${
        record.remindDaysBefore
      } ngày và 1 ngày trên Google Calendar.`,
      onConfirm: async () => {
        const cal = await upsertGoogleCalendarReminder(record, linkedGrave);
        if (spreadsheetInfo && record.sheetRowNumber) {
          await updateAnniversaryInSheet(spreadsheetInfo, record, {
            calendarEventId: cal.eventId,
          });
          await refreshFromWorkspace(true, spreadsheetInfo);
        }
        showToast(`Đã đồng bộ nhắc ngày giỗ ${record.deceasedName} lên Google Calendar!`);
      },
    });
  };

  const handleMarkVisited = (record: GraveRecord) => {
    if (!spreadsheetInfo) return;
    setPendingAction({
      title: 'Ghi nhận lượt viếng hôm nay',
      actionLabel: 'Cập nhật số lần viếng trong Google Sheets',
      targetName: `${spreadsheetInfo.name} (${spreadsheetInfo.gravesTabTitle})`,
      itemCount: 1,
      summary: `Tăng số lần viếng mộ "${record.fullName}" lên ${
        (record.visitCount || 0) + 1
      } và ghi nhận ngày viếng hôm nay vào Google Sheets.`,
      onConfirm: async () => {
        await updateGraveInSheet(spreadsheetInfo, record, {
          visitCount: Math.min(100000, (record.visitCount || 0) + 1),
          lastVisitedAt: new Date().toISOString().slice(0, 10),
        });
        await refreshFromWorkspace(true, spreadsheetInfo);
        showToast(`Đã ghi nhận viếng thăm mộ ${record.fullName} hôm nay!`);
      },
    });
  };

  const handleDeleteGrave = (record: GraveRecord) => {
    if (!spreadsheetInfo || !record.sheetRowNumber) return;
    setPendingAction({
      title: 'Xác nhận xóa phần mộ khỏi Google Sheets',
      actionLabel: 'Xóa 1 dòng trong Google Sheets',
      targetName: `${spreadsheetInfo.name} (${spreadsheetInfo.gravesTabTitle})`,
      itemCount: 1,
      danger: true,
      summary: `Xóa vĩnh viễn dòng thông tin mộ "${record.fullName}" khỏi bảng tính Google Sheets của bạn.`,
      onConfirm: async () => {
        await deleteRowInSheet(
          spreadsheetInfo.id,
          spreadsheetInfo.gravesSheetId,
          record.sheetRowNumber!
        );
        await refreshFromWorkspace(true, spreadsheetInfo);
        showToast(`Đã xóa mục ${record.fullName} khỏi Google Sheets.`);
      },
    });
  };

  const handleDeleteAnniversary = (record: AnniversaryRecord) => {
    if (!spreadsheetInfo || !record.sheetRowNumber) return;
    setPendingAction({
      title: 'Xác nhận xóa ngày giỗ',
      actionLabel: record.calendarEventId
        ? 'Xóa dòng trong Google Sheets & xóa sự kiện trên Google Calendar'
        : 'Xóa dòng trong Google Sheets',
      targetName: record.calendarEventId
        ? `${spreadsheetInfo.name} (${spreadsheetInfo.anniversariesTabTitle}) & Google Calendar`
        : `${spreadsheetInfo.name} (${spreadsheetInfo.anniversariesTabTitle})`,
      itemCount: 1,
      danger: true,
      summary: `Xóa ngày giỗ "${record.deceasedName}" (${record.lunarDay}/${record.lunarMonth} ÂL) khỏi bảng tính Google Sheets${
        record.calendarEventId ? ' và gỡ sự kiện nhắc trên Google Calendar.' : '.'
      }`,
      onConfirm: async () => {
        if (record.calendarEventId) {
          await deleteGoogleCalendarEvent(record.calendarEventId);
        }
        await deleteRowInSheet(
          spreadsheetInfo.id,
          spreadsheetInfo.anniversariesSheetId,
          record.sheetRowNumber!
        );
        await refreshFromWorkspace(true, spreadsheetInfo);
        showToast(`Đã xóa ngày giỗ ${record.deceasedName}.`);
      },
    });
  };

  const handleTriggerNativeInstall = async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    setDeferredInstallPrompt(null);
    setInstallModalOpen(false);
  };

  const handleShareGrave = async (record: GraveRecord) => {
    const navUrl = buildExternalGoogleMapsPinUrl(record.latitude, record.longitude);
    const lines = [
      `Vị trí mộ: ${record.fullName} (${record.relationship})`,
      record.cemeteryName ? `Nghĩa trang: ${record.cemeteryName}` : '',
      record.plotLocation ? `Vị trí: ${record.plotLocation}` : '',
      record.landmarks ? `Mốc nhận diện: ${record.landmarks}` : '',
      `Tọa độ GPS: ${formatCoords(record.latitude, record.longitude)}`,
      `Mở trên bản đồ: ${navUrl}`,
    ].filter(Boolean);
    const text = lines.join('\n');

    if (navigator.share) {
      try {
        await navigator.share({ title: `Vị trí mộ ${record.fullName}`, text });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Đã sao chép vị trí mộ — bạn có thể dán gửi vào Zalo / Tin nhắn gia đình!');
    } catch {
      showToast('Không thể sao chép tự động; hãy nhấn nút Chỉ đường để lấy liên kết.');
    }
  };

  const handleCopyCoords = async (record: GraveRecord) => {
    try {
      await navigator.clipboard.writeText(formatCoords(record.latitude, record.longitude));
      showToast('Đã sao chép tọa độ GPS.');
    } catch {
      showToast('Không thể sao chép tọa độ.');
    }
  };

  const cemeteryNames = useMemo(() => {
    const set = new Set<string>();
    graves.forEach((g) => {
      if (g.cemeteryName.trim()) set.add(g.cemeteryName.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [graves]);

  const filteredGraves = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = graves.filter((g) => {
      if (cemeteryFilter !== 'ALL' && g.cemeteryName.trim() !== cemeteryFilter) return false;
      if (!q) return true;
      return (
        g.fullName.toLowerCase().includes(q) ||
        g.relationship.toLowerCase().includes(q) ||
        g.cemeteryName.toLowerCase().includes(q) ||
        g.plotLocation.toLowerCase().includes(q) ||
        g.landmarks.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'distance' && userPosition) {
        const da = computeDistanceMeters(
          userPosition.lat,
          userPosition.lng,
          a.latitude,
          a.longitude
        );
        const dbDist = computeDistanceMeters(
          userPosition.lat,
          userPosition.lng,
          b.latitude,
          b.longitude
        );
        return da - dbDist;
      }
      if (sortBy === 'name') {
        return a.fullName.localeCompare(b.fullName, 'vi');
      }
      return b.updatedAtMs - a.updatedAtMs;
    });
  }, [graves, searchTerm, cemeteryFilter, sortBy, userPosition]);

  const selectedGrave = useMemo(
    () => graves.find((g) => g.id === selectedId) ?? filteredGraves[0] ?? null,
    [graves, filteredGraves, selectedId]
  );

  const selectedDistance = useMemo(() => {
    if (!selectedGrave || !userPosition) return null;
    return computeDistanceMeters(
      userPosition.lat,
      userPosition.lng,
      selectedGrave.latitude,
      selectedGrave.longitude
    );
  }, [selectedGrave, userPosition]);

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <img
              src="./icons/icon-192.png"
              alt="An Lạc"
              className="brand-mark-img"
              width={40}
              height={40}
            />
            <div style={{ minWidth: 0 }}>
              <h1 className="brand-title serif">An Lạc</h1>
              <p className="brand-sub">
                Hôm nay {today.getDate()}/{today.getMonth() + 1} · {formatLunarShort(todayLunar)}
              </p>
            </div>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className={`gps-pill ${userPosition ? 'active' : gpsError ? 'error' : ''}`}
              onClick={requestGps}
              title="Cập nhật vị trí GPS hiện tại"
            >
              <span className="pulse-dot" />
              {gpsLoading
                ? 'Đang lấy GPS...'
                : userPosition
                  ? `GPS ±${Math.round(userPosition.accuracy)}m`
                  : 'Bật GPS'}
            </button>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() =>
                section === 'calendar' ? setAnnivModalOpen(true) : openNewGraveModal()
              }
            >
              <Plus size={16} />
              <span>{section === 'calendar' ? 'Thêm giỗ' : 'Lưu mộ'}</span>
            </button>

            {workspaceConnected || Boolean(spreadsheetInfo || accountEmail) ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleDisconnectWorkspace}
                title={accountEmail ? `Đăng xuất (${accountEmail})` : 'Đăng xuất'}
              >
                <LogOut size={15} />
                <span>Đăng xuất</span>
              </button>
            ) : (
              <GoogleAuthorizeButton
                onClick={handleAuthorizeWorkspace}
                label="Kết nối Google"
                disabled={loadingWorkspace}
              />
            )}
          </div>
        </div>

        {/* Primary Section Navigation */}
        <div className="section-nav-bar">
          <div className="section-nav-inner" role="tablist" aria-label="Chức năng chính">
            <button
              type="button"
              role="tab"
              aria-selected={section === 'graves'}
              className={`section-tab ${section === 'graves' ? 'active' : ''}`}
              onClick={() => setSection('graves')}
            >
              <Compass size={16} />
              <span>Định vị mộ</span>
              {graves.length > 0 && <span className="nav-count">{graves.length}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'calendar'}
              className={`section-tab ${section === 'calendar' ? 'active' : ''}`}
              onClick={() => setSection('calendar')}
            >
              <CalendarDays size={16} />
              <span>Lịch Âm Dương &amp; Ngày Giỗ</span>
              {dueAnniversaryReminders.length > 0 && (
                <span className="nav-alert-pill">{dueAnniversaryReminders.length} sắp tới</span>
              )}
            </button>

            {!isStandalone && (
              <button
                type="button"
                className="install-banner-btn"
                onClick={() => setInstallModalOpen(true)}
              >
                <Smartphone size={14} />
                <span>Cài lên MH chính</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Banners & Workspace Status */}
      <div className="banners-container">
        {!workspaceClientReady && (
          <div role="alert" className="alert-banner alert-warning">
            <div>
              <strong>Cần cấu hình Google OAuth Client ID để bật lưu Google Sheets &amp; Lịch Google</strong>
              <p style={{ margin: '6px 0 0', fontSize: '0.84rem' }}>
                Hệ thống lưu trữ đã chuyển sang <strong>Google Sheets &amp; Google Calendar cá nhân</strong> (không còn bị giới hạn đọc hàng ngày). Hãy mở mục Clients trong Google Cloud Console, sao chép mã <code>*.apps.googleusercontent.com</code> và gửi vào khung chat để kích hoạt ngay.
              </p>
            </div>
            <a
              href="https://console.cloud.google.com/auth/clients?project=witty-decoder-vtpdm&utm_source=antigravity"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
            >
              <ExternalLink size={14} />
              Mở Google Cloud Clients
            </a>
          </div>
        )}

        {(workspaceConnected || Boolean(spreadsheetInfo || accountEmail)) && (
          <div className="ws-status-bar">
            <div className="ws-status-meta">
              <span
                className="ws-status-dot"
                style={{
                  background: workspaceConnected ? 'var(--success)' : 'var(--accent)',
                }}
              />
              <FileSpreadsheet size={16} color="var(--primary)" />
              {workspaceConnected ? (
                spreadsheetInfo ? (
                  <span>
                    Đã kết nối <strong>Google Sheets</strong>
                    {accountEmail ? ` (${accountEmail})` : ''}
                  </span>
                ) : (
                  <span>
                    Đã kết nối Google{accountEmail ? ` (${accountEmail})` : ''} — chưa tạo bảng tính An Lạc.
                  </span>
                )
              ) : (
                <span>
                  Đã lưu sẵn trên máy{accountEmail ? ` (${accountEmail})` : ''} — xem mộ &amp; đi theo bản đồ ngay không cần đăng nhập lại
                </span>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {spreadsheetInfo ? (
                <>
                  <a
                    href={spreadsheetInfo.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <ExternalLink size={14} />
                    Mở Sheets
                  </a>
                  {workspaceConnected ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => refreshFromWorkspace(true, spreadsheetInfo)}
                      disabled={loadingWorkspace}
                    >
                      <RefreshCw size={14} />
                      {loadingWorkspace ? 'Đang tải...' : 'Tải lại'}
                    </button>
                  ) : (
                    <GoogleAuthorizeButton
                      onClick={handleAuthorizeWorkspace}
                      label={loadingWorkspace ? 'Đang đồng bộ...' : 'Đồng bộ Google'}
                      disabled={loadingWorkspace}
                    />
                  )}
                </>
              ) : workspaceConnected ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={requestCreateSpreadsheet}
                >
                  <FileSpreadsheet size={15} />
                  Tạo bảng tính An Lạc trên Drive
                </button>
              ) : (
                <GoogleAuthorizeButton
                  onClick={handleAuthorizeWorkspace}
                  label="Đồng bộ Google"
                  disabled={loadingWorkspace}
                />
              )}
            </div>
          </div>
        )}

        {workspaceError && (
          <div role="alert" className="alert-banner alert-error">
            <span>{workspaceError}</span>
            {!workspaceConnected && workspaceClientReady && (
              <GoogleAuthorizeButton
                onClick={handleAuthorizeWorkspace}
                label="Cấp quyền lại Google"
              />
            )}
          </div>
        )}

        {dueAnniversaryReminders.length > 0 && (
          <div className="reminder-strip" role="status">
            <div className="reminder-strip-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <BellRing size={18} color="var(--accent)" />
                <strong>Nhắc lịch ngày giỗ sắp tới</strong>
              </div>
              {notifPermission === 'default' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleRequestNotificationPermission}
                >
                  <Bell size={14} />
                  Bật chuông nhắc trình duyệt
                </button>
              )}
            </div>
            <div className="reminder-items">
              {dueAnniversaryReminders.map((item) => (
                <div key={item.record.id} className="reminder-chip-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="countdown-pill mono urgent">
                      {item.daysUntil === 0
                        ? 'Hôm nay'
                        : item.daysUntil === 1
                          ? 'Ngày mai'
                          : `Còn ${item.daysUntil} ngày`}
                    </span>
                    <strong>
                      <Flame
                        size={14}
                        style={{ verticalAlign: '-2px', marginRight: 3, color: 'var(--accent)' }}
                      />
                      Giỗ {item.record.deceasedName}
                    </strong>
                    <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                      ({item.record.lunarDay}/{item.record.lunarMonth} ÂL ·{' '}
                      {formatSolarVi(item.nextSolarDate)})
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {item.record.graveId && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setSelectedId(item.record.graveId);
                          setSection('graves');
                        }}
                      >
                        <MapPin size={14} />
                        Dẫn đường ra mộ
                      </button>
                    )}
                    {section !== 'calendar' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setSection('calendar')}
                      >
                        Xem lịch
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {soonHolidays.length > 0 && soonHolidays[0].daysUntil <= 7 && (
          <div className="alert-banner alert-info">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Sparkles size={16} />
              <span>
                <strong>Sắp đến ngày lễ:</strong> {soonHolidays[0].name} (
                {soonHolidays[0].daysUntil === 0
                  ? 'Hôm nay'
                  : soonHolidays[0].daysUntil === 1
                    ? 'Ngày mai'
                    : `còn ${soonHolidays[0].daysUntil} ngày`}{' '}
                — {formatSolarVi(soonHolidays[0].solarDate)},{' '}
                {formatLunarShort(soonHolidays[0].lunarDate)})
              </span>
            </div>
            {section !== 'calendar' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSection('calendar')}
              >
                Mở Lịch Âm Dương
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Content */}
      {section === 'calendar' ? (
        <main className="calendar-wrapper">
          <CalendarAnniversaryView
            anniversaries={anniversaries}
            graves={graves}
            calendarEvents={calendarEvents}
            isWorkspaceConnected={workspaceConnected || Boolean(spreadsheetInfo || anniversaries.length > 0)}
            notifPermission={notifPermission}
            onRequestNotificationPermission={handleRequestNotificationPermission}
            onAddAnniversary={(preset) => {
              setEditingAnniv(null);
              setPresetLunar(preset ?? null);
              setAnnivModalOpen(true);
            }}
            onEditAnniversary={(record) => {
              setEditingAnniv(record);
              setPresetLunar(null);
              setAnnivModalOpen(true);
            }}
            onDeleteAnniversary={handleDeleteAnniversary}
            onSyncCalendarReminder={handleSyncCalendarReminder}
            onJumpToGrave={(graveId) => {
              setSelectedId(graveId);
              setSection('graves');
            }}
            onNotifyToast={showToast}
          />
        </main>
      ) : (
        <main className="workspace">
          {/* Left Sidebar */}
          <aside className="sidebar">
            <section className="quick-capture-card">
              <h2 className="serif">Đang đứng trước mộ ông bà?</h2>
              <p>
                Chạm một lần để ghi lại tọa độ GPS, số hàng/lô và mốc nhận diện trực tiếp vào Google Sheets cá nhân — lần sau ra viếng sẽ đi thẳng tới nơi.
              </p>
              <button
                type="button"
                className="btn quick-capture-btn"
                onClick={handleSaveCurrentLocation}
                disabled={savingCurrentLoc}
              >
                <Crosshair size={18} />
                {savingCurrentLoc ? 'Đang lấy tọa độ GPS...' : 'Lưu vị trí hiện tại'}
              </button>
            </section>

            <section className="card list-panel">
              <div className="list-header">
                <h3>Danh sách mộ đã lưu</h3>
                <span className="count-badge">{filteredGraves.length}</span>
              </div>

              <div className="search-row">
                <Search size={16} />
                <input
                  type="text"
                  className="input"
                  placeholder="Tìm theo tên, vai vế, mốc..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>

              <div className="filter-controls">
                <select
                  className="select"
                  aria-label="Lọc theo nghĩa trang"
                  value={cemeteryFilter}
                  onChange={(e) => setCemeteryFilter(e.target.value)}
                >
                  <option value="ALL">Tất cả nghĩa trang</option>
                  {cemeteryNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>

                <select
                  className="select"
                  aria-label="Sắp xếp"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                >
                  <option value="distance">Gần tôi nhất</option>
                  <option value="recent">Cập nhật gần đây</option>
                  <option value="name">Tên A → Z</option>
                </select>
              </div>

              {loadingWorkspace ? (
                <div style={{ padding: '24px 8px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '0.88rem' }}>
                  Đang tải dữ liệu từ Google Sheets...
                </div>
              ) : !workspaceConnected && !spreadsheetInfo && graves.length === 0 ? (
                <div style={{ padding: '20px 10px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '0.86rem', lineHeight: 1.55 }}>
                  Kết nối tài khoản Google để lưu danh sách mộ vào <strong>Google Sheets cá nhân</strong> và tạo lịch nhắc trên <strong>Google Calendar</strong>.
                  <div style={{ marginTop: 12, display: 'flex', justifyContent: 'center' }}>
                    <GoogleAuthorizeButton
                      onClick={handleAuthorizeWorkspace}
                      label="Kết nối Google Sheets & Lịch"
                      disabled={loadingWorkspace}
                    />
                  </div>
                </div>
              ) : filteredGraves.length === 0 ? (
                <div style={{ padding: '20px 10px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '0.86rem' }}>
                  {graves.length === 0
                    ? 'Chưa có phần mộ nào trong Google Sheets. Hãy bấm "Lưu vị trí hiện tại" để lưu phần mộ đầu tiên.'
                    : 'Không tìm thấy phần mộ phù hợp với từ khóa.'}
                </div>
              ) : (
                <div className="grave-list">
                  {filteredGraves.map((item) => {
                    const dist = userPosition
                      ? computeDistanceMeters(
                          userPosition.lat,
                          userPosition.lng,
                          item.latitude,
                          item.longitude
                        )
                      : null;
                    const isSelected = selectedGrave?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`grave-item ${isSelected ? 'selected' : ''}`}
                        onClick={() => setSelectedId(item.id)}
                      >
                        <div className="grave-item-top">
                          <span className="grave-item-name">{item.fullName}</span>
                          <span className="rel-chip">{item.relationship}</span>
                        </div>
                        <div className="grave-item-meta">
                          {item.cemeteryName && <span>{item.cemeteryName}</span>}
                          {item.plotLocation && <span>· {item.plotLocation}</span>}
                        </div>
                        <div className="grave-item-meta">
                          {dist !== null && (
                            <span className="dist-tag mono">Cách {formatDistanceVi(dist)}</span>
                          )}
                          {item.lunarAnniversary && <span>· Giỗ: {item.lunarAnniversary}</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </aside>

          {/* Right Main Stage — Live Map ALWAYS shown first */}
          <section className="main-stage">
            <section className="card nav-card">
              <div className="tab-bar">
                <div className="tab-group" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={navTab === 'map'}
                    className={`tab-btn ${navTab === 'map' ? 'active' : ''}`}
                    onClick={() => setNavTab('map')}
                  >
                    <MapIcon size={16} />
                    Bản đồ đi theo (Vệ tinh)
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={navTab === 'compass'}
                    className={`tab-btn ${navTab === 'compass' ? 'active' : ''}`}
                    onClick={() => setNavTab('compass')}
                  >
                    <Compass size={16} />
                    La bàn &amp; Radar GPS
                  </button>
                </div>
                <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  {navTab === 'map'
                    ? 'Bật GPS để chấm xanh bám theo bạn đi thẳng tới mộ'
                    : 'Mũi tên la bàn & sơ đồ khoảng cách từng mét'}
                </span>
              </div>

              {navTab === 'map' ? (
                <LiveCemeteryMap
                  graves={graves}
                  selectedGrave={selectedGrave}
                  userPosition={userPosition}
                  gpsLoading={gpsLoading}
                  gpsError={gpsError}
                  savingCurrentLoc={savingCurrentLoc}
                  onRequestGps={requestGps}
                  onSaveCurrentLocation={handleSaveCurrentLocation}
                  onSaveRecordedPathNewGrave={handleSaveRecordedPathNewGrave}
                  onAttachPathToGrave={handleAttachPathToGrave}
                  onFineTuneGravePin={handleFineTuneGravePin}
                  onSelectGrave={(id) => setSelectedId(id)}
                  onPickCoordinates={(lat, lng) => openNewGraveModal({ lat, lng })}
                />
              ) : (
                <CompassRadar
                  selectedGrave={selectedGrave}
                  allGraves={graves}
                  userPosition={userPosition}
                  gpsLoading={gpsLoading}
                  gpsError={gpsError}
                  onRequestGps={requestGps}
                  onSelectGrave={(id) => setSelectedId(id)}
                />
              )}
            </section>

            {selectedGrave ? (
              <article className="card detail-card">
                <div className="detail-header">
                  <div>
                    <div className="detail-badges">
                      <span className="badge-jade">{selectedGrave.relationship}</span>
                      {selectedGrave.birthDeathYears && (
                        <span className="badge-stone">{selectedGrave.birthDeathYears}</span>
                      )}
                      {selectedGrave.facingDirection && (
                        <span className="badge-stone">
                          Hướng bia: {selectedGrave.facingDirection}
                        </span>
                      )}
                      {selectedGrave.lunarAnniversary && (
                        <span className="badge-amber">
                          Ngày giỗ: {selectedGrave.lunarAnniversary}
                        </span>
                      )}
                      {selectedGrave.pathPoints && selectedGrave.pathPoints.length >= 2 && (
                        <span className="badge-jade">
                          Đường đi bộ ({selectedGrave.pathPoints.length} điểm
                          {selectedGrave.checkpoints && selectedGrave.checkpoints.length > 0
                            ? ` · ${selectedGrave.checkpoints.length} mốc rẽ`
                            : ''}
                          )
                        </span>
                      )}
                      {selectedDistance !== null && (
                        <span className="badge-jade mono">
                          Cách bạn {formatDistanceVi(selectedDistance)}
                        </span>
                      )}
                    </div>
                    <h2 className="detail-title serif">{selectedGrave.fullName}</h2>
                    {selectedGrave.cemeteryName && (
                      <div style={{ color: 'var(--ink-muted)', fontSize: '0.92rem' }}>
                        {selectedGrave.cemeteryName}
                        {selectedGrave.plotLocation ? ` — ${selectedGrave.plotLocation}` : ''}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openEditGraveModal(selectedGrave)}
                    >
                      <Pencil size={14} />
                      Sửa
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleDeleteGrave(selectedGrave)}
                      aria-label="Xóa phần mộ"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {/* Quick Outdoor Action Buttons */}
                <div className="action-strip">
                  <a
                    href={buildExternalGoogleMapsNavUrl(
                      selectedGrave.latitude,
                      selectedGrave.longitude
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary"
                  >
                    <Navigation size={16} />
                    Chỉ đường Google Maps
                  </a>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleShareGrave(selectedGrave)}
                  >
                    <Share2 size={16} />
                    Chia sẻ cho người thân
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleMarkVisited(selectedGrave)}
                  >
                    <CheckCircle2 size={16} />
                    Đã viếng hôm nay
                  </button>

                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => handleCopyCoords(selectedGrave)}
                  >
                    <Copy size={15} />
                    Copy tọa độ
                  </button>
                </div>

                <div className="info-grid">
                  {selectedGrave.photoDataUrl && (
                    <div className="info-box highlight" style={{ gridColumn: '1 / -1' }}>
                      <div className="info-label">
                        <MapPin size={13} />
                        Ảnh nhận diện bia mộ (đối chiếu 5m cuối)
                      </div>
                      <img
                        src={selectedGrave.photoDataUrl}
                        alt={`Ảnh bia mộ ${selectedGrave.fullName}`}
                        className="grave-photo-preview"
                        style={{ marginTop: 8 }}
                      />
                    </div>
                  )}

                  {selectedGrave.landmarks && (
                    <div className="info-box highlight">
                      <div className="info-label">
                        <MapPin size={13} />
                        Mốc nhận diện xung quanh
                      </div>
                      <div className="info-value">{selectedGrave.landmarks}</div>
                    </div>
                  )}

                  <div className="info-box">
                    <div className="info-label">
                      <Crosshair size={13} />
                      Tọa độ GPS đã lưu
                    </div>
                    <div className="info-value mono">
                      {formatCoords(selectedGrave.latitude, selectedGrave.longitude)}
                      {selectedGrave.accuracyMeters > 0 && (
                        <span style={{ color: 'var(--ink-soft)', marginLeft: 8, fontSize: '0.82rem' }}>
                          (±{selectedGrave.accuracyMeters}m)
                        </span>
                      )}
                    </div>
                    {selectedGrave.address && (
                      <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 4 }}>
                        {selectedGrave.address}
                      </div>
                    )}
                  </div>

                  <div className="info-box">
                    <div className="info-label">
                      <Calendar size={13} />
                      Lịch sử viếng thăm
                    </div>
                    <div className="info-value">
                      Lần gần nhất:{' '}
                      <strong>{formatVietnameseDate(selectedGrave.lastVisitedAt)}</strong>
                      <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                        Tổng số lần đã ghi nhận: {selectedGrave.visitCount} lần
                      </div>
                    </div>
                  </div>

                  {selectedGrave.notes && (
                    <div className="info-box" style={{ gridColumn: '1 / -1' }}>
                      <div className="info-label">Ghi chú thêm</div>
                      <div className="info-value">{selectedGrave.notes}</div>
                    </div>
                  )}
                </div>
              </article>
            ) : (
              <section className="card" style={{ padding: 20 }}>
                <div className="empty-steps" style={{ marginTop: 0 }}>
                  <div className="step-card">
                    <div className="step-num">1</div>
                    <strong style={{ display: 'block', marginBottom: 4 }}>Bắt đầu đi &amp; ghi mốc rẽ</strong>
                    <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                      Đứng ở cổng nghĩa trang bấm <strong>Bắt đầu đi &amp; ghi đường</strong>, đi tới chỗ ngoặt bấm <strong>Ghi mốc rẽ</strong> (Rẽ trái/phải, Vào hàng mộ) rồi bấm <strong>Đến nơi &amp; Lưu</strong>.
                    </span>
                  </div>
                  <div className="step-card">
                    <div className="step-num">2</div>
                    <strong style={{ display: 'block', marginBottom: 4 }}>Chỉnh ghim &amp; chụp ảnh bia mộ</strong>
                    <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                      Phóng to ảnh vệ tinh tới mức 22x kéo chỉnh ghim trúng đúng ngôi mộ, kèm chụp ảnh bia mộ để 5m cuối không bao giờ nhầm giữa nhiều mộ sát nhau.
                    </span>
                  </div>
                  <div className="step-card">
                    <div className="step-num">3</div>
                    <strong style={{ display: 'block', marginBottom: 4 }}>Lưu Google Sheets &amp; nhắc Lịch</strong>
                    <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                      Toàn bộ tọa độ, đường đi, mốc rẽ và ngày giỗ lưu trong Google Sheets cá nhân trên Drive và tự nhắc trên Google Calendar.
                    </span>
                  </div>
                </div>
              </section>
            )}
          </section>
        </main>
      )}

      {formOpen && (
        <GraveFormModal
          initialRecord={editingRecord}
          initialCoords={pickedCoords}
          initialPathPoints={pickedPathPoints}
          initialCheckpoints={pickedCheckpoints}
          userPosition={userPosition}
          isSignedIn={workspaceConnected}
          onClose={() => {
            setFormOpen(false);
            setEditingRecord(null);
            setPickedCoords(null);
            setPickedPathPoints(null);
            setPickedCheckpoints(null);
          }}
          onSubmit={handleSaveGrave}
        />
      )}

      {annivModalOpen && (
        <AnniversaryFormModal
          initialRecord={editingAnniv}
          presetLunar={presetLunar}
          graves={graves}
          isSignedIn={workspaceConnected}
          onClose={() => {
            setAnnivModalOpen(false);
            setEditingAnniv(null);
            setPresetLunar(null);
          }}
          onSubmit={handleSaveAnniversary}
        />
      )}

      {pendingAction && (
        <WorkspaceConfirmModal
          pending={pendingAction}
          busy={confirmBusy}
          onConfirm={handleExecuteConfirmedAction}
          onCancel={() => setPendingAction(null)}
        />
      )}

      {installModalOpen && (
        <InstallAppModal
          isIos={isIos}
          canPromptInstall={Boolean(deferredInstallPrompt)}
          onTriggerNativeInstall={handleTriggerNativeInstall}
          onClose={() => setInstallModalOpen(false)}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
