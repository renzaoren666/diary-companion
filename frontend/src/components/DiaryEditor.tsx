import { useState } from 'react';
import { api } from '../api/client';

interface Props {
  onSaved: (id: number) => void;
}

export default function DiaryEditor({ onSaved }: Props) {
  const [content, setContent] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!content.trim()) return;
    setSaving(true);
    try {
      const diary = await api.createDiary({ content, date });
      setContent('');
      onSaved(diary.id);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      {/* 工具栏 */}
      <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-6 py-2.5 sm:py-3 bg-white/80 backdrop-blur-sm border-b border-[var(--border)]">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="min-w-0 px-2.5 sm:px-3 py-1.5 border border-gray-100 rounded-lg text-[13px] sm:text-sm text-gray-700 bg-gray-50 outline-none focus:border-indigo-300 transition-colors"
        />
        <div className="flex-1" />
        <span className="text-[11px] sm:text-xs text-gray-400 tabular-nums whitespace-nowrap">{content.length} 字</span>
        <button
          onClick={handleSave}
          disabled={saving || !content.trim()}
          className="px-3 sm:px-5 py-2 bg-indigo-500 text-white rounded-xl text-[13px] sm:text-sm font-semibold hover:bg-indigo-600 disabled:opacity-30 disabled:cursor-not-allowed transition-all active:scale-95 shadow-sm whitespace-nowrap"
        >
          {saving ? '保存中...' : '保存并分析'}
        </button>
      </div>

      {/* 书写区 */}
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="今天发生了什么？有什么想说的...&#10;&#10;写下你的想法，AI 会认真倾听并回应。"
        className="flex-1 p-4 sm:p-8 text-[15px] sm:text-base leading-relaxed resize-none bg-transparent outline-none text-gray-700 placeholder:text-gray-300 font-diary"
      />
    </div>
  );
}
