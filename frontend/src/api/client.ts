import type { Diary, DiaryCreate, AnalysisResult, ChatRequest, ChatResponse, AppSettings, MdFileInfo, MdUploadResult, StreamEvent, Conversation, ChatMessagePersisted } from '../types';

const BASE = '/api';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${url}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || '请求失败');
  }
  return res.json();
}

export const api = {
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

  analyzeDiary: (id: number) =>
    request<AnalysisResult>(`/diaries/${id}/analyze`, { method: 'POST' }),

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

    if (!response.ok) {
      const err = await response.json().catch(() => ({ detail: response.statusText }));
      throw new Error(err.detail || '请求失败');
    }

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

  updateSettings: (data: { deepseek_api_key?: string; md_storage_dir?: string }) =>
    request<{ ok: boolean }>('/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  uploadMd: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return fetch(`${BASE}/upload-md`, {
      method: 'POST',
      body: formData,
    }).then(async (res) => {
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(err.detail || '上传失败');
      }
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
