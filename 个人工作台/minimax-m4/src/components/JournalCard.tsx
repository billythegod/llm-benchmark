import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { cn } from '../lib/utils';

const MOODS = ['', '😞', '🙁', '😐', '🙂', '😄'];
const MOOD_LABELS = ['', '很差', '不太好', '一般', '不错', '很好'];

export function JournalCard({ date, placeholder }: { date: string; placeholder?: string }) {
  const { data, saveDailyLog } = useStore();
  const log = data?.dailyLogs.find((l) => l.date === date);
  const [content, setContent] = useState(log?.content ?? '');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const contentRef = useRef(content);
  contentRef.current = content;
  const dateRef = useRef(date);
  const timer = useRef<number | null>(null);

  const flush = useCallback(() => {
    if (timer.current === null) return;
    window.clearTimeout(timer.current);
    timer.current = null;
    void saveDailyLog(dateRef.current, { content: contentRef.current });
    setStatus('saved');
  }, [saveDailyLog]);

  useEffect(() => {
    flush();
    dateRef.current = date;
    setContent(log?.content ?? '');
    setStatus('idle');
    // 切换日期时载入对应内容；log 只在日期变化时读取一次
  }, [date]);

  useEffect(() => () => flush(), [flush]);

  const onChange = (value: string) => {
    setContent(value);
    setStatus('saving');
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void saveDailyLog(date, { content: value });
      setStatus('saved');
    }, 700);
  };

  return (
    <div className="journal">
      <textarea
        className="journal-textarea"
        value={content}
        placeholder={placeholder ?? '记录今天完成了什么、遇到的问题、明天想做的事…'}
        aria-label="今日小结"
        onChange={(event) => onChange(event.target.value)}
        onBlur={flush}
      />
      <div className="journal-foot">
        <div className="mood-picker" role="radiogroup" aria-label="心情">
          <span className="picker-label">心情</span>
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={log?.mood === value}
              aria-label={MOOD_LABELS[value]}
              title={MOOD_LABELS[value]}
              className={cn('mood-btn', log?.mood === value && 'active')}
              onClick={() => void saveDailyLog(date, { mood: log?.mood === value ? null : value })}
            >
              {MOODS[value]}
            </button>
          ))}
        </div>
        <div className="energy-picker" role="radiogroup" aria-label="精力">
          <span className="picker-label">精力</span>
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={log?.energy === value}
              aria-label={`精力 ${value}`}
              title={`精力 ${value}`}
              className={cn('energy-bar', (log?.energy ?? 0) >= value && 'filled')}
              onClick={() => void saveDailyLog(date, { energy: log?.energy === value ? null : value })}
            />
          ))}
        </div>
        <span className="save-state">{status === 'saving' ? '保存中…' : status === 'saved' ? '已保存' : ''}</span>
      </div>
    </div>
  );
}
