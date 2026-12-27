import { useEffect, useState } from 'react';
import { api, type Memory, type MemoryCategory, type MemoryInput } from '../api/client';
import KnowledgePanel from './KnowledgePanel';
import MemoryHistory from './MemoryHistory';

const categories: MemoryCategory[] = ['目标', '人物', '偏好', '主题', '其他'];
const empty: MemoryInput = { content: '', category: '其他', enabled: true, pinned: false };
const inputClass = 'w-full px-3 py-2 bg-card border border-line rounded-xl text-sm text-ink outline-none focus:border-cinnabar';
const buttonClass = 'px-3 py-1.5 rounded-lg text-xs text-ink-light hover:bg-paper-warm disabled:opacity-40';

export default function MemoryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [items, setItems] = useState<Memory[]>([]);
  const [draft, setDraft] = useState<MemoryInput>(empty);
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'memories' | 'knowledge'>('memories');

  useEffect(() => {
    if (!open) return;
    let active = true;
    api.listMemories().then((rows) => {
      if (active) setItems(rows);
    }).catch((e: Error) => {
      if (active) setError(e.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [open]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      setItems(await api.listMemories());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    const content = draft.content.trim();
    if (!content) return;
    void run(async () => {
      if (editing === null) await api.createMemory({ ...draft, content });
      else await api.updateMemory(editing, { ...draft, content });
      setEditing(null);
      setDraft(empty);
    });
  };
  if (!open) return null;
  const disabled = busy || loading;
  return (
    <div className="fixed inset-0 z-50 bg-black/20 backdrop-blur-sm flex items-center justify-center p-3" onClick={disabled ? undefined : onClose}>
      <section role="dialog" aria-modal="true" aria-label="全局记忆"
        className="w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto bg-card border border-line rounded-2xl shadow-xl p-5 sm:p-7"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-ink">全局记忆</h2>
          <button className={buttonClass} disabled={disabled} onClick={onClose}>关闭</button>
        </div>
        <p className="text-xs text-ink-faint leading-relaxed mb-4">
          可手动保存记忆，AI 也会在日记分析后自动提取并保存长期信息。记忆保存在本地，启用后会随分析和聊天发送给 AI 服务。最多启用 20 条，超出的自动记忆会停用。
        </p>
        <div className="flex gap-2 mb-4">
          <button className={`${buttonClass} ${tab === 'memories' ? 'bg-cinnabar-soft' : ''}`} onClick={() => setTab('memories')}>长期记忆</button>
          <button className={`${buttonClass} ${tab === 'knowledge' ? 'bg-cinnabar-soft' : ''}`} onClick={() => setTab('knowledge')}>摘要与画像</button>
        </div>
        {tab === 'knowledge' ? <KnowledgePanel /> : <>
        <div className="space-y-2 border border-line rounded-xl p-3 mb-4">
          <h3 className="text-sm font-semibold text-ink">{editing === null ? '添加记忆' : '编辑记忆'}</h3>
          <select className={inputClass} value={draft.category} disabled={disabled}
            onChange={(e) => setDraft({ ...draft, category: e.target.value as MemoryCategory })}>
            {categories.map((category) => <option key={category}>{category}</option>)}
          </select>
          <textarea className={inputClass} rows={3} maxLength={200} value={draft.content} disabled={disabled}
            placeholder="例如：我希望今年养成规律阅读的习惯"
            onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
          <div className="flex items-center gap-3 text-xs text-ink-light">
            <label><input type="checkbox" checked={draft.enabled} disabled={disabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> 启用</label>
            <label><input type="checkbox" checked={draft.pinned} disabled={disabled} onChange={(e) => setDraft({ ...draft, pinned: e.target.checked })} /> 置顶</label>
            <span className="ml-auto text-ink-faint">{draft.content.length}/200</span>
          </div>
          <div className="flex gap-2">
            <button disabled={disabled || !draft.content.trim()} onClick={save}
              className="px-4 py-2 rounded-lg bg-cinnabar text-[#f7efe2] text-sm disabled:opacity-40">保存</button>
            {editing !== null && <button className={buttonClass} disabled={disabled} onClick={() => { setEditing(null); setDraft(empty); }}>取消编辑</button>}
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-red-500 mb-3">{error}</p>}
        {loading ? <p className="text-sm text-ink-faint">正在读取记忆…</p> :
          items.length === 0 ? <p className="text-sm text-ink-faint">还没有记忆，可以从一条长期偏好开始。</p> :
          <div className="space-y-2">
            {items.map((item) => (
              <article key={item.id} className="border border-line rounded-xl p-3">
                <p className="text-xs text-ink-faint mb-1">{item.category} · {item.source === 'ai' ? 'AI 自动提取' : '手动添加'} {item.pinned ? '· 已置顶' : ''} {!item.enabled ? '· 已停用' : ''}</p>
                <p className="text-sm text-ink break-words whitespace-pre-wrap">{item.content}</p>
                <div className="flex flex-wrap gap-1 mt-2">
                  <button className={buttonClass} disabled={disabled} onClick={() => {
                    setEditing(item.id);
                    setDraft({ content: item.content, category: item.category, enabled: item.enabled, pinned: item.pinned });
                  }}>编辑</button>
                  <button className={buttonClass} disabled={disabled} onClick={() => void run(() => api.updateMemory(item.id, { enabled: !item.enabled }))}>{item.enabled ? '停用' : '启用'}</button>
                  <button className={buttonClass} disabled={disabled} onClick={() => void run(() => api.updateMemory(item.id, { pinned: !item.pinned }))}>{item.pinned ? '取消置顶' : '置顶'}</button>
                  <button className={buttonClass} disabled={disabled} onClick={() => {
                    if (window.confirm('确定删除这条记忆？')) void run(async () => {
                      await api.deleteMemory(item.id);
                      if (editing === item.id) { setEditing(null); setDraft(empty); }
                    });
                  }}>删除</button>
                  <MemoryHistory id={item.id} />
                </div>
              </article>
            ))}
          </div>}
        </>}
      </section>
    </div>
  );
}
