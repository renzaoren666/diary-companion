import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api/client';

type Pending = { id: number; date: string; title: string | null };
type Failure = { diary: Pending; message: string };

export default function BatchAnalysisModal({ aiReady, onClose, onChanged, onSettings }: {
  aiReady: boolean;
  onClose: () => void;
  onChanged: () => void;
  onSettings: () => void;
}) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [attempted, setAttempted] = useState(0);
  const [success, setSuccess] = useState(0);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [message, setMessage] = useState('');
  const stopRef = useRef(false);

  useEffect(() => {
    let active = true;
    api.listPendingAnalysis().then((rows) => {
      if (active) setPending(rows);
    }).catch((e: Error) => {
      if (active) setMessage(`读取待分析日记失败：${e.message}`);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const start = async () => {
    if (running || !aiReady || !pending.length) return;
    stopRef.current = false;
    setRunning(true);
    setStopping(false);
    setAttempted(0);
    setSuccess(0);
    setFailures([]);
    setMessage('');
    let completed = 0;
    let processed = 0;
    for (const diary of pending) {
      if (stopRef.current) break;
      try {
        // 默认不强制重分析，已有结果会直接复用。
        await api.analyzeDiary(diary.id);
        completed++;
        setSuccess(completed);
      } catch (e) {
        const err = e as ApiError;
        setFailures((previous) => [...previous, { diary, message: err.message || '分析失败' }]);
        if (['api_key_missing', 'invalid_api_key'].includes(err.code || '')) {
          stopRef.current = true;
        }
      }
      processed++;
      setAttempted(processed);
    }
    setRunning(false);
    setStopping(false);
    setMessage(processed < pending.length ? '已停止，剩余日记可稍后继续。' : '本轮处理已结束。');
    if (completed) onChanged();
  };

  const stop = () => {
    stopRef.current = true;
    setStopping(true);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/20 backdrop-blur-sm flex items-center justify-center p-3">
      <section role="dialog" aria-modal="true" aria-label="补全日记分析"
        className="w-full max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto bg-card border border-line rounded-2xl shadow-xl p-5 sm:p-7">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-ink">补全日记分析</h2>
          <button disabled={running} onClick={onClose} className="text-sm text-ink-faint hover:text-ink disabled:opacity-40">关闭</button>
        </div>
        <p className="text-sm text-ink-light leading-relaxed mb-4">
          逐篇分析尚无结果的日记，已有分析会保留。分析后会调用 AI 提取记忆并更新周月摘要和画像，可能产生额外费用。
        </p>
        <p className="text-sm text-ink mb-3" aria-live="polite">
          {loading ? '正在统计待分析日记…' : `本轮待处理 ${pending.length} 篇`}
        </p>
        {(running || attempted > 0) && (
          <div className="mb-4" aria-live="polite">
            <div className="h-2 rounded-full bg-paper-warm overflow-hidden mb-2">
              <div className="h-full bg-cinnabar transition-all" style={{ width: `${pending.length ? attempted / pending.length * 100 : 0}%` }} />
            </div>
            <p className="text-xs text-ink-faint">已处理 {attempted}/{pending.length} · 成功 {success} · 失败 {failures.length}</p>
          </div>
        )}
        {message && <p className="text-sm text-ink-light mb-3" role="status">{message}</p>}
        {failures.length > 0 && (
          <ul className="space-y-1 mb-4 text-xs text-red-600 max-h-40 overflow-y-auto">
            {failures.map(({ diary, message: error }) => (
              <li key={diary.id}>{diary.date} {diary.title || `#${diary.id}`} · {error}</li>
            ))}
          </ul>
        )}
        {!aiReady && <p className="text-xs text-ink-faint mb-3">请先配置 AI 服务。</p>}
        <div className="flex gap-2">
          {running ? (
            <button onClick={stop} disabled={stopping} className="px-4 py-2 rounded-xl bg-paper-warm text-sm text-ink disabled:opacity-50">
              {stopping ? '等待当前分析结束…' : '停止后续分析'}
            </button>
          ) : !aiReady ? (
            <button onClick={onSettings} className="px-4 py-2 rounded-xl bg-cinnabar text-[#f7efe2] text-sm">去设置</button>
          ) : attempted === 0 ? (
            <button onClick={() => void start()} disabled={loading || pending.length === 0}
              className="px-4 py-2 rounded-xl bg-cinnabar text-[#f7efe2] text-sm disabled:opacity-40">开始补全</button>
          ) : (
            <button onClick={onClose} className="px-4 py-2 rounded-xl bg-cinnabar text-[#f7efe2] text-sm">完成</button>
          )}
        </div>
      </section>
    </div>
  );
}
