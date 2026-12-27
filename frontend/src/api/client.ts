import type { Diary, DiaryCreate, AnalysisResult, ChatRequest, ChatResponse, AppSettings, MdFileInfo, MdUploadResult, StreamEvent, Conversation, ChatMessagePersisted } from '../types';

const BASE = '/api';

export type MemoryCategory = '目标' | '人物' | '偏好' | '主题' | '其他';
export interface MemoryInput {
  content: string;
  category: MemoryCategory;
  enabled: boolean;
  pinned: boolean;
}
export interface Memory extends MemoryInput {
  id: number;
  source: string;
  source_diary_id: number | null;
  created_at: string;
  updated_at: string;
}
export type DiarySource = { id: number; date: string; title: string | null };
export type KnowledgeKind = 'weekly' | 'monthly' | 'profile';
export type KnowledgeSummary = {
  id: number; kind: KnowledgeKind; period: string; content: string;
  source_ids: number[]; updated_at: string; stale: number;
};
export type MemoryHistory = {
  sources: DiarySource[];
  versions: (MemoryInput & { recorded_at: string })[];
};

/** 带错误码的 API 错误（如 api_key_missing / invalid_api_key），供界面做针对性引导 */
export class ApiError extends Error {
  code?: string;
  status?: number;
  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function toApiError(res: Response): Promise<ApiError> {
  const err = await res.json().catch(() => ({ detail: res.statusText }));
  const detail = err?.detail;
  const message =
    typeof detail === 'string'
      ? detail
      : detail && typeof detail === 'object'
        ? detail.message || detail.msg || '请求失败'
        : '请求失败';
  const code = err?.code || (detail && typeof detail === 'object' ? detail.code : undefined);
  return new ApiError(message, code, res.status);
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${url}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) throw await toApiError(res);
  return res.json();
}

export const api = {
  memoryHistory: (id: number) => request<MemoryHistory>(`/memories/${id}/history`),
  listKnowledge: () => request<{
    periods: { weekly: string[]; monthly: string[] };
    summaries: KnowledgeSummary[];
  }>('/knowledge'),
  refreshKnowledge: (kind: KnowledgeKind, period: string) =>
    request<{ summary: KnowledgeSummary; changed: boolean }>(`/knowledge/${kind}/${period}/refresh`, { method: 'POST' }),
  knowledgeHistory: (id: number) => request<{
    sources: DiarySource[];
    versions: { content: string; source_ids: number[]; recorded_at: string }[];
  }>(`/knowledge/${id}/history`),
  extractMemories: (diaryId: number) => request<{ added: number; already_processed: boolean }>(
    `/memories/extract/${diaryId}`, { method: 'POST' },
  ),
  listPendingAnalysis: () => request<{ id: number; date: string; title: string | null }[]>('/diaries/analysis/pending'),
  listMemories: () => request<Memory[]>('/memories'),
  createMemory: (data: MemoryInput) => request<Memory>('/memories', {
    method: 'POST', body: JSON.stringify(data),
  }),
  updateMemory: (id: number, data: Partial<MemoryInput>) => request<Memory>(`/memories/${id}`, {
    method: 'PUT', body: JSON.stringify(data),
  }),
  deleteMemory: (id: number) => request<{ ok: boolean }>(`/memories/${id}`, { method: 'DELETE' }),
  listDiaries: () => request<Diary[]>('/diaries'),

  createDiary: (data: DiaryCreate) =>
    request<Diary>('/diaries', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getDiary: (id: number) => request<Diary>(`/diaries/${id}`),

  updateDiary: (id: number, data: { content?: string; date?: string; title?: string }) =>
    request<Diary>(`/diaries/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteDiary: (id: number) =>
    request<{ ok: boolean }>(`/diaries/${id}`, { method: 'DELETE' }),

  analyzeDiary: (id: number, force = false) =>
    request<AnalysisResult>(`/diaries/${id}/analyze${force ? '?force=true' : ''}`, { method: 'POST' }),

  getAnalysis: (id: number) =>
    request<AnalysisResult>(`/diaries/${id}/analyze`),

  chat: (data: ChatRequest) =>
    request<ChatResponse>('/chat', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /** SSE 流式 Agent 聊天，返回异步生成器 */
  async *chatStream(data: ChatRequest, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
    const response = await fetch(`${BASE}/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
      },
      body: JSON.stringify(data),
      signal,
    });

    if (!response.ok) throw await toApiError(response);

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6);
          if (data === '[DONE]') return;
          try {
            yield JSON.parse(data) as StreamEvent;
          } catch {
            // 跳过无法解析的行
          }
        }
      }
    }
  },

  // ---- 对话管理 ----

  listConversations: (diaryId?: number | null) => {
    const params = diaryId != null ? `?diary_id=${diaryId}` : '';
    return request<Conversation[]>(`/conversations${params}`);
  },

  createConversation: (data: { diary_id?: number | null; title?: string }) =>
    request<Conversation>('/conversations', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getConversation: (id: number) =>
    request<Conversation>(`/conversations/${id}`),

  updateConversation: (id: number, title: string) =>
    request<Conversation>(`/conversations/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ title }),
    }),

  deleteConversation: (id: number) =>
    request<{ ok: boolean }>(`/conversations/${id}`, {
      method: 'DELETE',
    }),

  getConversationMessages: (id: number) =>
    request<ChatMessagePersisted[]>(`/conversations/${id}/messages`),

  // ---- 设置 ----

  getSettings: () => request<AppSettings>('/settings'),

  updateSettings: (data: {
    deepseek_api_key?: string;
    deepseek_base_url?: string;
    deepseek_model?: string;
    md_storage_dir?: string;
  }) =>
    request<{ ok: boolean }>('/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  /** 用当前已保存的 API 配置发一次最小请求，测试连通性 */
  testConnection: () =>
    request<{ ok: boolean; message: string; model?: string; reply?: string }>('/settings/test', {
      method: 'POST',
    }),

  uploadMd: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return fetch(`${BASE}/upload-md`, {
      method: 'POST',
      body: formData,
    }).then(async (res) => {
      if (!res.ok) throw await toApiError(res);
      return res.json() as Promise<MdUploadResult>;
    });
  },

  listMdFiles: () => request<MdFileInfo[]>('/md-files'),

  getMdContent: (id: number) =>
    request<{ id: number; original_name: string; content: string }>(`/md-files/${id}`),

  /** 扫描 diaries/ 文件夹，导入未被收录的 md 文件 */
  scanDiaries: () =>
    request<{ ok: boolean; imported: number; skipped: number; message: string }>('/scan-diaries', { method: 'POST' }),

  /** 完整同步：让日记列表与 diaries/ 文件夹完全一致（新增/更新/删除） */
  syncDiaries: () =>
    request<{ ok: boolean; imported: number; updated: number; deleted: number; skipped: number; message: string }>('/sync-diaries', { method: 'POST' }),

  /** 从源文件刷新日记内容 */
  refreshDiary: (id: number) =>
    request<{ ok: boolean; diary_id: number; title: string; message: string }>(
      `/refresh-diary/${id}`, { method: 'POST' }
    ),
};
