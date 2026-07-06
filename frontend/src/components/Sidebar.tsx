import { useState, useEffect } from 'react';
import type { Diary } from '../types';
import { api } from '../api/client';

interface Props {
  selectedId: number | null;
  onSelect: (id: number) => void;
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

  const loadDiaries = () => {
    api.listDiaries().then(setDiaries).catch(console.error);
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
      const result = await api.scanDiaries();
      alert(result.message);
      loadDiaries();
    } catch (e) {
      alert('扫描失败：' + (e as Error).message);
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
      {/* Header */}
      <div className="px-5 py-5 border-b border-gray-50">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold text-gray-800 tracking-tight">📔 日记陪伴</h1>
          {/* 移动端关闭按钮 */}
          <button
            onClick={onClose}
            className="md:hidden w-7 h-7 flex items-center justify-center rounded-lg text-gray-300 hover:text-gray-500 hover:bg-gray-50 transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <p className="text-xs text-gray-400 mt-1.5">你的 AI 日记伙伴</p>
      </div>

      {/* 新建按钮 */}
      <div className="flex gap-2 mx-4 mt-4">
        <button
          onClick={onNew}
          className="flex-1 px-4 py-2.5 bg-indigo-500 text-white rounded-xl text-sm font-semibold hover:bg-indigo-600 transition-all active:scale-95 shadow-sm"
        >
          + 新建日记
        </button>
        <button
          onClick={handleScan}
          disabled={scanning}
          className="shrink-0 px-3 py-2.5 bg-gray-100 text-gray-500 rounded-xl text-xs font-medium hover:bg-gray-200 disabled:opacity-50 transition-all active:scale-95"
          title="扫描 diaries 文件夹"
        >
          {scanning ? '⏳' : '📂'}
        </button>
      </div>

      {/* 日记列表 */}
      <div className="flex-1 overflow-y-auto mt-3 px-2 pb-4">
        {diaries.map((d) => (
          <div
            key={d.id}
            className={`group relative w-full text-left rounded-xl mb-0.5 transition-all ${
              selectedId === d.id
                ? 'bg-indigo-50/70 text-indigo-700 ring-1 ring-indigo-100'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            <button
              onClick={() => onSelect(d.id)}
              className="w-full text-left px-3 py-3"
            >
              <div className="text-xs font-semibold text-gray-400 mb-1">
                {d.date}
              </div>
              <div className="text-sm font-medium truncate pr-7 leading-snug">
                {extractPreview(d)}
              </div>
            </button>

            <button
              onClick={(e) => handleDelete(e, d.id)}
              disabled={deleting === d.id}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all disabled:opacity-50"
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
          <div className="text-center mt-12">
            <div className="text-4xl mb-3">📝</div>
            <p className="text-xs text-gray-400 leading-relaxed">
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
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-white border-r border-[var(--border)] flex flex-col shadow-xl
          transform transition-transform duration-300 ease-out
          md:hidden
          ${open ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {asideContent}
      </aside>

      {/* === 桌面端：固定侧边栏 === */}
      <aside className="hidden md:flex w-64 bg-white border-r border-[var(--border)] flex-col h-screen shrink-0">
        {asideContent}
      </aside>
    </>
  );
}
