// 通用界面基础设施：Portal、Toast、Modal、Drawer、Popover、Menu、Confirm 等。
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { clamp, cn, uid } from './utils';

// ---------- Esc 栈：只有最上层的浮层响应 Esc ----------

const escapeStack: Array<() => void> = [];

function pushEscape(handler: () => void): () => void {
  escapeStack.push(handler);
  return () => {
    const index = escapeStack.indexOf(handler);
    if (index >= 0) escapeStack.splice(index, 1);
  };
}

if (typeof document !== 'undefined') {
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || escapeStack.length === 0) return;
      const top = escapeStack[escapeStack.length - 1];
      top();
    },
    true,
  );
}

export function useEscape(handler: () => void, active = true) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    return pushEscape(() => ref.current());
  }, [active]);
}

export function useClickOutside(
  refs: Array<RefObject<HTMLElement | null>>,
  handler: () => void,
  active = true,
) {
  const refsRef = useRef(refs);
  refsRef.current = refs;
  const cb = useRef(handler);
  cb.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (refsRef.current.some((r) => r.current?.contains(target))) return;
      cb.current();
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [active]);
}

// ---------- Portal ----------

export function Portal({ children }: { children: ReactNode }) {
  // 同步挂载到 body：这样浮层内的组件在布局阶段就能正确测量尺寸
  const elRef = useRef<HTMLDivElement | null>(null);
  if (!elRef.current) {
    const node = document.createElement('div');
    node.className = 'portal-root';
    document.body.appendChild(node);
    elRef.current = node;
  }
  useEffect(() => {
    const node = elRef.current;
    return () => {
      node?.remove();
      elRef.current = null;
    };
  }, []);
  return createPortal(children, elRef.current);
}

// ---------- Toast ----------

export interface ToastOptions {
  type?: 'info' | 'success' | 'error';
  action?: { label: string; onClick: () => void };
  duration?: number;
}

interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error';
  action?: { label: string; onClick: () => void };
  duration: number;
}

const ToastContext = createContext<{ toast: (message: string, options?: ToastOptions) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: string) => {
    setItems((list) => list.filter((item) => item.id !== id));
  }, []);
  const toast = useCallback(
    (message: string, options: ToastOptions = {}) => {
      const id = uid();
      const item: ToastItem = {
        id,
        message,
        type: options.type ?? 'info',
        action: options.action,
        duration: options.duration ?? (options.action ? 6500 : 3200),
      };
      setItems((list) => [...list.slice(-4), item]);
      window.setTimeout(() => dismiss(id), item.duration);
    },
    [dismiss],
  );
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={cn('toast', `toast-${item.type}`)}>
            <span className="toast-message">{item.message}</span>
            {item.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  item.action?.onClick();
                  dismiss(item.id);
                }}
              >
                {item.action.label}
              </button>
            )}
            <button type="button" className="toast-close" aria-label="关闭提示" onClick={() => dismiss(item.id)}>
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast 必须在 ToastProvider 内使用');
  return ctx;
}

// ---------- 对话框焦点与滚动锁 ----------

let scrollLocks = 0;

function useOverlayBehaviour(open: boolean, panelRef: RefObject<HTMLElement | null>) {
  const previous = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    previous.current = document.activeElement as HTMLElement | null;
    scrollLocks += 1;
    document.body.classList.add('scroll-locked');
    const frame = requestAnimationFrame(() => {
      const root = panelRef.current;
      if (!root) return;
      const target =
        root.querySelector<HTMLElement>('[data-autofocus]') ??
        root.querySelector<HTMLElement>(
          'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])',
        );
      target?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      scrollLocks = Math.max(0, scrollLocks - 1);
      if (scrollLocks === 0) document.body.classList.remove('scroll-locked');
      previous.current?.focus?.({ preventScroll: true });
    };
  }, [open, panelRef]);
}

// ---------- Modal / Drawer ----------

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export function Modal({ open, onClose, title, children, footer, size = 'md', className }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEscape(onClose, open);
  useOverlayBehaviour(open, panelRef);
  if (!open) return null;
  return (
    <Portal>
      <div
        className="overlay"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div ref={panelRef} className={cn('modal', `modal-${size}`, className)} role="dialog" aria-modal="true">
          {title !== undefined && (
            <div className="modal-head">
              <h2 className="modal-title">{title}</h2>
              <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
                <X size={16} />
              </button>
            </div>
          )}
          <div className="modal-body">{children}</div>
          {footer && <div className="modal-foot">{footer}</div>}
        </div>
      </div>
    </Portal>
  );
}

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}

