import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import type { ChatMessage, Conversation } from '../types';
import { api, ApiError } from '../api/client';
import { needsApiSettings } from '../utils/ai';

interface Props {
  diaryId: number | null;
  floating?: boolean;
  aiReady: boolean;
  onOpenSettings: () => void;
}

/** 工具名称 -> 中文提示 */
const TOOL_LABELS: Record<string, string> = {
  search_diaries: '正在搜索相关日记...',
  read_diary: '正在阅读日记...',
  list_diary_dates: '正在查找日记列表...',
  get_current_diary_context: '正在获取当前日记...',
};

export default function ChatPanel({ diaryId, floating, aiReady, onOpenSettings }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [thinking, setThinking] = useState<string | null>(null);
  const [apiError, setApiError] = useState<{ message: string; code?: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // ---- 对话管理状态 ----
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [convLoading, setConvLoading] = useState(false);

  // 加载对话列表
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setConvLoading(true);
      try {
        const list = await api.listConversations(diaryId);
        if (cancelled) return;
        setConversations(list);
        if (list.length > 0) {
          setActiveConversationId(list[0].id);
          const msgs = await api.getConversationMessages(list[0].id);
          if (cancelled) return;
          setMessages(msgs.map((m) => ({ role: m.role, content: m.content })));
        } else {
          setActiveConversationId(null);
          setMessages([]);
        }
      } catch {
        if (!cancelled) {
          setConversations([]);
          setActiveConversationId(null);
          setMessages([]);
        }
      } finally {
        if (!cancelled) setConvLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [diaryId]);

  // 自动滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, thinking]);

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setThinking(null);
  };

  const send = async () => {
    if (!input.trim() || !aiReady) return;
    const userMsg: ChatMessage = { role: 'user', content: input };
    const history = [...messages, userMsg];
    setMessages(history);
    setInput('');
    setApiError(null);
    setLoading(true);
    setThinking(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let assistantContent = '';
      const generator = api.chatStream(
        {
          message: input,
          diary_id: diaryId ?? undefined,
          conversation_id: activeConversationId ?? undefined,
          history: messages,
        },
        controller.signal,
      );

      for await (const event of generator) {
        if (controller.signal.aborted) break;
        switch (event.type) {
          case 'tool_call':
            setThinking(TOOL_LABELS[event.name || ''] || `正在执行: ${event.name}`);
            break;
          case 'tool_result':
            break;
          case 'token':
            setThinking(null);
            assistantContent += event.content || '';
            setMessages([...history, { role: 'assistant', content: assistantContent }]);
            break;
          case 'done':
            setThinking(null);
            if (event.conversation_id && !activeConversationId) {
              setActiveConversationId(event.conversation_id);
              const list = await api.listConversations(diaryId);
              setConversations(list);
            }
            break;
          case 'error':
            throw new ApiError(event.message || '未知错误', event.code);
        }
      }

      if (!controller.signal.aborted && !assistantContent) {
        setMessages([
          ...history,
          { role: 'assistant', content: '（AI 未返回有效回复，请稍后再试）' },
        ]);
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError' || controller.signal.aborted) {
        // 用户主动停止
      } else if (e instanceof ApiError && e.code) {
        // AI 服务配置/调用类错误：用独立提示条展示，附带「去设置」入口
        setApiError({ message: e.message, code: e.code });
      } else {
        setMessages([
          ...history,
          { role: 'assistant', content: `抱歉，发生了错误：${(e as Error).message}` },
        ]);
      }
    } finally {
      setLoading(false);
      setThinking(null);
      abortRef.current = null;
    }
  };

  // ---- 对话切换 ----
  const handleSwitchConversation = async (convId: number) => {
    if (convId === activeConversationId) return;
    stop();
    setApiError(null);
    setActiveConversationId(convId);
    setMessages([]);
    try {
      const msgs = await api.getConversationMessages(convId);
      setMessages(msgs.map((m) => ({ role: m.role, content: m.content })));
    } catch {
      setMessages([]);
    }
  };

  // ---- 新建对话 ----
  const handleNewConversation = async () => {
    stop();
    setApiError(null);
    try {
      const conv = await api.createConversation({ diary_id: diaryId });
      setActiveConversationId(conv.id);
      setMessages([]);
      const list = await api.listConversations(diaryId);
      setConversations(list);
    } catch {
      setActiveConversationId(null);
      setMessages([]);
    }
  };

  if (!diaryId) return null;

  const rootClass = floating
    ? 'bg-card h-full flex flex-col'
    : 'border-t border-line bg-card shrink-0';

  return (
    <div className={rootClass}>
      {/* ---- 对话选择器 ---- */}
      <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-line bg-paper-warm/60 shrink-0">
        {convLoading ? (
          <div className="flex-1 text-[11px] text-ink-faint px-1">加载对话...</div>
        ) : (
          <select
            value={activeConversationId ?? ''}
            onChange={(e) => {
              const val = e.target.value;
              if (val) handleSwitchConversation(Number(val));
            }}
            className="flex-1 text-[11px] sm:text-xs bg-card border border-line rounded-lg px-2 py-1 text-ink-light outline-none focus:border-cinnabar transition-colors min-w-0"
          >
            {conversations.length === 0 && (
              <option value="" disabled>暂无对话</option>
            )}
            {conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        )}
        <button
          onClick={handleNewConversation}
          className="shrink-0 w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg text-cinnabar hover:bg-cinnabar-soft hover:text-cinnabar-deep transition-colors text-base font-medium leading-none"
          title="新建对话"
        >
          +
        </button>
      </div>

      <div className="w-full flex-1 flex flex-col min-h-0">
        {/* ---- 消息列表 ---- */}
        {messages.length > 0 && (
          <div className="px-3 py-3 space-y-3 flex-1 overflow-y-auto">
            {messages.map((m, i) => (
              <div key={i} className="flex gap-2 animate-fade-up">
                <div
                  className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-semibold ${
                    m.role === 'user'
                      ? 'bg-paper-warm text-ink-light'
                      : 'bg-cinnabar-soft text-cinnabar-deep'
                  }`}
                >
                  {m.role === 'user' ? '我' : 'AI'}
                </div>
                <div
                  className={`text-[12px] leading-relaxed max-w-[82%] px-3 py-2 rounded-2xl ${
                    m.role === 'user'
                      ? 'bg-paper-warm text-ink rounded-tr-md'
                      : 'bg-cinnabar-soft text-ink rounded-tl-md md'
                  }`}
                >
                  {m.role === 'assistant' ? (
                    <ReactMarkdown>{m.content}</ReactMarkdown>
                  ) : (
                    m.content
                  )}
                </div>
              </div>
            ))}
            {/* Thinking 状态指示器 */}
            {thinking && (
              <div className="flex gap-2">
                <div className="shrink-0 w-6 h-6 rounded-full bg-cinnabar-soft flex items-center justify-center text-[10px] font-semibold text-cinnabar-deep">
                  AI
                </div>
                <div className="flex items-center gap-2 bg-cinnabar-soft text-cinnabar-deep text-[12px] px-3 py-2 rounded-2xl rounded-tl-md">
                  <span className="w-3 h-3 border-2 border-cinnabar border-t-transparent rounded-full animate-spin" />
                  {thinking}
                </div>
              </div>
            )}
            {/* loading 初始等待 */}
            {loading && !thinking && messages[messages.length - 1]?.role !== 'assistant' && (
              <div className="flex gap-2">
                <div className="shrink-0 w-6 h-6 rounded-full bg-cinnabar-soft flex items-center justify-center text-[10px] font-semibold text-cinnabar-deep">
                  AI
                </div>
                <div className="bg-cinnabar-soft text-ink-faint text-[13px] px-3 py-2 rounded-2xl rounded-tl-md">
                  <span className="inline-flex gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-cinnabar animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-cinnabar animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-cinnabar animate-bounce" style={{ animationDelay: '300ms' }} />
                  </span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}

        {/* ---- 未配置 AI 服务：友好引导 ---- */}
        {!aiReady && (
          <div className="px-4 py-4 border-t border-line text-center shrink-0">
            <p className="text-[12px] text-ink-light font-medium mb-1">还没有配置 AI 服务</p>
            <p className="text-[11px] text-ink-faint leading-relaxed mb-3">
              在设置中填写任意 OpenAI 兼容厂商的 Base URL、模型与 API Key 后即可开始聊天
            </p>
            <button
              onClick={onOpenSettings}
              className="px-4 py-1.5 bg-cinnabar text-[#f7efe2] rounded-lg text-[12px] font-semibold hover:bg-cinnabar-deep transition-colors shadow-sm"
            >
              去设置
            </button>
          </div>
        )}

        {/* ---- AI 调用错误提示（可跳转设置修正） ---- */}
        {aiReady && apiError && (
          <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-red-50 border border-red-100 text-[12px] text-red-600 flex items-start gap-2 shrink-0">
            <span className="flex-1 leading-relaxed break-words">{apiError.message}</span>
            {needsApiSettings(apiError.code) && (
              <button
                onClick={onOpenSettings}
                className="shrink-0 underline underline-offset-2 hover:text-red-700"
              >
                去设置
              </button>
            )}
          </div>
        )}

        {/* ---- 输入区域 ---- */}
        {aiReady && (
        <div className="flex gap-2 px-3 py-3 border-t border-line shrink-0">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            placeholder={messages.length === 0 ? '和 AI 聊聊...' : '继续聊...'}
            className="flex-1 px-3 py-2 bg-paper-warm border border-line rounded-xl text-[12px] outline-none focus:bg-card focus:border-cinnabar transition-all placeholder:text-ink-faint"
          />
          {loading ? (
            <button
              onClick={stop}
              className="shrink-0 px-4 py-2 bg-red-500 text-white rounded-xl text-[12px] font-semibold hover:bg-red-600 transition-all active:scale-95 shadow-sm"
            >
              停止
            </button>
          ) : (
            <button
              onClick={send}
              disabled={!input.trim()}
              className="shrink-0 px-4 py-2 bg-cinnabar text-[#f7efe2] rounded-xl text-[12px] font-semibold hover:bg-cinnabar-deep disabled:opacity-30 disabled:cursor-not-allowed transition-all active:scale-95 shadow-sm"
            >
              发送
            </button>
          )}
        </div>
        )}

        {aiReady && messages.length === 0 && !loading && (
          <div className="text-center py-4">
            <p className="text-[11px] text-ink-faint">
              AI 可以搜索你所有日记并引用相关内容
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
