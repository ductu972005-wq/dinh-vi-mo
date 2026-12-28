import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Calendar as CalendarIcon,
  CalendarCheck2,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Flame,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AnniversaryRecord, CalendarEventSummary, GraveRecord } from '../types';
import { buildExternalGoogleMapsPinUrl } from '../utils/geo';
import {
  buildAnniversaryIcs,
  convertSolar2Lunar,
  doesSolarDateMatchAnniversary,
  downloadIcsFile,
  formatLunarFull,
  formatLunarShort,
  formatSolarVi,
  getCanChiDay,
  getCanChiMonth,
  getCanChiYear,
  getHolidaysForSolarDate,
  getNextSolarDateForLunarAnniversary,
  getUpcomingHolidays,
  isSameDay,
  startOfDay,
  WEEKDAYS_SHORT_VI,
} from '../utils/lunar';

interface CalendarAnniversaryViewProps {
  anniversaries: AnniversaryRecord[];
  graves: GraveRecord[];
  calendarEvents: CalendarEventSummary[];
  isWorkspaceConnected: boolean;
  notifPermission: NotificationPermission | 'unsupported';
  onRequestNotificationPermission: () => void;
  onAddAnniversary: (preset?: { day: number; month: number; isLeap?: boolean }) => void;
  onEditAnniversary: (record: AnniversaryRecord) => void;
  onDeleteAnniversary: (record: AnniversaryRecord) => void;
  onSyncCalendarReminder: (record: AnniversaryRecord, linkedGrave: GraveRecord | null) => void;
  onJumpToGrave: (graveId: string) => void;
  onNotifyToast: (msg: string) => void;
}

