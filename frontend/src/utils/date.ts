/** 将日期字符串解析为「信头/信封」显示所需的各部分 */
export function formatDate(dateStr: string): { day: string; month: string; weekday: string; raw: string } {
  const d = new Date(dateStr + 'T00:00:00');
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return {
    day: String(d.getDate()).padStart(2, '0'),
    month: `${d.getFullYear()} / ${String(d.getMonth() + 1).padStart(2, '0')}`,
    weekday: weekdays[d.getDay()],
    raw: dateStr,
  };
}
