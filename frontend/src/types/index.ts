export interface Diary {
  id: number;
  content: string;
  date: string;
  source_path?: string;
  title?: string;
  created_at: string;
  updated_at: string;
}



export interface MdFileInfo {
  id: number;
  diary_id?: number;
  filename: string;
  original_name: string;
  file_size: number;
  created_at: string;
}

export interface MdUploadResult {
  ok: boolean;
  diary_id: number;
  filename: string;
  original_name: string;
  file_size: number;
}

export interface DiaryCreate {
  content: string;
  date: string;
}

export interface AnalysisResult {
  id: number;
  diary_id: number;
  keywords: string;
  clues: string;
  advice: string;
  quote: string;
  quote_author: string;
  created_at: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  message: string;
  diary_id?: number;
  conversation_id?: number;
  history: ChatMessage[];
}

export interface ChatResponse {
  reply: string;
}

// SSE 流式聊天事件
export type StreamEventType = 'thinking' | 'tool_call' | 'tool_result' | 'token' | 'done' | 'error';

export interface StreamEvent {
  type: StreamEventType;
  content?: string;
  name?: string;
  args?: string;
  result?: string;
  message?: string;
  code?: string;
  conversation_id?: number;
}

export interface AppSettings {
  deepseek_model?: string;
  model?: string;
  base_url?: string;
  deepseek_base_url?: string;
  has_api_key?: boolean;
  key_required?: boolean;
  ai_ready?: boolean;
  md_storage_dir?: string;
}

// ---- 对话管理 ----

export interface Conversation {
  id: number;
  diary_id: number | null;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessagePersisted {
  id: number;
  conversation_id: number;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}
