import { generateId } from '@/Shared/Utils/Identifiers';
import { clamp } from '@/Shared/Utils/Numbers';
import { getStorageItem, setStorageItem } from '@/Shared/Utils/Storage';
import type { AiMode, AiReplyReport, ChatMessage } from '@/Components/AiChat/Types/Chat';
import {
  AI_CONSENT_STORAGE_KEY,
  AI_MODE_STORAGE_KEY,
  AI_REPORTS_STORAGE_KEY,
  API_KEY_STORAGE_KEY,
  DEFAULT_PANEL_WIDTH,
  HISTORY_LIMIT,
  MAX_WIDTH,
  MIN_WIDTH,
  SESSION_KEY,
  STORAGE_KEY,
  STORAGE_VERSION,
  USE_LOCAL_MODEL,
  WIDTH_KEY,
} from '../ChatConfig';

const MAX_STORED_REPORTS = 50;
const REPORT_PREVIEW_LIMIT = 500;

const isStoredMessage = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object';

const extractMessageEntries = (history: unknown): unknown[] => {
  // Older versions stored the message array without a versioned wrapper.
  if (Array.isArray(history)) {
    return history;
  }

  if (history !== null && typeof history === 'object' && 'messages' in history) {
    return Array.isArray(history.messages) ? history.messages : [];
  }

  return [];
};

const normalizeMessage = (message: Record<string, unknown>, index: number): ChatMessage => {
  const storedTimestamp = message.timestamp;
  const hasValidTimestamp = typeof storedTimestamp === 'number' && Number.isFinite(storedTimestamp);

  return {
    id: typeof message.id === 'string' ? message.id : generateId(`legacy-${index}`),
    sender: message.sender === 'assistant' ? 'assistant' : 'user',
    text: typeof message.text === 'string' ? message.text : '',
    timestamp: hasValidTimestamp ? storedTimestamp : Date.now(),
  };
};

export const restoreMessages = (): ChatMessage[] => {
  try {
    const storedHistory = getStorageItem(STORAGE_KEY);
    if (!storedHistory) {
      return [];
    }

    const parsedHistory: unknown = JSON.parse(storedHistory);
    const entries = extractMessageEntries(parsedHistory);
    const recentMessages = entries.filter(isStoredMessage).slice(-HISTORY_LIMIT);

    return recentMessages.map(normalizeMessage);
  } catch {
    // Invalid history should not prevent the rest of the chat from restoring.
    return [];
  }
};

export const persistMessages = (messages: ChatMessage[]): void => {
  if (messages.length === 0) {
    setStorageItem(STORAGE_KEY, null);
    return;
  }

  const history = {
    version: STORAGE_VERSION,
    messages: messages.slice(-HISTORY_LIMIT),
  };
  setStorageItem(STORAGE_KEY, JSON.stringify(history));
};

export const restoreApiKey = (): string => {
  const storedKey = getStorageItem(API_KEY_STORAGE_KEY);
  return storedKey?.trim() ?? '';
};

export const persistApiKey = (key: string): void => {
  setStorageItem(API_KEY_STORAGE_KEY, key || null);
};

export const restoreAiMode = (): AiMode => {
  if (!USE_LOCAL_MODEL) {
    return 'api';
  }

  const storedMode = getStorageItem(AI_MODE_STORAGE_KEY);
  return storedMode === 'api' ? 'api' : 'local';
};

export const persistAiMode = (mode: AiMode): void => {
  setStorageItem(AI_MODE_STORAGE_KEY, mode);
};

export const restoreApiConsent = (): boolean => getStorageItem(AI_CONSENT_STORAGE_KEY) === '1';

export const persistApiConsent = (accepted: boolean): void => {
  setStorageItem(AI_CONSENT_STORAGE_KEY, accepted ? '1' : null);
};

export const saveReplyReport = (input: Omit<AiReplyReport, 'id' | 'createdAt'>): AiReplyReport => {
  const report: AiReplyReport = {
    id: generateId('report'),
    messageId: input.messageId,
    messagePreview: input.messagePreview.slice(0, REPORT_PREVIEW_LIMIT),
    reason: input.reason,
    createdAt: Date.now(),
  };

  try {
    const raw = getStorageItem(AI_REPORTS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const existing = Array.isArray(parsed) ? parsed : [];
    setStorageItem(AI_REPORTS_STORAGE_KEY, JSON.stringify([...existing, report].slice(-MAX_STORED_REPORTS)));
  } catch {
    setStorageItem(AI_REPORTS_STORAGE_KEY, JSON.stringify([report]));
  }

  return report;
};

export const restorePanelWidth = (): number => {
  const storedWidth = getStorageItem(WIDTH_KEY);
  if (!storedWidth) {
    return DEFAULT_PANEL_WIDTH;
  }

  const width = Number(storedWidth);
  if (!Number.isFinite(width)) {
    return DEFAULT_PANEL_WIDTH;
  }

  return clamp(width, MIN_WIDTH, MAX_WIDTH);
};

export const persistPanelWidth = (width: number): void => {
  setStorageItem(WIDTH_KEY, String(width));
};

export const restoreSessionId = (): string => {
  const storedSessionId = getStorageItem(SESSION_KEY);
  const sessionId = storedSessionId || generateId('session');
  setStorageItem(SESSION_KEY, sessionId);
  return sessionId;
};