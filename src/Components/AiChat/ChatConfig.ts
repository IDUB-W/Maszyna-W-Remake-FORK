import { Capacitor } from '@capacitor/core';
import type { RateLimit } from '@/Components/AiChat/Types/Chat';

// True on native mobile apps where on-device Qwen + bundled RAG are available.
// Web keeps using the Gemini backend.
export const USE_LOCAL_MODEL = Capacitor.isNativePlatform();

export type ApiProvider = 'gemini-direct' | 'proxy';
// 'gemini-direct': no own server (direct HTTPS calls to Google Gemini API with user's key).
// 'proxy': cloud backend 
export const API_PROVIDER: ApiProvider =
  process.env.NEXT_PUBLIC_API_PROVIDER === 'proxy' ? 'proxy' : 'gemini-direct';

export const GEMINI_MODEL = process.env.NEXT_PUBLIC_GEMINI_MODEL || 'gemini-3.5-flash-lite';

export const STORAGE_VERSION = 1;
export const STORAGE_KEY = 'aiChat.messages';
export const API_KEY_STORAGE_KEY = 'aiChat.apiKey';
export const AI_MODE_STORAGE_KEY = 'aiChat.mode';
export const AI_CONSENT_STORAGE_KEY = 'aiChat.apiConsent';
export const AI_REPORTS_STORAGE_KEY = 'aiChat.reports';
export const WIDTH_KEY = 'aiChat.panelWidth';
export const SESSION_KEY = 'aiChat.sessionId';

export const HISTORY_LIMIT = 40;
export const SAVE_DEBOUNCE_MS = 350;

export const RATE_LIMIT: RateLimit = {
  maxRequests: 20,
  windowMs: 60_000,
};

// Endpoint configuration is passed explicitly to the browser worker.
export const API_URL = process.env.NEXT_PUBLIC_API_URL || '/api/chat';
export const HEALTH_URL = process.env.NEXT_PUBLIC_HEALTH_URL || API_URL.replace(/\/(?:api\/)?chat\/?$/, '/health');

export const MIN_WIDTH = 480;
export const DEFAULT_PANEL_WIDTH = 650;
export const MAX_WIDTH = 1000;