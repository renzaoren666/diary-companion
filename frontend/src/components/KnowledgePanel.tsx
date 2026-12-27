import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { api, type KnowledgeKind, type KnowledgeSummary } from '../api/client';

const labels = { weekly: '周摘要', monthly: '月摘要', profile: '个人画像' };
const button = 'px-3 py-1.5 rounded-lg text-xs text-ink-light hover:bg-paper-warm disabled:opacity-40';

export default function KnowledgePanel() {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.listKnowledge>> | null>(null);
  const [kind, setKind] = useState<KnowledgeKind>('weekly');
  const [period, setPeriod] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<Awaited<ReturnType<typeof api.knowledgeHistory>> | null>(null);
  const [historyId, setHistoryId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    api.listKnowledge().then((result) => {
      if (active) setData(result);
    }).catch((e: Error) => {
      if (active) setMessage(e.message);
    });
    return () => { active = false; };
  }, []);

  const periods = kind === 'profile' ? ['global'] : data?.periods[kind] || [];
  const selected = periods.includes(period) ? period : periods[0] || '';
  const summary = data?.summaries.find((s: KnowledgeSummary) => s.kind === kind && s.period === selected);
  const refresh = async () => {
    if (!selected) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await api.refreshKnowledge(kind, selected);
      setData(await api.listKnowledge());
      setHistory(null);
      setHistoryId(null);
      setMessage(result.changed ? '已更新。' : '资料未变化，无需重新生成。');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const showHistory = async (id: number) => {
    if (historyId === id) { setHistoryId(null); setHistory(null); return; }
    try {
      const result = await api.knowledgeHistory(id);
      setHistory(result);
      setHistoryId(id);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-faint">分析日记后自动更新周月摘要和画像。也可以手动刷新，资料变化时会调用 AI。</p>
      <div className="flex flex-wrap gap-1">
        {(['weekly', 'monthly', 'profile'] as const).map((k) => (
          <button key={k} className={`${button} ${kind === k ? 'bg-cinnabar-soft text-cinnabar' : ''}`}
            disabled={busy} onClick={() => { setKind(k); setPeriod(''); setHistory(null); setHistoryId(null); setMessage(''); }}>{labels[k]}</button>
        ))}
      </div>
      {kind !== 'profile' && <select value={selected} disabled={busy || !periods.length}
        onChange={(e) => { setPeriod(e.target.value); setHistory(null); setHistoryId(null); }}
        className="w-full bg-card border border-line rounded-lg px-3 py-2 text-sm text-ink">
        {periods.map((p) => <option key={p}>{p}</option>)}
      </select>}
      <button disabled={busy || !selected} onClick={() => void refresh()}
        className="px-4 py-2 rounded-lg bg-cinnabar text-[#f7efe2] text-sm disabled:opacity-40">
        {busy ? '正在更新…' : `更新${labels[kind]}`}
      </button>
      {message && <p role="status" className="text-xs text-ink-light">{message}</p>}
      {summary ? (
        <article className="border border-line rounded-xl p-3">
          <div className="md font-diary text-sm text-ink-light"><ReactMarkdown>{summary.content}</ReactMarkdown></div>
          <p className="text-xs text-ink-faint mt-3">更新于 {summary.updated_at} {summary.stale ? '· 资料已变化，请更新' : ''}</p>
          <button className={button} onClick={() => void showHistory(summary.id)}>来源与历史版本</button>
          {historyId === summary.id && history && <div className="text-xs text-ink-light space-y-2">
            <p>来源日记</p>
            {history.sources.map((s) => <p key={s.id}>#{s.id} · {s.date} · {s.title || '无标题'}</p>)}
            {history.versions.map((v, i) => <details key={i}>
              <summary className="cursor-pointer">历史版本 · {v.recorded_at}</summary>
              <div className="md mt-2"><ReactMarkdown>{v.content}</ReactMarkdown></div>
            </details>)}
          </div>}
        </article>
      ) : <p className="text-sm text-ink-faint">暂无此项内容，可以点击更新生成。</p>}
    </div>
  );
}
