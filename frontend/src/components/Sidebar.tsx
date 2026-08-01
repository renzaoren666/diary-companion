import { useState, useEffect } from 'react';
import type { Diary } from '../types';
import { api } from '../api/client';

interface Props {
  selectedId: number | null;
  onSelect: (id: number, date: string) => void;
  onNew: () => void;
  onDelete: (id: number) => void;
  refreshKey: number;
  open: boolean;
  onClose: () => void;
}

export default function Sidebar({ selectedId, onSelect, onNew, onDelete, refreshKey, open, onClose }: Props) {
  const [diaries, setDiaries] = useState<Diary[]>([]);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [scanning, setScanning] = useState(false);

  const loadDiaries = (sync = true) => {
    const apply = () => api.listDiaries().then(setDiaries).catch(console.error);
    if (!sync) {
      apply();
      return;
    }
    // 先与文件夹完整同步（新增/更新/删除），再加载列表，保证列表与文件夹一致
    api
      .syncDiaries()
      .then((r) => {
        if (r.imported || r.updated || r.deleted) {
          console.log('[sync]', r.message);
        }
      })
      .catch(() => { /* 同步失败不阻塞列表加载 */ })
      .finally(apply);
  };

  useEffect(() => {
    loadDiaries();
  }, [refreshKey]);

  const handleDelete = async (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    if (!window.confirm('确定要删除这篇日记吗？此操作不可撤销。')) return;
    setDeleting(id);
    try {
      await api.deleteDiary(id);
      onDelete(id);
      loadDiaries();
    } catch (err) {
      console.error(err);
    } finally {
      setDeleting(null);
    }
  };

  const handleScan = async () => {
    setScanning(true);
    try {
      const result = await api.syncDiaries();
      alert(result.message);
      loadDiaries(false); // 已同步过，直接加载
    } catch (e) {
      alert('同步失败：' + (e as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const extractPreview = (d: Diary): string => {
    if (d.title) return d.title;
    return d.date;
  };

  const asideContent = (
    <>
      {/* Header · 印章 + 书法题名 */}
      <div className="px-5 pt-6 pb-5 border-b border-line">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="seal w-9 h-9 text-xl shrink-0">记</span>
            <h1 className="font-brush text-[26px] leading-none text-ink tracking-wide">日记陪伴</h1>
          </div>
          {/* 移动端关闭按钮 */}
          <button
            onClick={onClose}
            className="md:hidden w-7 h-7 flex items-center justify-center rounded-lg text-ink-faint hover:text-ink-light hover:bg-paper-warm transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <p className="text-[11px] text-ink-faint mt-2.5 tracking-[0.25em]">执笔为记 · 与己对话</p>
      </div>

      {/* 新建按钮 */}
      <div className="flex gap-2 mx-4 mt-4">
        <button
          onClick={onNew}
          className="flex-1 px-4 py-2.5 bg-cinnabar text-[#f7efe2] rounded-lg text-sm font-semibold tracking-widest hover:bg-cinnabar-deep transition-all active:scale-95 shadow-sm"
        >
          <span className="mr-1 font-normal">＋</span>新建日记
        </button>
        <button
          onClick={handleScan}
          disabled={scanning}
          className="shrink-0 w-10 flex items-center justify-center bg-paper-warm text-ink-light rounded-lg hover:bg-line disabled:opacity-50 transition-all active:scale-95"
          title="扫描 diaries 文件夹"
        >
          {scanning ? (
            <span className="w-3.5 h-3.5 border-2 border-ink-faint border-t-transparent rounded-full animate-spin" />
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          )}
        </button>
      </div>

      {/* 日记列表 */}
      <div className="flex-1 overflow-y-auto mt-3 px-2 pb-4">
        {diaries.map((d) => (
          <div
            key={d.id}
            className={`group relative w-full text-left rounded-lg mb-0.5 transition-all ${
              selectedId === d.id
                ? 'bg-cinnabar-soft'
                : 'hover:bg-paper-warm'
            }`}
          >
            {/* 选中态 · 左侧朱砂条 */}
            {selectedId === d.id && (
              <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-6 rounded-full bg-cinnabar" />
            )}
            <button
              onClick={() => onSelect(d.id, d.date)}
              className="w-full text-left px-3.5 py-3"
            >
              <div className={`text-[11px] mb-1 tracking-wider tabular-nums ${
                selectedId === d.id ? 'text-cinnabar' : 'text-ink-faint'
              }`}>
                {d.date}
              </div>
              <div className={`text-sm truncate pr-7 leading-snug ${
                selectedId === d.id ? 'text-cinnabar-deep font-semibold' : 'text-ink-light'
              }`}>
                {extractPreview(d)}
              </div>
            </button>

            <button
              onClick={(e) => handleDelete(e, d.id)}
              disabled={deleting === d.id}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-lg text-ink-faint hover:text-red-600 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all disabled:opacity-50"
              title="删除日记"
            >
              {deleting === d.id ? (
                <span className="w-3 h-3 border-2 border-red-400 border-t-transparent rounded-full animate-spin" />
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" />
                </svg>
              )}
            </button>
          </div>
        ))}

        {diaries.length === 0 && (
          <div className="text-center mt-14">
            <div className="font-brush text-4xl text-line-strong mb-3 select-none">空</div>
            <p className="text-xs text-ink-faint leading-relaxed tracking-wider">
              还没有日记<br />点击上方按钮开始
            </p>
          </div>
        )}
      </div>
    </>
  );

  return (
    <>
      {/* === 移动端：抽屉式滑出 === */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-card border-r border-line flex flex-col shadow-xl
          transform transition-transform duration-300 ease-out
          md:hidden
          ${open ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {asideContent}
      </aside>

      {/* === 桌面端：固定侧边栏 === */}
      <aside className="hidden md:flex w-64 bg-card border-r border-line flex-col h-screen shrink-0">
        {asideContent}
      </aside>
    </>
  );
}
