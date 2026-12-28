import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const u = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid,
      email: u?.email,
      emailVerified: u?.emailVerified,
      isAnonymous: u?.isAnonymous,
      tenantId: u?.tenantId,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatUserFriendlyFirestoreError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  if (
    lower.includes('quota limit exceeded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('free daily read units') ||
    lower.includes('quota exceeded')
  ) {
    return 'Hạn mức đọc/ghi miễn phí trong ngày của hệ thống lưu trữ đã tạm hết. Hạn mức miễn phí sẽ tự động làm mới vào ngày hôm sau, hoặc bạn có thể nâng cấp gói dự án để sử dụng không giới hạn.';
  }
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    return 'Tài khoản hiện tại không có quyền truy cập mục dữ liệu này. Vui lòng đăng xuất và đăng nhập lại bằng tài khoản Google của bạn.';
  }
  if (lower.includes('the client is offline') || lower.includes('unavailable')) {
    return 'Không thể kết nối tới máy chủ lưu trữ. Vui lòng kiểm tra kết nối mạng và thử lại.';
  }
  return fallback;
}

export function getStandaloneSignInUrl(): string {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
  }
  return url.toString();
}

export function isEmbeddedPreview(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export interface SignInResult {
  user: User | null;
  needsExternalBrowser?: boolean;
  errorMessage?: string;
}

const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/unauthorized-domain',
]);

export async function signInWithGoogle(): Promise<SignInResult> {
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    return { user: null };
  }

  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    return { user: cred.user };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (POPUP_FALLBACK_CODES.has(code) || isEmbeddedPreview()) {
      return {
        user: null,
        needsExternalBrowser: true,
        errorMessage:
          code === 'auth/unauthorized-domain'
            ? 'Tên miền hiện tại đang đồng bộ cấu hình đăng nhập. Vui lòng mở trực tiếp trong trình duyệt hoặc thử tải lại sau giây lát.'
            : 'Cửa sổ đăng nhập Google bị chặn hoặc bị đóng. Hãy mở ứng dụng trong tab trình duyệt mới để đăng nhập.',
      };
    }
    return {
      user: null,
      errorMessage:
        err instanceof Error ? err.message : 'Không thể đăng nhập Google lúc này.',
    };
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}