export function CalendarAnniversaryView({
  anniversaries,
  graves,
  calendarEvents,
  isWorkspaceConnected,
  notifPermission,
  onRequestNotificationPermission,
  onAddAnniversary,
  onEditAnniversary,
  onDeleteAnniversary,
  onSyncCalendarReminder,
  onJumpToGrave,
  onNotifyToast,
}: CalendarAnniversaryViewProps) {
  const today = useMemo(() => startOfDay(new Date()), []);
  const todayLunar = useMemo(
    () => convertSolar2Lunar(today.getDate(), today.getMonth() + 1, today.getFullYear()),
    [today]
  );
  const todayHolidays = useMemo(() => getHolidaysForSolarDate(today), [today]);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth()); // 0-indexed
  const [selectedDate, setSelectedDate] = useState<Date>(today);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const selectedLunar = useMemo(
    () =>
      convertSolar2Lunar(
        selectedDate.getDate(),
        selectedDate.getMonth() + 1,
        selectedDate.getFullYear()
      ),
    [selectedDate]
  );

  const selectedHolidays = useMemo(
    () => getHolidaysForSolarDate(selectedDate),
    [selectedDate]
  );

  const selectedDayAnniversaries = useMemo(
    () =>
      anniversaries.filter((a) =>
        doesSolarDateMatchAnniversary(selectedDate, a.lunarDay, a.lunarMonth, a.isLeapMonth)
      ),
    [anniversaries, selectedDate]
  );

  // Upcoming anniversaries sorted by soonest solar date
  const upcomingAnniversaries = useMemo(() => {
    return anniversaries
      .map((item) => {
        const next = getNextSolarDateForLunarAnniversary(
          item.lunarDay,
          item.lunarMonth,
          item.isLeapMonth,
          today
        );
        const linkedGrave = item.graveId
          ? graves.find((g) => g.id === item.graveId) ?? null
          : null;
        return {
          record: item,
          nextSolarDate: next.solarDate,
          nextLunarYear: next.lunarYear,
          daysUntil: next.daysUntil,
          isWithinReminder: next.daysUntil <= item.remindDaysBefore,
          linkedGrave,
        };
      })
      .sort((a, b) => a.daysUntil - b.daysUntil);
  }, [anniversaries, graves, today]);

  const upcomingHolidays = useMemo(() => getUpcomingHolidays(today, 95), [today]);

  // Build 42-day grid for current viewMonth/viewYear (Monday-first or Sunday-first — using Sunday-first standard VN calendar)
  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstOfMonth.getDay(); // 0 = Sun
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

    return Array.from({ length: totalCells }, (_, idx) => {
      const date = new Date(viewYear, viewMonth, idx - startWeekday + 1);
      const inCurrentMonth = date.getMonth() === viewMonth;
      const lunar = convertSolar2Lunar(date.getDate(), date.getMonth() + 1, date.getFullYear());
      const holidays = getHolidaysForSolarDate(date);
      const dayAnnivs = anniversaries.filter((a) =>
        doesSolarDateMatchAnniversary(date, a.lunarDay, a.lunarMonth, a.isLeapMonth)
      );
      return {
        date,
        inCurrentMonth,
        lunar,
        holidays,
        dayAnnivs,
        isToday: isSameDay(date, today),
        isSelected: isSameDay(date, selectedDate),
      };
    });
  }, [viewYear, viewMonth, anniversaries, today, selectedDate]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDate(today);
  };

  const handleExportSingleIcs = (item: (typeof upcomingAnniversaries)[number]) => {
    const { record, nextSolarDate, linkedGrave } = item;
    const lunarLabel = `${record.lunarDay}/${record.lunarMonth}${record.isLeapMonth ? ' nhuận' : ''} ÂL`;
    const descParts = [
      `Ngày giỗ ${record.deceasedName} (${record.relationship})`,
      `Ngày Âm lịch: ${lunarLabel}`,
      record.notes ? `Ghi chú: ${record.notes}` : '',
      linkedGrave
        ? `Vị trí mộ: ${linkedGrave.cemeteryName || ''} ${linkedGrave.plotLocation || ''}`.trim()
        : '',
      linkedGrave?.landmarks ? `Mốc nhận diện: ${linkedGrave.landmarks}` : '',
      linkedGrave
        ? `Mở bản đồ dẫn đường: ${buildExternalGoogleMapsPinUrl(linkedGrave.latitude, linkedGrave.longitude)}`
        : '',
    ].filter(Boolean);

    const ics = buildAnniversaryIcs({
      title: `Ngày giỗ ${record.deceasedName}`,
      solarDate: nextSolarDate,
      lunarLabel,
      remindDaysBefore: record.remindDaysBefore,
      description: descParts.join('\n'),
      location: linkedGrave?.cemeteryName || linkedGrave?.address || undefined,
    });
    const safeSlug = record.deceasedName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .toLowerCase()
      .slice(0, 32);
    downloadIcsFile(`ngay-gio-${safeSlug || 'giatien'}.ics`, ics);
    onNotifyToast('Đã tải tệp Lịch (.ics) — mở tệp để điện thoại tự động nhắc chuông trước ngày giỗ!');
  };

  const formatCountdown = (days: number) => {
    if (days === 0) return 'Hôm nay';
    if (days === 1) return 'Ngày mai';
    return `Còn ${days} ngày`;
  };

  return (
    <div className="calendar-page">
      {/* Today Vạn Niên Hero Card */}
      <section className="today-van-nien">
        <div className="today-van-nien-main">
          <div>
            <div className="today-kicker">Hôm nay · Lịch Vạn Niên Việt Nam</div>
            <h2 className="serif today-solar-title">{formatSolarVi(today)}</h2>
            <div className="today-lunar-line">
              <strong>{formatLunarFull(todayLunar)}</strong>
              <span className="today-canchi">
                Ngày {getCanChiDay(todayLunar.jd)} · Tháng{' '}
                {getCanChiMonth(todayLunar.month, todayLunar.year)} · Năm{' '}
                {getCanChiYear(todayLunar.year)}
              </span>
            </div>
            {(todayHolidays.length > 0 || todayLunar.day === 1 || todayLunar.day === 15) && (
              <div className="detail-badges" style={{ marginTop: 10 }}>
                {todayLunar.day === 1 && (
                  <span className="van-nien-pill">Mùng 1 đầu tháng Âm lịch</span>
                )}
                {todayLunar.day === 15 && (
                  <span className="van-nien-pill">Ngày Rằm (15 Âm lịch)</span>
                )}
                {todayHolidays.map((h) => (
                  <span key={h.id} className="van-nien-pill">
                    {h.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="today-van-nien-actions">
            <button
              type="button"
              className="btn quick-capture-btn"
              onClick={() => onAddAnniversary()}
            >
              <Plus size={18} />
              Thêm ngày giỗ mới
            </button>

            {notifPermission !== 'unsupported' && (
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  background:
                    notifPermission === 'granted'
                      ? 'rgba(255,255,255,0.16)'
                      : 'rgba(245,230,204,0.2)',
                  color: '#f8f5ee',
                  borderColor: 'rgba(248,245,238,0.28)',
                }}
                onClick={onRequestNotificationPermission}
              >
                {notifPermission === 'granted' ? <BellRing size={15} /> : <Bell size={15} />}
                {notifPermission === 'granted'
                  ? 'Đã bật thông báo nhắc'
                  : notifPermission === 'denied'
                    ? 'Thông báo đang bị chặn trong trình duyệt'
                    : 'Bật thông báo nhắc trên máy'}
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="calendar-grid-layout">
        {/* Left: Dual Solar-Lunar Monthly Calendar + Selected Date Inspector */}
        <div className="calendar-left-col">
          <section className="card cal-card">
            <div className="cal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={goPrevMonth}
                  aria-label="Tháng trước"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={goNextMonth}
                  aria-label="Tháng sau"
                >
                  <ChevronRight size={16} />
                </button>
                <h3 className="cal-month-title">
                  Tháng {viewMonth + 1} / {viewYear}
                </h3>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <select
                  className="select"
                  style={{ width: 'auto', padding: '6px 10px', fontSize: '0.84rem' }}
                  aria-label="Chọn năm"
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                >
                  {Array.from({ length: 11 }, (_, i) => today.getFullYear() - 2 + i).map((yr) => (
                    <option key={yr} value={yr}>
                      Năm {yr}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-secondary btn-sm" onClick={goToday}>
                  Hôm nay
                </button>
              </div>
            </div>

            {/* Legend */}
            <div className="cal-legend">
              <span className="legend-item">
                <span className="dot dot-anniv" /> Ngày giỗ gia đình
              </span>
              <span className="legend-item">
                <span className="dot dot-holiday" /> Ngày lễ / Thanh Minh
              </span>
              <span className="legend-item">
                <span className="lunar-m1-sample">1/x</span> Mùng 1 &amp; Rằm ÂL
              </span>
            </div>

            {/* Weekday header */}
            <div className="cal-weekdays">
              {WEEKDAYS_SHORT_VI.map((wd, idx) => (
                <div key={wd} className={`cal-weekday ${idx === 0 ? 'sun' : ''}`}>
                  {wd}
                </div>
              ))}
            </div>

            {/* Calendar cells */}
            <div className="cal-days">
              {calendarCells.map((cell) => {
                const isSpecialLunar = cell.lunar.day === 1 || cell.lunar.day === 15;
                const lunarLabel =
                  cell.lunar.day === 1
                    ? `${cell.lunar.day}/${cell.lunar.month}${cell.lunar.isLeap ? 'N' : ''}`
                    : String(cell.lunar.day);
                const isSunday = cell.date.getDay() === 0;
                return (
                  <button
                    key={cell.date.toISOString()}
                    type="button"
                    className={[
                      'cal-cell',
                      !cell.inCurrentMonth ? 'outside' : '',
                      cell.isToday ? 'today' : '',
                      cell.isSelected ? 'selected' : '',
                      cell.dayAnnivs.length > 0 ? 'has-anniv' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => {
                      setSelectedDate(cell.date);
                      if (!cell.inCurrentMonth) {
                        setViewYear(cell.date.getFullYear());
                        setViewMonth(cell.date.getMonth());
                      }
                    }}
                  >
                    <span className={`cal-solar-num ${isSunday ? 'sun' : ''}`}>
                      {cell.date.getDate()}
                    </span>
                    <span className={`cal-lunar-num ${isSpecialLunar ? 'special' : ''}`}>
                      {lunarLabel}
                    </span>
                    {(cell.dayAnnivs.length > 0 || cell.holidays.length > 0) && (
                      <span className="cal-dots">
                        {cell.dayAnnivs.length > 0 && <span className="dot dot-anniv" />}
                        {cell.holidays.length > 0 && <span className="dot dot-holiday" />}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Selected Date Details */}
          <section className="card selected-day-card">
            <div className="selected-day-top">
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-soft)', textTransform: 'uppercase' }}>
                  Chi tiết ngày đang chọn
                </div>
                <h3 className="serif" style={{ margin: '4px 0 4px', fontSize: '1.25rem' }}>
                  {formatSolarVi(selectedDate)}
                </h3>
                <div style={{ fontSize: '0.9rem', color: 'var(--primary)', fontWeight: 600 }}>
                  {formatLunarFull(selectedLunar)}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                  Ngày {getCanChiDay(selectedLunar.jd)} · Tháng{' '}
                  {getCanChiMonth(selectedLunar.month, selectedLunar.year)}
                </div>
              </div>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  onAddAnniversary({
                    day: selectedLunar.day,
                    month: selectedLunar.month,
                    isLeap: selectedLunar.isLeap,
                  })
                }
              >
                <CalendarPlus size={15} />
                Lưu ngày giỗ ({selectedLunar.day}/{selectedLunar.month} ÂL)
              </button>
            </div>

            {selectedDayAnniversaries.length > 0 && (
              <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {selectedDayAnniversaries.map((ann) => (
                  <div key={ann.id} className="alert-banner alert-warning">
                    <div>
                      <strong>
                        <Flame size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                        Ngày giỗ {ann.deceasedName} ({ann.relationship})
                      </strong>
                      {ann.notes && (
                        <div style={{ fontSize: '0.82rem', marginTop: 3 }}>{ann.notes}</div>
                      )}
                    </div>
                    {ann.graveId && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onJumpToGrave(ann.graveId)}
                      >
                        <MapPin size={14} />
                        Xem mộ
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {selectedHolidays.length > 0 && (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {selectedHolidays.map((h) => (
                  <div key={h.id} className="alert-banner alert-info">
                    <div>
                      <strong>
                        <Sparkles size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                        {h.name}
                      </strong>
                      <div style={{ fontSize: '0.82rem', marginTop: 2 }}>{h.description}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedDayAnniversaries.length === 0 && selectedHolidays.length === 0 && (
              <div style={{ marginTop: 12, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
                {selectedLunar.day === 1
                  ? 'Hôm nay là Mùng 1 đầu tháng Âm lịch — ngày thắp hương gia tiên.'
                  : selectedLunar.day === 15
                    ? 'Hôm nay là Ngày Rằm (15 Âm lịch) — ngày cúng lễ gia tiên.'
                    : 'Không có ngày lễ hoặc ngày giỗ nào trùng vào ngày này.'}
              </div>
            )}
          </section>
        </div>

        {/* Right: Saved Death Anniversaries + Upcoming Holidays */}
        <div className="calendar-right-col">
          {/* Family Anniversaries List */}
          <section className="card list-panel">
            <div className="list-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Flame size={18} color="var(--accent)" />
                Ngày giỗ gia đình ({upcomingAnniversaries.length})
              </h3>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onAddAnniversary()}
              >
                <Plus size={15} />
                Thêm
              </button>
            </div>

            {!isWorkspaceConnected ? (
              <div style={{ padding: '18px 10px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '0.86rem', lineHeight: 1.55 }}>
                Kết nối <strong>Google Sheets &amp; Lịch Google</strong> để lưu ngày giỗ gia đình vào Drive cá nhân và tự tạo lịch nhắc chuông trên điện thoại.
              </div>
            ) : upcomingAnniversaries.length === 0 ? (
              <div style={{ padding: '18px 10px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '0.86rem', lineHeight: 1.55 }}>
                Chưa có ngày giỗ nào trong bảng tính. Bấm <strong>Thêm</strong> để lưu ngày giỗ ông bà và tự tạo nhắc lịch!
              </div>
            ) : (
              <div className="anniv-list">
                {upcomingAnniversaries.map((item) => {
                  const { record, nextSolarDate, daysUntil, isWithinReminder, linkedGrave } = item;
                  return (
                    <div
                      key={record.id}
                      className={`anniv-card ${isWithinReminder ? 'due-soon' : ''}`}
                    >
                      <div className="anniv-card-top">
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '0.96rem' }}>{record.deceasedName}</strong>
                            <span className="rel-chip">{record.relationship}</span>
                            {record.calendarEventId && (
                              <span className="badge-jade" style={{ fontSize: '0.7rem', padding: '2px 7px' }}>
                                Đã có trên Lịch Google
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '0.84rem', color: 'var(--primary)', fontWeight: 600, marginTop: 4 }}>
                            Ngày {record.lunarDay}/{record.lunarMonth}
                            {record.isLeapMonth ? ' nhuận' : ''} Âm lịch
                          </div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                            Tới đây: <strong>{formatSolarVi(nextSolarDate)}</strong> · Nhắc trước{' '}
                            {record.remindDaysBefore} ngày
                          </div>
                        </div>

                        <span
                          className={`countdown-pill mono ${
                            daysUntil <= 1
                              ? 'urgent'
                              : isWithinReminder
                                ? 'soon'
                                : 'normal'
                          }`}
                        >
                          {formatCountdown(daysUntil)}
                        </span>
                      </div>

                      {record.notes && (
                        <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 8, lineHeight: 1.45 }}>
                          {record.notes}
                        </div>
                      )}

                      <div className="anniv-card-actions">
                        {linkedGrave && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => onJumpToGrave(linkedGrave.id)}
                          >
                            <MapPin size={14} />
                            Dẫn đường ra mộ
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-accent btn-sm"
                          onClick={() => onSyncCalendarReminder(record, linkedGrave)}
                          title="Tạo hoặc cập nhật sự kiện nhắc trước tự động trên Google Calendar"
                        >
                          <CalendarCheck2 size={14} />
                          {record.calendarEventId ? 'Cập nhật Lịch Google' : 'Nhắc trên Lịch Google'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleExportSingleIcs(item)}
                          title="Tải tệp lịch (.ics) để mở bằng Apple Calendar trên iPhone"
                        >
                          <Download size={14} />
                          Tải .ics
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onEditAnniversary(record)}
                          aria-label="Sửa ngày giỗ"
                        >
                          <Pencil size={14} />
                        </button>
                        {confirmDeleteId === record.id ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-danger-soft btn-sm"
                              onClick={() => {
                                onDeleteAnniversary(record);
                                setConfirmDeleteId(null);
                              }}
                            >
                              Xóa
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Hủy
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setConfirmDeleteId(record.id)}
                            aria-label="Xóa ngày giỗ"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {calendarEvents.length > 0 && (
            <section className="card list-panel">
              <div className="list-header">
                <h3 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <CalendarCheck2 size={18} color="var(--primary)" />
                  Lịch nhắc sắp tới trên Google Calendar
                </h3>
                <span className="count-badge">{calendarEvents.length}</span>
              </div>
              <div className="holiday-list">
                {calendarEvents.map((ev) => (
                  <div key={ev.id} className="holiday-row" style={{ cursor: 'default' }}>
                    <div style={{ textAlign: 'left', minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: '0.86rem', color: 'var(--ink)' }}>
                        {ev.summary}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', marginTop: 2 }} className="mono">
                        {ev.startDate.slice(0, 10)}
                      </div>
                    </div>
                    {ev.htmlLink && (
                      <a
                        href={ev.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-ghost btn-sm"
                        aria-label="Mở trên Google Calendar"
                      >
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Upcoming Holidays */}
          <section className="card list-panel">
            <div className="list-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <CalendarIcon size={18} color="var(--primary)" />
                Ngày lễ sắp tới (90 ngày)
              </h3>
              <span className="count-badge">{upcomingHolidays.length}</span>
            </div>

            <div className="holiday-list">
              {upcomingHolidays.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  className={`holiday-row ${h.category === 'memorial' ? 'memorial' : ''}`}
                  onClick={() => {
                    setSelectedDate(h.solarDate);
                    setViewYear(h.solarDate.getFullYear());
                    setViewMonth(h.solarDate.getMonth());
                  }}
                >
                  <div style={{ textAlign: 'left' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.89rem', color: 'var(--ink)' }}>
                      {h.name}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                      {formatSolarVi(h.solarDate)} · {formatLunarShort(h.lunarDate)}
                    </div>
                  </div>
                  <span
                    className={`countdown-pill mono ${
                      h.daysUntil <= 7 ? 'soon' : 'normal'
                    }`}
                  >
                    {formatCountdown(h.daysUntil)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