export function Drawer({ open, onClose, children, className }: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEscape(onClose, open);
  useOverlayBehaviour(open, panelRef);
  if (!open) return null;
  return (
    <Portal>
      <div
        className="overlay overlay-drawer"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div ref={panelRef} className={cn('drawer', className)} role="dialog" aria-modal="true">
          {children}
        </div>
      </div>
    </Portal>
  );
}

// ---------- Popover ----------

interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  align?: 'start' | 'end';
  className?: string;
  matchWidth?: boolean;
  offset?: number;
  autoFocus?: boolean;
}

export function Popover({
  open,
  onClose,
  anchorRef,
  children,
  align = 'start',
  className,
  matchWidth = false,
  offset = 6,
  autoFocus = false,
}: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEscape(onClose, open);
  useClickOutside([ref, anchorRef], onClose, open);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const update = () => {
      const anchor = anchorRef.current;
      const el = ref.current;
      if (!anchor || !el) return;
      const rect = anchor.getBoundingClientRect();
      const width = matchWidth ? rect.width : el.offsetWidth;
      const left = clamp(align === 'end' ? rect.right - width : rect.left, 8, Math.max(8, window.innerWidth - width - 8));
      const height = el.offsetHeight;
      const spaceBelow = window.innerHeight - rect.bottom - offset - 8;
      const spaceAbove = rect.top - offset - 8;
      const placeAbove = height > spaceBelow && spaceAbove > spaceBelow;
      const top = placeAbove ? Math.max(8, rect.top - offset - height) : rect.bottom + offset;
      setStyle({
        position: 'fixed',
        top,
        left,
        minWidth: matchWidth ? rect.width : undefined,
        maxHeight: Math.max(120, (placeAbove ? spaceAbove : spaceBelow) + 4),
        visibility: 'visible',
      });
    };
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && ref.current?.contains(target)) return;
      onCloseRef.current();
    };
    update();
    const frame = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, anchorRef, align, matchWidth, offset]);

  useEffect(() => {
    if (!open || !autoFocus) return;
    const frame = requestAnimationFrame(() => {
      const el = ref.current;
      const target =
        el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>('[role="menuitem"]');
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, autoFocus]);

  if (!open) return null;
  return (
    <Portal>
      <div ref={ref} className={cn('popover', className)} style={style} role="dialog">
        {children}
      </div>
    </Portal>
  );
}

// ---------- Menu ----------

export function Menu({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not([disabled])') ?? [],
    );
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1].focus();
    }
  };
  return (
    <div ref={ref} className={cn('menu', className)} role="menu" onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}

interface MenuItemProps {
  children: ReactNode;
  onSelect: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  shortcut?: string;
  selected?: boolean;
  hint?: ReactNode;
}

export function MenuItem({ children, onSelect, icon, danger, disabled, shortcut, selected, hint }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      className={cn('menu-item', danger && 'danger', selected && 'selected')}
      disabled={disabled}
      onClick={onSelect}
    >
      {icon && <span className="menu-icon">{icon}</span>}
      <span className="menu-label">{children}</span>
      {hint && <span className="menu-hint">{hint}</span>}
      {shortcut && <kbd className="kbd">{shortcut}</kbd>}
      {selected && <Check size={14} className="menu-check" />}
    </button>
  );
}

export function MenuDivider() {
  return <div className="menu-divider" role="separator" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="menu-label-title">{children}</div>;
}

// ---------- Confirm ----------

interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

const ConfirmContext = createContext<((options: ConfirmOptions) => Promise<boolean>) | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ options: ConfirmOptions; resolve: (value: boolean) => void } | null>(null);
  const confirm = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => setState({ options, resolve })),
    [],
  );
  const finish = useCallback(
    (value: boolean) => {
      setState((current) => {
        current?.resolve(value);
        return null;
      });
    },
    [],
  );
  const options = state?.options;
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => finish(false)}
        title={options?.title}
        size="sm"
        footer={
          <>
            <button type="button" className="btn" onClick={() => finish(false)}>
              {options?.cancelLabel ?? '取消'}
            </button>
            <button
              type="button"
              className={cn('btn', options?.danger ? 'btn-danger' : 'btn-primary')}
              data-autofocus
              onClick={() => finish(true)}
            >
              {options?.confirmLabel ?? '确定'}
            </button>
          </>
        }
      >
        {options?.message && <div className="confirm-message">{options.message}</div>}
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm 必须在 ConfirmProvider 内使用');
  return ctx;
}

// ---------- 小部件 ----------

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  title?: string;
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentOption<T>[];
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div className={cn('segmented', `segmented-${size}`, className)} role="radiogroup">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className={cn('seg', value === option.value && 'active')}
          title={option.title}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cn('empty', compact && 'empty-compact')}>
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {description && <div className="empty-desc">{description}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function Spinner({ size = 20 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-label="加载中" />;
}
