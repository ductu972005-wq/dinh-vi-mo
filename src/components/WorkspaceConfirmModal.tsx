import React from 'react';
import { ShieldCheck, X } from 'lucide-react';

export interface WorkspacePendingAction {
  title: string;
  actionLabel: string;
  targetName: string;
  itemCount: number;
  summary: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

interface WorkspaceConfirmModalProps {
  pending: WorkspacePendingAction;
  busy: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export function WorkspaceConfirmModal({
  pending,
  busy,
  onConfirm,
  onCancel,
}: WorkspaceConfirmModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ws-confirm-title"
    >
      <div className="modal-sheet" style={{ maxWidth: 460 }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={20} color="var(--primary)" />
            <h2 id="ws-confirm-title" style={{ margin: 0, fontSize: '1.05rem' }}>
              {pending.title}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onCancel}
            disabled={busy}
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 12 }}>
          <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.55, color: 'var(--ink)' }}>
            {pending.summary}
          </p>

          <div className="info-box" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: '0.82rem' }}>
              <span style={{ color: 'var(--ink-soft)' }}>Thao tác: </span>
              <strong>{pending.actionLabel}</strong>
            </div>
            <div style={{ fontSize: '0.82rem' }}>
              <span style={{ color: 'var(--ink-soft)' }}>Đích lưu trữ: </span>
              <strong>{pending.targetName}</strong>
            </div>
            <div style={{ fontSize: '0.82rem' }}>
              <span style={{ color: 'var(--ink-soft)' }}>Số mục ảnh hưởng: </span>
              <strong>{pending.itemCount} mục</strong>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={busy}
          >
            Hủy
          </button>
          <button
            type="button"
            className={pending.danger ? 'btn btn-danger-soft' : 'btn btn-primary'}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Đang thực hiện...' : 'Xác nhận'}
          </button>
        </div>
      </div>
    </div>
  );
}
