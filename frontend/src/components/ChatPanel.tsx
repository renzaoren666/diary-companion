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

const RENAME_MAX_LENGTH = 50;

function titleLength(value: string): number {
  return Array.from(value).length;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : '未知错误';
}

/** 后端时间为 UTC 的 `YYYY-MM-DD HH:mm:ss`，在列表中按本地时间展示月日与时分 */
function formatConversationTime(value: string): string {
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const date = new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(normalized) ? normalized : `${normalized}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function PencilIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 011.5-.5 2.12 2.12 0 011.5 3.6L7 19l-4 1 1-4z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export default function ChatPanel({ diaryId, floating, aiReady, onOpenSettings }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [thinking, setThinking] = useState<string | null>(null);
  const [apiError, setApiError] = useState<{ message: string; code?: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  /** 每发起一次会改写消息区的异步操作就递增，旧请求回来时据此丢弃结果 */
  const requestSeqRef = useRef(0);
  /** 列表变更版本，防止过期的列表刷新覆盖刚完成的重命名 / 删除 */
  const listVersionRef = useRef(0);
  const renameSavingRef = useRef(false);
  const skipRenameBlurRef = useRef(false);
  const deleteBusyRef = useRef(false);

  // ---- 对话管理状态 ----
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [convLoading, setConvLoading] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [convError, setConvError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renameSaving, setRenameSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // 切换日记时重新加载对话列表，并中止上一篇日记尚未完成的请求
  useEffect(() => {
    const requestId = ++requestSeqRef.current;
    let cancelled = false;
    const isCurrent = () => !cancelled && requestId === requestSeqRef.current;

    const load = async () => {
      renameSavingRef.current = false;
      deleteBusyRef.current = false;
      setLoading(false);
      setThinking(null);
      setConversations([]);
      setActiveConversationId(null);
      setMessages([]);
      setListOpen(false);
      setConvError(null);
      setRenamingId(null);
      setRenameValue('');
      setRenameError(null);
      setRenameSaving(false);
      setDeletingId(null);
      setDeleteBusy(false);

      if (diaryId == null) {
        setConvLoading(false);
        return;
      }

      setConvLoading(true);
      try {
        const list = await api.listConversations(diaryId);
        if (!isCurrent()) return;
        setConversations(list);
        if (list.length === 0) {
          setActiveConversationId(null);
          setMessages([]);
          return;
        }

        const first = list[0];
        setActiveConversationId(first.id);
        try {
          const msgs = await api.getConversationMessages(first.id);
          if (!isCurrent()) return;
          setMessages(msgs.map((m) => ({ role: m.role, content: m.content })));
        } catch (error) {
          if (!isCurrent()) return;
          setMessages([]);
          setConvError(`加载对话内容失败：${errorMessage(error)}`);
        }
      } catch (error) {
        if (!isCurrent()) return;
        setConversations([]);
        setActiveConversationId(null);
        setMessages([]);
        setConvError(`加载对话列表失败：${errorMessage(error)}`);
      } finally {
        if (isCurrent()) setConvLoading(false);
      }
    };
    void load();

    return () => {
      cancelled = true;
      requestSeqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [diaryId]);

  // 进入重命名时聚焦并选中原标题，方便直接覆盖输入
  useEffect(() => {
    if (renamingId != null) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingId]);

  // 自动滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, thinking]);

  const stop = () => {
    const controller = abortRef.current;
    abortRef.current = null;
    controller?.abort();
    setLoading(false);
    setThinking(null);
  };

  const send = async () => {
    if (
      !input.trim() ||
      !aiReady ||
      convLoading ||
      deleteBusy ||
      deletingId != null ||
      renamingId != null
    ) return;
    const startConversationId = activeConversationId;
    const requestId = requestSeqRef.current;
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
        if (
          controller.signal.aborted ||
          abortRef.current !== controller ||
          requestId !== requestSeqRef.current
        ) break;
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
            if (event.conversation_id) {
              if (!startConversationId) setActiveConversationId(event.conversation_id);
              if (!startConversationId) {
                const listVersion = listVersionRef.current;
                try {
                  const list = await api.listConversations(diaryId);
                  if (
                    !controller.signal.aborted &&
                    abortRef.current === controller &&
                    requestId === requestSeqRef.current &&
                    listVersion === listVersionRef.current
                  ) {
                    setConversations(list);
                  }
                } catch {
                  // 回复已成功送达，列表刷新失败时保留现有标题，下次进入时再同步
                }
              }
            }
            break;
          case 'error':
            throw new ApiError(event.message || '未知错误', event.code);
        }
      }

      if (
        !controller.signal.aborted &&
        abortRef.current === controller &&
        requestId === requestSeqRef.current &&
        !assistantContent
      ) {
        setMessages([
          ...history,
          { role: 'assistant', content: '（AI 未返回有效回复，请稍后再试）' },
        ]);
      }
    } catch (e) {
      if (
        (e as Error).name === 'AbortError' ||
        controller.signal.aborted ||
        abortRef.current !== controller ||
        requestId !== requestSeqRef.current
      ) {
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
      // 切换 / 删除可能已经开启了新一代请求，旧请求不得改写新一轮的状态
      if (abortRef.current === controller) {
        setLoading(false);
        setThinking(null);
        abortRef.current = null;
      }
    }
  };

  // ---- 对话切换 ----
  const handleSwitchConversation = async (convId: number) => {
    setListOpen(false);
    if (
      convId === activeConversationId ||
      convLoading ||
      deleteBusyRef.current ||
      renameSavingRef.current
    ) return;
    stop();
    const requestId = ++requestSeqRef.current;
    setApiError(null);
    setConvError(null);
    setRenamingId(null);
    setRenameValue('');
    setRenameError(null);
    setDeletingId(null);
    setActiveConversationId(convId);
    setMessages([]);
    setConvLoading(true);
    try {
      const msgs = await api.getConversationMessages(convId);
      if (requestId !== requestSeqRef.current) return;
      setMessages(msgs.map((m) => ({ role: m.role, content: m.content })));
    } catch (error) {
      if (requestId !== requestSeqRef.current) return;
      setMessages([]);
      setConvError(`加载对话内容失败：${errorMessage(error)}`);
    } finally {
      if (requestId === requestSeqRef.current) setConvLoading(false);
    }
  };

  // ---- 新建对话 ----
  const handleNewConversation = async () => {
    if (convLoading || deleteBusyRef.current || renameSavingRef.current) return;
    stop();
    const requestId = ++requestSeqRef.current;
    setListOpen(false);
    setApiError(null);
    setConvError(null);
    setRenamingId(null);
    setRenameValue('');
    setRenameError(null);
    setDeletingId(null);
    setConvLoading(true);
    try {
      const conv = await api.createConversation({ diary_id: diaryId });
      if (requestId !== requestSeqRef.current) return;
      listVersionRef.current += 1;
      const listVersion = listVersionRef.current;
      setActiveConversationId(conv.id);
      setMessages([]);
      setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
      try {
        const list = await api.listConversations(diaryId);
        if (
          requestId === requestSeqRef.current &&
          listVersion === listVersionRef.current
        ) {
          setConversations(list);
        }
      } catch {
        // 新对话已经创建并选中，列表刷新失败时保留本地插入的条目
      }
    } catch (error) {
      if (requestId !== requestSeqRef.current) return;
      setConvError(`新建对话失败：${errorMessage(error)}`);
    } finally {
      if (requestId === requestSeqRef.current) setConvLoading(false);
    }
  };

  // ---- 重命名对话 ----
  const startRename = (conv: Conversation) => {
    if (deleteBusyRef.current || renameSavingRef.current) return;
    setListOpen(false);
    setDeletingId(null);
    setConvError(null);
    setRenameValue(conv.title);
    setRenameError(null);
    skipRenameBlurRef.current = false;
    setRenamingId(conv.id);
  };

  const cancelRename = () => {
    if (renameSavingRef.current) return;
    skipRenameBlurRef.current = true;
    setRenamingId(null);
    setRenameValue('');
    setRenameError(null);
  };

  const handleRenameSubmit = async () => {
    if (renameSavingRef.current || renamingId == null) return;
    const target = conversations.find((c) => c.id === renamingId);
    if (!target) {
      cancelRename();
      return;
    }

    const title = renameValue.trim();
    if (!title) {
      setRenameError('标题不能为空');
      return;
    }
    if (titleLength(title) > RENAME_MAX_LENGTH) {
      setRenameError(`标题最多 ${RENAME_MAX_LENGTH} 个字符`);
      return;
    }
    if (title === target.title) {
      cancelRename();
      return;
    }

    const requestId = requestSeqRef.current;
    renameSavingRef.current = true;
    setRenameSaving(true);
    setRenameError(null);
    try {
      const updated = await api.updateConversation(target.id, title);
      if (requestId !== requestSeqRef.current) return;
      listVersionRef.current += 1;
      // 后端按 updated_at 倒序返回，重命名后同步把该对话移到列表顶部
      setConversations((prev) => [
        updated,
        ...prev.filter((c) => c.id !== updated.id),
      ]);
      setRenamingId(null);
      setRenameValue('');
      setRenameError(null);
    } catch (error) {
      if (requestId !== requestSeqRef.current) return;
      // 未做乐观更新；接口失败时关闭编辑态并明确保留原标题
      setRenamingId(null);
      setRenameValue('');
      setRenameError(null);
      setConvError(`重命名失败，已保留原标题「${target.title}」：${errorMessage(error)}`);
    } finally {
      if (requestId === requestSeqRef.current) {
        renameSavingRef.current = false;
        setRenameSaving(false);
      }
    }
  };

  // ---- 删除对话 ----
  const requestDelete = (conv: Conversation) => {
    if (deleteBusyRef.current || renameSavingRef.current) return;
    setListOpen(false);
    setRenamingId(null);
    setRenameValue('');
    setRenameError(null);
    setConvError(null);
    setDeletingId(conv.id);
  };

  const cancelDelete = () => {
    if (deleteBusyRef.current) return;
    setDeletingId(null);
  };

  const confirmDelete = async () => {
    const targetId = deletingId;
    if (targetId == null || deleteBusyRef.current) return;
    const target = conversations.find((c) => c.id === targetId);
    if (!target) {
      setDeletingId(null);
      return;
    }

    stop();
    const opId = ++requestSeqRef.current;
    const wasActive = targetId === activeConversationId;
    const oldIndex = conversations.findIndex((c) => c.id === targetId);
    deleteBusyRef.current = true;
    setDeleteBusy(true);
    setConvError(null);

    try {
      await api.deleteConversation(targetId);
      if (opId !== requestSeqRef.current) return;

      listVersionRef.current += 1;
      setDeletingId(null);
      // 从原位置向后接替；删的是最后一条时回到剩余列表的末尾
      const remaining = conversations.filter((c) => c.id !== targetId);
      setConversations(remaining);

      if (wasActive) {
        const next = remaining[oldIndex] ?? remaining[remaining.length - 1] ?? null;
        setActiveConversationId(next?.id ?? null);
        setMessages([]);
        if (next) {
          setConvLoading(true);
          try {
            const msgs = await api.getConversationMessages(next.id);
            if (opId !== requestSeqRef.current) return;
            setMessages(msgs.map((m) => ({ role: m.role, content: m.content })));
          } catch (error) {
            if (opId !== requestSeqRef.current) return;
            setConvError(`对话已删除，但下一条对话加载失败：${errorMessage(error)}`);
          }
        }
      }
    } catch (error) {
      if (opId !== requestSeqRef.current) return;
      setDeletingId(null);
      setConvError(`删除失败，对话已保留：${errorMessage(error)}`);
    } finally {
      if (opId === requestSeqRef.current) {
        deleteBusyRef.current = false;
        setDeleteBusy(false);
        setConvLoading(false);
        setDeletingId(null);
      }
    }
  };

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;
  const deletingConversation = conversations.find((c) => c.id === deletingId) ?? null;
  const inputLocked =
    convLoading || deleteBusy || deletingId != null || renamingId != null;

  if (!diaryId) return null;

  const rootClass = floating
    ? 'relative bg-card h-full flex flex-col'
    : 'relative border-t border-line bg-card shrink-0';

  return (
    <div className={rootClass}>
      {/* ---- 对话管理工具栏 ---- */}
      <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-line bg-paper-warm/60 shrink-0">
        {renamingId != null ? (
          <form
            className="flex flex-1 items-center gap-1 min-w-0"
            onSubmit={(e) => {
              e.preventDefault();
              void handleRenameSubmit();
            }}
          >
            <input
              ref={renameInputRef}
              value={renameValue}
              onChange={(e) => {
                setRenameValue(Array.from(e.target.value).slice(0, RENAME_MAX_LENGTH).join(''));
                if (renameError) setRenameError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  cancelRename();
                } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  // 空格标题时保存按钮为 disabled，仍需在回车时给出校验提示
                  e.preventDefault();
                  void handleRenameSubmit();
                }
              }}
              onBlur={() => {
                if (skipRenameBlurRef.current) {
                  skipRenameBlurRef.current = false;
                  return;
                }
                void handleRenameSubmit();
              }}
              readOnly={renameSaving}
              aria-label="对话标题"
              aria-invalid={Boolean(renameError)}
              placeholder="输入对话标题"
              className="flex-1 min-w-0 text-[11px] sm:text-xs bg-card border border-cinnabar rounded-lg px-2 py-1 text-ink outline-none placeholder:text-ink-faint disabled:opacity-60"
            />
            <button
              type="submit"
              onMouseDown={(e) => e.preventDefault()}
              disabled={renameSaving || !renameValue.trim()}
              className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg text-bamboo hover:bg-bamboo/10 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              title="保存标题"
              aria-label="保存标题"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12l4 4L19 6" />
              </svg>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={cancelRename}
              disabled={renameSaving}
              className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg text-ink-faint hover:bg-paper-warm hover:text-ink transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              title="取消重命名"
              aria-label="取消重命名"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </form>
        ) : convLoading ? (
          <div className="flex-1 text-[11px] text-ink-faint px-1">加载对话...</div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setListOpen((open) => !open)}
              disabled={conversations.length === 0 || deleteBusy || deletingId != null}
              aria-expanded={listOpen}
              aria-controls="chat-conversation-list"
              className="flex flex-1 items-center gap-1 min-w-0 text-[11px] sm:text-xs bg-card border border-line rounded-lg px-2 py-1 text-ink-light outline-none focus:border-cinnabar hover:border-line-strong transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <span className="flex-1 truncate text-left">{activeConversation?.title ?? '暂无对话'}</span>
              <ChevronIcon open={listOpen} />
            </button>
            <button
              type="button"
              onClick={() => activeConversation && startRename(activeConversation)}
              disabled={!activeConversation || deleteBusy || deletingId != null}
              className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg text-ink-light hover:bg-paper-warm hover:text-cinnabar transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              title="重命名当前对话"
              aria-label="重命名当前对话"
            >
              <PencilIcon />
            </button>
            <button
              type="button"
              onClick={() => activeConversation && requestDelete(activeConversation)}
              disabled={!activeConversation || deleteBusy || deletingId != null}
              className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg text-ink-light hover:bg-cinnabar-soft hover:text-cinnabar-deep transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              title="删除当前对话"
              aria-label="删除当前对话"
            >
              <TrashIcon />
            </button>
            <button
              type="button"
              onClick={() => void handleNewConversation()}
              disabled={deleteBusy || deletingId != null}
              className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg text-cinnabar hover:bg-cinnabar-soft hover:text-cinnabar-deep transition-colors text-base font-medium leading-none disabled:opacity-30 disabled:cursor-not-allowed"
              title="新建对话"
              aria-label="新建对话"
            >
              +
            </button>
          </>
        )}
      </div>

      {renamingId != null && (
        <div className="px-3 py-1 flex items-center gap-2 text-[10px] text-ink-faint shrink-0">
          {renameError ? (
            <span role="alert" className="flex-1 text-red-600">{renameError}</span>
          ) : (
            <span className="flex-1 truncate">回车或失焦保存 · Esc 取消</span>
          )}
          <span className={titleLength(renameValue) >= RENAME_MAX_LENGTH ? 'text-cinnabar' : ''}>
            {titleLength(renameValue)}/{RENAME_MAX_LENGTH}
          </span>
        </div>
      )}

      {listOpen && !convLoading && renamingId == null && deletingId == null && conversations.length > 0 && (
        <div
          id="chat-conversation-list"
          aria-label="对话列表"
          className="max-h-44 overflow-y-auto overscroll-contain border-b border-line bg-card shrink-0"
        >
          {conversations.map((c) => {
            const active = c.id === activeConversationId;
            return (
              <div
                key={c.id}
                className={`flex items-center gap-1 px-2 py-1 border-b border-line/60 last:border-b-0 ${active ? 'bg-cinnabar-soft/60' : 'hover:bg-paper-warm/70'}`}
              >
                <button
                  type="button"
                  onClick={() => void handleSwitchConversation(c.id)}
                  aria-current={active ? 'true' : undefined}
                  className="flex-1 min-w-0 text-left px-1 py-0.5 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-cinnabar"
                >
                  <span className={`block truncate text-[11px] sm:text-xs ${active ? 'text-cinnabar-deep font-semibold' : 'text-ink-light'}`}>
                    {c.title}
                  </span>
                  <time
                    dateTime={c.updated_at.replace(' ', 'T')}
                    className="block text-[10px] text-ink-faint mt-0.5"
                  >
                    {formatConversationTime(c.updated_at)}
                  </time>
                </button>
                <button
                  type="button"
                  onClick={() => startRename(c)}
                  className="shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-ink-faint hover:bg-paper-warm hover:text-cinnabar transition-colors"
                  title={`重命名「${c.title}」`}
                  aria-label={`重命名「${c.title}」`}
                >
                  <PencilIcon />
                </button>
                <button
                  type="button"
                  onClick={() => requestDelete(c)}
                  className="shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-ink-faint hover:bg-cinnabar-soft hover:text-cinnabar-deep transition-colors"
                  title={`删除「${c.title}」`}
                  aria-label={`删除「${c.title}」`}
                >
                  <TrashIcon />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {deletingConversation && (
        <div
          role="alertdialog"
          aria-label="确认删除对话"
          className="mx-3 mt-2 px-3 py-2.5 rounded-xl bg-red-50 border border-red-100 text-[11px] text-ink-light shrink-0"
        >
          <p className="font-medium text-ink break-words">删除对话「{deletingConversation.title}」？</p>
          <p className="mt-1 leading-relaxed">
            该对话的全部消息会一起删除，不会影响日记原文、AI 分析或向量索引。
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={cancelDelete}
              disabled={deleteBusy}
              className="px-2.5 py-1 rounded-lg border border-line bg-card text-ink-light hover:text-ink hover:border-line-strong transition-colors disabled:opacity-40"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void confirmDelete()}
              disabled={deleteBusy}
              className="px-2.5 py-1 rounded-lg bg-red-500 text-white font-medium hover:bg-red-600 transition-colors disabled:opacity-60"
            >
              {deleteBusy ? '删除中...' : '确认删除'}
            </button>
          </div>
        </div>
      )}

      {convError && (
        <div role="alert" className="mx-3 mt-2 px-3 py-2 rounded-xl bg-red-50 border border-red-100 text-[11px] text-red-600 flex items-start gap-2 shrink-0">
          <span className="flex-1 leading-relaxed break-words">{convError}</span>
          <button
            type="button"
            onClick={() => setConvError(null)}
            className="shrink-0 -mr-1 -mt-0.5 w-5 h-5 flex items-center justify-center rounded-md hover:bg-red-100 transition-colors"
            aria-label="关闭提示"
            title="关闭提示"
          >
            ×
          </button>
        </div>
      )}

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
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !inputLocked) void send();
            }}
            disabled={inputLocked}
            placeholder={messages.length === 0 ? '和 AI 聊聊...' : '继续聊...'}
            className="flex-1 px-3 py-2 bg-paper-warm border border-line rounded-xl text-[12px] outline-none focus:bg-card focus:border-cinnabar transition-all placeholder:text-ink-faint disabled:opacity-50"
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
              disabled={!input.trim() || inputLocked}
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
