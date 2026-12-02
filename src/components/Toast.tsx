// 轻量 Toast 提示
import { useCallback, useState } from 'react';
import { cx } from '../utils';

interface ToastItem {
  id: number;
  text: string;
  type: 'info' | 'error';
}

export function useToast() {
  const [items, setItems] = useState<ToastItem[]>([]);

  const show = useCallback((text: string, type: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, text, type }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  const view = (
    <div className="toast-stack">
      {items.map((item) => (
        <div key={item.id} className={cx('toast', item.type === 'error' && 'error')}>
          {item.text}
        </div>
      ))}
    </div>
  );

  return { show, view };
}
