import React from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';

interface InstallAppModalProps {
  isIos: boolean;
  canPromptInstall: boolean;
  onTriggerNativeInstall: () => Promise<void>;
  onClose: () => void;
}

export function InstallAppModal({
  isIos,
  canPromptInstall,
  onTriggerNativeInstall,
  onClose,
}: InstallAppModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-app-title"
    >
      <div className="modal-sheet" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img
              src="./icons/icon-192.png"
              alt="Biểu tượng An Lạc"
              width={36}
              height={36}
              style={{ borderRadius: 10, display: 'block' }}
            />
            <div>
              <h2 id="install-app-title" style={{ fontSize: '1.05rem', margin: 0 }}>
                Đưa An Lạc ra Màn hình chính
              </h2>
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                Mở nhanh toàn màn hình như ứng dụng thật
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {canPromptInstall ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.55, color: 'var(--ink-muted)' }}>
                Bấm nút bên dưới để cài trực tiếp biểu tượng <strong>An Lạc</strong> lên màn hình chính điện thoại của bạn.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={onTriggerNativeInstall}
                style={{ width: '100%' }}
              >
                <Download size={18} />
                Cài đặt ứng dụng ngay
              </button>
            </div>
          ) : isIos ? (
            <div className="install-steps">
              <div className="install-step">
                <div className="step-num">1</div>
                <div>
                  <strong>Bấm nút Chia sẻ ở thanh dưới cùng Safari</strong>
                  <div className="install-step-sub">
                    Tìm biểu tượng <Share size={14} style={{ verticalAlign: '-2px' }} /> (hình ô vuông có mũi tên hướng lên) ở chính giữa thanh công cụ phía dưới màn hình iPhone.
                  </div>
                </div>
              </div>
              <div className="install-step">
                <div className="step-num">2</div>
                <div>
                  <strong>Chọn &ldquo;Thêm vào MH chính&rdquo;</strong>
                  <div className="install-step-sub">
                    Cuộn nhẹ xuống dưới và chạm vào mục <PlusSquare size={14} style={{ verticalAlign: '-2px' }} /> <strong>Thêm vào MH chính</strong> (Add to Home Screen).
                  </div>
                </div>
              </div>
              <div className="install-step">
                <div className="step-num">3</div>
                <div>
                  <strong>Nhấn &ldquo;Thêm&rdquo; ở góc trên bên phải</strong>
                  <div className="install-step-sub">
                    Biểu tượng <strong>An Lạc</strong> sẽ xuất hiện ngay trên màn hình chính iPhone — lần sau ra nghĩa trang chỉ cần chạm 1 lần để mở toàn màn hình.
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="install-steps">
              <div className="install-step">
                <div className="step-num">1</div>
                <div>
                  <strong>Mở menu trình duyệt (⋮ hoặc biểu tượng Chia sẻ)</strong>
                  <div className="install-step-sub">
                    <Smartphone size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                    Trên Android Chrome, bấm dấu ba chấm góc trên phải; trên iPhone Safari, bấm nút Chia sẻ phía dưới.
                  </div>
                </div>
              </div>
              <div className="install-step">
                <div className="step-num">2</div>
                <div>
                  <strong>Chọn &ldquo;Cài đặt ứng dụng&rdquo; hoặc &ldquo;Thêm vào màn hình chính&rdquo;</strong>
                  <div className="install-step-sub">
                    Xác nhận <strong>Thêm</strong> để hiển thị biểu tượng <strong>An Lạc</strong> trực tiếp trên màn hình điện thoại.
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Đã hiểu
          </button>
        </div>
      </div>
    </div>
  );
}
