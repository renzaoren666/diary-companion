import { formatDate } from '../utils/date';

interface Props {
  /** 收信日期（日记日期）；缺失时显示回退文案 */
  date?: string | null;
}

/**
 * 打开日记时的「书信展开」动画层。
 * 纯展示组件：无状态、无副作用，动画全部由 index.css 的 .env-* 类驱动，
 * 结束（1500ms）后由 App 卸载。overlay 自带 pointer-events: none，不拦截交互。
 */
export default function EnvelopeOverlay({ date }: Props) {
  const info = date ? formatDate(date) : null;

  return (
    <div className="env-overlay" aria-hidden="true">
      <div className="env-envelope">
        {/* 内页信笺（先于正文升起） */}
        <div className="env-letter">
          {info ? (
            <>
              <span style={{ fontSize: 44, fontWeight: 700, color: 'var(--color-ink)', lineHeight: 1 }}>
                {info.day}
              </span>
              <span style={{ fontSize: 11, color: 'var(--color-ink-faint)', letterSpacing: '0.25em' }}>
                {info.month} · {info.weekday}
              </span>
              <span style={{ fontSize: 10, color: 'var(--color-ink-faint)', letterSpacing: '0.3em' }}>
                收信日期
              </span>
            </>
          ) : (
            <>
              <span style={{ fontFamily: 'var(--font-brush)', fontSize: 40, color: 'var(--color-cinnabar)', lineHeight: 1 }}>
                信
              </span>
              <span style={{ fontSize: 11, color: 'var(--color-ink-faint)', letterSpacing: '0.3em' }}>
                新收来书
              </span>
            </>
          )}
        </div>

        {/* 竖排题字 */}
        <div className="env-text">见字如面</div>

        {/* 封口 + 朱砂印章 */}
        <div className="env-flap">
          <span className="env-seal seal">记</span>
        </div>
      </div>
    </div>
  );
}
