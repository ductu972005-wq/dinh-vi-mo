import React, { useMemo, useState } from 'react';
import { Bell, Calendar, Save, X } from 'lucide-react';
import {
  RELATIONSHIPS,
  type AnniversaryFormInput,
  type AnniversaryRecord,
  type GraveRecord,
  type Relationship,
} from '../types';
import { formatSolarVi, getNextSolarDateForLunarAnniversary } from '../utils/lunar';
import { formatUserFriendlyFirestoreError } from '../firebase';

interface AnniversaryFormModalProps {
  initialRecord?: AnniversaryRecord | null;
  presetLunar?: { day: number; month: number; isLeap?: boolean } | null;
  graves: GraveRecord[];
  isSignedIn: boolean;
  onClose: () => void;
  onSubmit: (data: AnniversaryFormInput) => Promise<void>;
}

const REMIND_OPTIONS = [
  { value: 1, label: 'Trước 1 ngày' },
  { value: 3, label: 'Trước 3 ngày' },
  { value: 5, label: 'Trước 5 ngày' },
  { value: 7, label: 'Trước 7 ngày (1 tuần)' },
  { value: 14, label: 'Trước 14 ngày (2 tuần)' },
  { value: 30, label: 'Trước 30 ngày (1 tháng)' },
];

export function AnniversaryFormModal({
  initialRecord,
  presetLunar,
  graves,
  isSignedIn,
  onClose,
  onSubmit,
}: AnniversaryFormModalProps) {
  const [deceasedName, setDeceasedName] = useState(initialRecord?.deceasedName ?? '');
  const [relationship, setRelationship] = useState<Relationship>(
    initialRecord?.relationship ?? 'Ông nội'
  );
  const [lunarDay, setLunarDay] = useState<number>(
    initialRecord?.lunarDay ?? presetLunar?.day ?? 15
  );
  const [lunarMonth, setLunarMonth] = useState<number>(
    initialRecord?.lunarMonth ?? presetLunar?.month ?? 8
  );
  const [isLeapMonth, setIsLeapMonth] = useState<boolean>(
    initialRecord?.isLeapMonth ?? presetLunar?.isLeap ?? false
  );
  const [remindDaysBefore, setRemindDaysBefore] = useState<number>(
    initialRecord?.remindDaysBefore ?? 7
  );
  const [graveId, setGraveId] = useState<string>(() =>
    initialRecord?.graveId && graves.some((g) => g.id === initialRecord.graveId)
      ? initialRecord.graveId
      : ''
  );
  const [notes, setNotes] = useState<string>(initialRecord?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const previewNext = useMemo(
    () => getNextSolarDateForLunarAnniversary(lunarDay, lunarMonth, isLeapMonth),
    [lunarDay, lunarMonth, isLeapMonth]
  );

  const handleGraveSelect = (selectedId: string) => {
    setGraveId(selectedId);
    const matched = graves.find((g) => g.id === selectedId);
    if (matched && !deceasedName.trim()) {
      setDeceasedName(matched.fullName);
      setRelationship(matched.relationship);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const trimmed = deceasedName.trim();
    if (!trimmed) {
      setErrorMessage('Vui lòng nhập tên người đã khuất.');
      return;
    }
    if (lunarDay < 1 || lunarDay > 30 || lunarMonth < 1 || lunarMonth > 12) {
      setErrorMessage('Ngày/tháng Âm lịch không hợp lệ.');
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        deceasedName: trimmed.slice(0, 120),
        relationship,
        lunarDay,
        lunarMonth,
        isLeapMonth,
        remindDaysBefore: Math.max(0, Math.min(60, Math.round(remindDaysBefore))),
        graveId: graveId.slice(0, 128),
        notes: notes.trim().slice(0, 500),
      });
    } catch (err) {
      setErrorMessage(
        formatUserFriendlyFirestoreError(err, 'Không thể lưu ngày giỗ lúc này. Vui lòng thử lại.')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="anniv-form-title"
    >
      <div className="modal-sheet">
        <div className="modal-header">
          <h2 id="anniv-form-title">
            {initialRecord ? 'Chỉnh sửa ngày giỗ' : 'Lưu ngày giỗ & cài nhắc trước'}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'contents' }}>
          <div className="modal-body">
            {graves.length > 0 && (
              <div className="field">
                <label htmlFor="anniv-grave">Liên kết với phần mộ đã lưu (tùy chọn)</label>
                <select
                  id="anniv-grave"
                  className="select"
                  value={graveId}
                  onChange={(e) => handleGraveSelect(e.target.value)}
                >
                  <option value="">— Không liên kết (chỉ lưu ngày giỗ) —</option>
                  {graves.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.fullName} ({g.relationship})
                      {g.cemeteryName ? ` · ${g.cemeteryName}` : ''}
                    </option>
                  ))}
                </select>
                <span className="field-hint">
                  Khi đến ngày giỗ, bạn có thể bấm thẳng từ thông báo nhắc để dẫn đường ra mộ.
                </span>
              </div>
            )}

            <div className="form-grid">
              <div className="field">
                <label htmlFor="anniv-name">Họ tên / Danh xưng *</label>
                <input
                  id="anniv-name"
                  className="input"
                  type="text"
                  maxLength={120}
                  placeholder="Vd: Ông nội Nguyễn Văn An"
                  value={deceasedName}
                  onChange={(e) => setDeceasedName(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="anniv-rel">Vai vế / Mối quan hệ</label>
                <select
                  id="anniv-rel"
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
                <label htmlFor="anniv-day">Ngày Âm lịch *</label>
                <select
                  id="anniv-day"
                  className="select"
                  value={lunarDay}
                  onChange={(e) => setLunarDay(Number(e.target.value))}
                >
                  {Array.from({ length: 30 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      Ngày {d <= 10 ? `Mùng ${d}` : d} Âm lịch
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="anniv-month">Tháng Âm lịch *</label>
                <select
                  id="anniv-month"
                  className="select"
                  value={lunarMonth}
                  onChange={(e) => setLunarMonth(Number(e.target.value))}
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      Tháng {m === 1 ? 'Giêng (1)' : m === 12 ? 'Chạp (12)' : m} Âm lịch
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="anniv-remind">Nhắc trước bao nhiêu ngày</label>
                <select
                  id="anniv-remind"
                  className="select"
                  value={remindDaysBefore}
                  onChange={(e) => setRemindDaysBefore(Number(e.target.value))}
                >
                  {REMIND_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    cursor: 'pointer',
                    minHeight: 40,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isLeapMonth}
                    onChange={(e) => setIsLeapMonth(e.target.checked)}
                  />
                  <span>Tháng nhuận (nếu giỗ vào tháng nhuận)</span>
                </label>
              </div>
            </div>

            {/* Live Lunar-to-Solar Preview */}
            <div className="alert-banner alert-info">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Calendar size={18} style={{ flexShrink: 0 }} />
                <div>
                  <strong>Ngày giỗ sắp tới:</strong> {formatSolarVi(previewNext.solarDate)}{' '}
                  <span className="mono">
                    (
                    {previewNext.daysUntil === 0
                      ? 'Hôm nay'
                      : previewNext.daysUntil === 1
                        ? 'Ngày mai'
                        : `còn ${previewNext.daysUntil} ngày`}
                    )
                  </span>
                </div>
              </div>
            </div>

            <div className="field">
              <label htmlFor="anniv-notes">Ghi chú chuẩn bị lễ cúng</label>
              <textarea
                id="anniv-notes"
                className="textarea"
                rows={3}
                maxLength={500}
                placeholder="Vd: Mời cô chú bên nội, mua hoa cúc vàng, trái cây ngũ quả, ra thắp hương từ sáng..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            {!isSignedIn && (
              <div className="alert-banner alert-warning">
                <span>
                  Khi bấm <strong>Lưu ngày giỗ</strong>, ứng dụng sẽ đăng nhập Google để lưu lịch giỗ riêng của gia đình bạn.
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
              {saving ? (
                'Đang lưu...'
              ) : (
                <>
                  {initialRecord ? <Save size={16} /> : <Bell size={16} />}
                  {initialRecord
                    ? 'Cập nhật ngày giỗ'
                    : isSignedIn
                      ? 'Lưu ngày giỗ & Bật nhắc'
                      : 'Đăng nhập Google & Lưu'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
