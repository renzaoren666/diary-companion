import { useState } from 'react';
import { api, type MemoryHistory as History } from '../api/client';

export default function MemoryHistory({ id }: { id: number }) {
  const [data, setData] = useState<History | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const toggle = async () => {
    if (open) { setOpen(false); return; }
    try {
      setData(await api.memoryHistory(id));
      setError('');
      setOpen(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return <>
    <button className="px-3 py-1.5 rounded-lg text-xs text-ink-light hover:bg-paper-warm"
      onClick={() => void toggle()}>来源与历史</button>
    {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    {open && data && <div className="w-full text-xs text-ink-faint space-y-1">
      <p>来源日记</p>
      {data.sources.length ? data.sources.map((s) => <p key={s.id}>#{s.id} · {s.date} · {s.title || '无标题'}</p>) : <p>手动添加或来源已删除</p>}
      <p>历史版本</p>
      {data.versions.length ? data.versions.map((v, i) => <p key={i}>{v.recorded_at} · {v.content}</p>) : <p>暂无修改记录</p>}
    </div>}
  </>;
}
