import { useState, useRef, useCallback } from 'react';
import { api } from '../api/client';

interface Props {
  open: boolean;
  onClose: () => void;
  onUploaded: (diaryId: number) => void;
}

export default function UploadModal({ open, onClose, onUploaded }: Props) {
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setFile(null);
    setError('');
    setDragOver(false);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleFile = useCallback((f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase();
    if (!ext || !['md', 'markdown', 'txt'].includes(ext)) {
      setError(`仅支持 .md / .markdown / .txt 文件格式，当前文件：${f.name}`);
      setFile(null);
      return;
    }
    setError('');
    setFile(f);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  }, [handleFile]);

  const handleUpload = async () => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const result = await api.uploadMd(file);
      reset();
      onUploaded(result.diary_id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 bg-black/20 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={handleClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 sm:p-8 animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-lg font-bold text-gray-800">📄 上传 Markdown</h3>
          <button
            onClick={handleClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-300 hover:text-gray-500 hover:bg-gray-50 transition-colors"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 拖拽区域 */}
        <div
          className={`relative border-2 border-dashed rounded-xl p-8 text-center transition-colors cursor-pointer ${
            dragOver
              ? 'border-indigo-400 bg-indigo-50'
              : file
                ? 'border-green-300 bg-green-50/50'
                : 'border-gray-200 hover:border-gray-300 bg-gray-50/50'
          }`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          {file ? (
            <div>
              <div className="text-3xl mb-2">📑</div>
              <p className="text-sm font-medium text-gray-700 truncate">{file.name}</p>
              <p className="text-xs text-gray-400 mt-1">
                {(file.size / 1024).toFixed(1)} KB
              </p>
              <button
                onClick={(e) => { e.stopPropagation(); setFile(null); }}
                className="mt-3 text-xs text-gray-400 hover:text-red-500 transition-colors"
              >
                移除
              </button>
            </div>
          ) : (
            <div>
              <div className="text-4xl mb-3">📁</div>
              <p className="text-sm font-medium text-gray-500">
                拖拽 .md 文件到此处
              </p>
              <p className="text-xs text-gray-400 mt-1">
                或点击此区域选择文件
              </p>
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
          />
        </div>

        {/* 提示 */}
        <p className="mt-3 text-[11px] text-gray-300 text-center leading-relaxed">
          文件名若含 YYYY-MM-DD 格式日期，将自动用作日记日期<br />
          文件内容会被导入为日记，并支持 AI 分析
        </p>

        {/* 错误 */}
        {error && (
          <p className="mt-4 text-xs text-red-500 bg-red-50 px-3 py-2 rounded-lg">{error}</p>
        )}

        {/* 按钮 */}
        <div className="flex gap-3 justify-end mt-5">
          <button
            onClick={handleClose}
            className="px-5 py-2.5 text-sm text-gray-500 hover:text-gray-700 hover:bg-gray-50 rounded-xl transition-colors"
          >
            取消
          </button>
          <button
            onClick={handleUpload}
            disabled={!file || uploading}
            className="px-6 py-2.5 bg-indigo-500 text-white rounded-xl text-sm font-semibold hover:bg-indigo-600 disabled:opacity-30 disabled:cursor-not-allowed transition-all active:scale-95 shadow-sm"
          >
            {uploading ? '上传中...' : '上传并导入'}
          </button>
        </div>
      </div>
    </div>
  );
}
