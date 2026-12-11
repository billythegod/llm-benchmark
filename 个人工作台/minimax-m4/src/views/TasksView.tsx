import { useMemo, useState } from 'react';
import { Columns3, LayoutList, Pencil, Search, Trash, X } from 'lucide-react';
import type { Priority, Task, TaskStatus } from '../types';
import { PRIORITY_LABEL, STATUS_LABEL } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { useRouter } from '../lib/router';
import { useLocalStorageState } from '../lib/hooks';
import { bySortOrder, isDueToday, sortBy } from '../lib/utils';
import { addDays, endOfWeek, startOfWeek, toDateStr } from '../lib/date';
import { EmptyState, Segmented, useConfirm } from '../lib/ui';
import { QuickAdd } from '../components/QuickAdd';
import { buildReorderItems, TaskList } from '../components/TaskList';
import type { TaskGroup } from '../components/TaskList';
import { Kanban } from '../components/Kanban';

type StatusFilter = 'open' | 'all' | 'done';
type DateFilter = 'all' | 'today' | 'week' | 'overdue' | 'nodate';
type GroupBy = 'status' | 'priority' | 'project' | 'date' | 'none';
type SortBy = 'manual' | 'priority' | 'due' | 'created' | 'title';

function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <select className="input input-select filter-select" value={value} aria-label={label} onChange={(event) => onChange(event.target.value as T)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {label}：{option.label}
        </option>
      ))}
    </select>
  );
}

function dateBucket(task: Task, today: string, weekEnd: string): string {
  const due = task.dueDate;
  const scheduled = task.scheduledDate;
  if (due && due < today) return 'overdue';
  if (due === today || scheduled === today) return 'today';
  if (due === addDays(today, 1) || scheduled === addDays(today, 1)) return 'tomorrow';
  const any = due ?? scheduled;
  if (any && any <= weekEnd) return 'week';
  if (any) return 'later';
  return 'nodate';
}

const DATE_BUCKETS: { key: string; label: string; tone: string }[] = [
  { key: 'overdue', label: '已逾期', tone: 'overdue' },
  { key: 'today', label: '今天', tone: 'today' },
  { key: 'tomorrow', label: '明天', tone: 'soon' },
  { key: 'week', label: '本周内', tone: 'future' },
  { key: 'later', label: '以后', tone: 'future' },
  { key: 'nodate', label: '没有日期', tone: 'none' },
];

export function TasksView() {
  const { route, navigate } = useRouter();
  const { data, today, settings, reorderTasks, deleteTasks, projectById, tagById } = useStore();
  const { openProjectModal } = useApp();
  const confirm = useConfirm();

  const projectId = route.params.get('project');
  const tagId = route.params.get('tag');
  const selectedId = route.params.get('task');
  const project = projectId ? projectById.get(projectId) : undefined;
  const tag = tagId ? tagById.get(tagId) : undefined;

  const [layout, setLayout] = useLocalStorageState<'list' | 'board'>('workbench.tasksLayout', 'list');
  const [statusFilter, setStatusFilter] = useLocalStorageState<StatusFilter>('workbench.tasksStatus', 'open');
  const [groupBy, setGroupBy] = useLocalStorageState<GroupBy>('workbench.tasksGroup', 'status');
  const [sortByKey, setSortByKey] = useLocalStorageState<SortBy>('workbench.tasksSort', 'manual');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const weekStart = startOfWeek(today, settings.weekStartsOn);
  const weekEnd = endOfWeek(today, settings.weekStartsOn);

  const top = useMemo(() => (data?.tasks ?? []).filter((t) => !t.deletedAt && !t.parentId), [data?.tasks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return top.filter((t) => {
      if (projectId && t.projectId !== projectId) return false;
      if (tagId && !t.tagIds.includes(tagId)) return false;
      if (layout === 'list') {
        if (statusFilter === 'open' && t.status === 'done') return false;
        if (statusFilter === 'done' && t.status !== 'done') return false;
      }
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (dateFilter !== 'all') {
        const any = t.dueDate ?? t.scheduledDate;
        if (dateFilter === 'today' && !isDueToday(t, today)) return false;
        if (dateFilter === 'week' && !(any && any >= weekStart && any <= weekEnd)) return false;
        if (dateFilter === 'overdue' && !(t.dueDate && t.dueDate < today && t.status !== 'done')) return false;
        if (dateFilter === 'nodate' && (t.dueDate || t.scheduledDate)) return false;
      }
      if (q && !t.title.toLowerCase().includes(q) && !t.notes.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [top, projectId, tagId, layout, statusFilter, priorityFilter, dateFilter, query, today, weekStart, weekEnd]);

  const sorted = useMemo(() => {
    const list = filtered.slice();
    switch (sortByKey) {
      case 'priority':
        return sortBy(list, (a, b) => b.priority - a.priority || bySortOrder(a, b));
      case 'due':
        return sortBy(list, (a, b) =>
          (a.dueDate ?? a.scheduledDate ?? '9999-99-99').localeCompare(b.dueDate ?? b.scheduledDate ?? '9999-99-99') ||
            b.priority - a.priority,
        );
      case 'created':
        return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      case 'title':
        return list.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'));
      default:
        return list.sort(bySortOrder);
    }
  }, [filtered, sortByKey]);

  const groups = useMemo<TaskGroup[]>(() => {
    let out: TaskGroup[] = [];
    if (groupBy === 'status') {
      const statuses: TaskStatus[] = ['todo', 'doing', 'done'];
      out = statuses
        .filter((s) => statusFilter === 'all' || (statusFilter === 'open' ? s !== 'done' : s === 'done'))
        .map((status) => ({ key: status, label: STATUS_LABEL[status], tone: status, tasks: sorted.filter((t) => t.status === status) }));
    } else if (groupBy === 'priority') {
      out = ([3, 2, 1, 0] as Priority[]).map((priority) => ({
        key: `p${priority}`,
        label: priority ? `${PRIORITY_LABEL[priority]}优先级` : '无优先级',
        tone: `prio-${priority}`,
        tasks: sorted.filter((t) => t.priority === priority),
      }));
    } else if (groupBy === 'project') {
      const projects = (data?.projects ?? []).filter((p) => !p.archived || p.id === projectId);
      out = [
        ...projects.map((p) => ({ key: p.id, label: p.name, tone: p.id, tasks: sorted.filter((t) => t.projectId === p.id) })),
        { key: 'none', label: '无项目', tasks: sorted.filter((t) => !t.projectId) },
      ];
    } else if (groupBy === 'date') {
      out = DATE_BUCKETS.map((bucket) => ({
        key: bucket.key,
        label: bucket.label,
        tone: bucket.tone,
        tasks: sorted.filter((t) => dateBucket(t, today, weekEnd) === bucket.key),
      }));
    } else {
      out = [{ key: 'all', label: '任务', tasks: sorted }];
    }
    return out.filter((g) => g.tasks.length > 0);
  }, [groupBy, statusFilter, sorted, data?.projects, projectId, today, weekEnd]);

  const columns = useMemo(
    () =>
      (['todo', 'doing', 'done'] as TaskStatus[]).map((status) => ({
        status,
        label: STATUS_LABEL[status],
        tasks: sorted.filter((t) => t.status === status),
      })),
    [sorted],
  );

  // 概览统计
  const scope = useMemo(
    () => top.filter((t) => (!projectId || t.projectId === projectId) && (!tagId || t.tagIds.includes(tagId))),
    [top, projectId, tagId],
  );
  const openCount = scope.filter((t) => t.status !== 'done').length;
  const overdueCount = scope.filter((t) => t.status !== 'done' && !!t.dueDate && t.dueDate < today).length;
  const doneThisWeek = scope.filter(
    (t) => t.status === 'done' && t.completedAt && toDateStr(new Date(t.completedAt)) >= weekStart,
  ).length;
  const doneVisible = sorted.filter((t) => t.status === 'done');

  const toggleCollapse = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const onDrop = (taskId: string, groupKey: string, index: number) => {
    const group = groups.find((g) => g.key === groupKey);
    if (!group) return;
    if (groupBy === 'status') {
      void reorderTasks(buildReorderItems(group.tasks, taskId, index, groupKey as TaskStatus));
      return;
    }
    const from = groups.find((g) => g.tasks.some((t) => t.id === taskId));
    if (groupBy === 'none' || from?.key === groupKey) {
      void reorderTasks(buildReorderItems(group.tasks, taskId, index));
    }
  };

  const filtersActive =
    statusFilter !== 'open' || priorityFilter !== 'all' || dateFilter !== 'all' || query.trim() !== '';
  const resetFilters = () => {
    setStatusFilter('open');
    setPriorityFilter('all');
    setDateFilter('all');
    setQuery('');
  };

  const clearDone = async () => {
    if (doneVisible.length === 0) return;
    const ok = await confirm({
      title: `把 ${doneVisible.length} 个已完成任务移到回收站？`,
      message: '可以在回收站中恢复。',
      confirmLabel: '移到回收站',
    });
    if (ok) await deleteTasks(doneVisible.map((t) => t.id));
  };

  const quickDefaults: Record<string, unknown> = {};
  if (projectId) quickDefaults.projectId = projectId;
  if (tagId && tag) quickDefaults.tagIds = [tag.id];
  if (dateFilter === 'today') {
    quickDefaults.scheduledDate = today;
    quickDefaults.dueDate = today;
  }

  return (
    <div className="view tasks-view">
      <header className="view-head">
        <div className="view-head-main">
          <p className="view-subtitle">
            {openCount} 个未完成
            {overdueCount > 0 && <> · <span className="text-danger">{overdueCount} 个逾期</span></>}
            {doneThisWeek > 0 && <> · 本周完成 {doneThisWeek}</>}
          </p>
        </div>
        <div className="view-head-actions">
          {project && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openProjectModal(project)}>
              <Pencil size={14} />
              编辑项目
            </button>
          )}
          {(projectId || tagId) && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('tasks')}>
              <X size={14} />
              清除筛选
            </button>
          )}
          {doneVisible.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void clearDone()}>
              <Trash size={14} />
              清除已完成（{doneVisible.length}）
            </button>
          )}
        </div>
      </header>

      {project && scope.length > 0 && (
        <div className="progress" aria-label="项目进度">
          <div className="progress-bar" style={{ width: `${Math.round(((scope.length - openCount) / scope.length) * 100)}%`, background: project.color }} />
        </div>
      )}

      <div className="toolbar">
        <Segmented<'list' | 'board'>
          value={layout}
          onChange={setLayout}
          options={[
            { value: 'list', label: '列表', icon: <LayoutList size={15} /> },
            { value: 'board', label: '看板', icon: <Columns3 size={15} /> },
          ]}
        />
        {layout === 'list' && (
          <FilterSelect<StatusFilter>
            label="状态"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'open', label: '未完成' },
              { value: 'all', label: '全部' },
              { value: 'done', label: '已完成' },
            ]}
          />
        )}
        <FilterSelect<string>
          label="优先级"
          value={String(priorityFilter)}
          onChange={(value) => setPriorityFilter(value === 'all' ? 'all' : (Number(value) as Priority))}
          options={[
            { value: 'all', label: '全部' },
            { value: '3', label: '高' },
            { value: '2', label: '中' },
            { value: '1', label: '低' },
            { value: '0', label: '无' },
          ]}
        />
        <FilterSelect<DateFilter>
          label="日期"
          value={dateFilter}
          onChange={setDateFilter}
          options={[
            { value: 'all', label: '全部' },
            { value: 'today', label: '今天与逾期' },
            { value: 'week', label: '本周' },
            { value: 'overdue', label: '已逾期' },
            { value: 'nodate', label: '没有日期' },
          ]}
        />
        {layout === 'list' && (
          <>
            <FilterSelect<GroupBy>
              label="分组"
              value={groupBy}
              onChange={setGroupBy}
              options={[
                { value: 'status', label: '状态' },
                { value: 'priority', label: '优先级' },
                { value: 'project', label: '项目' },
                { value: 'date', label: '日期' },
                { value: 'none', label: '不分组' },
              ]}
            />
            <FilterSelect<SortBy>
              label="排序"
              value={sortByKey}
              onChange={setSortByKey}
              options={[
                { value: 'manual', label: '自定义（可拖动）' },
                { value: 'priority', label: '优先级' },
                { value: 'due', label: '日期' },
                { value: 'created', label: '创建时间' },
                { value: 'title', label: '标题' },
              ]}
            />
          </>
        )}
        <div className="toolbar-search">
          <Search size={14} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="筛选任务…" aria-label="筛选任务" />
          {query && (
            <button type="button" className="icon-btn icon-btn-sm" aria-label="清除搜索" onClick={() => setQuery('')}>
              <X size={12} />
            </button>
          )}
        </div>
        {filtersActive && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>
            重置筛选
          </button>
        )}
      </div>

      <QuickAdd
        defaults={quickDefaults}
        placeholder={project ? `在「${project.name}」中添加任务` : '添加任务，回车保存'}
      />

      {layout === 'list' ? (
        <TaskList
          groups={groups}
          sortable={sortByKey === 'manual'}
          onDrop={onDrop}
          selectedId={selectedId}
          collapsed={collapsed}
          onToggleCollapse={toggleCollapse}
          showProject={!projectId}
          emptyState={
            <EmptyState
              icon={<LayoutList size={28} />}
              title={filtersActive ? '没有符合条件的任务' : '还没有任务'}
              description={
                filtersActive ? '试试放宽筛选条件，或直接新建一个任务。' : '在上方输入框写下第一件事，回车即可创建。'
              }
              action={
                filtersActive ? (
                  <button type="button" className="btn" onClick={resetFilters}>
                    重置筛选
                  </button>
                ) : undefined
              }
            />
          }
        />
      ) : (
        <Kanban columns={columns} selectedId={selectedId} />
      )}

      {layout === 'list' && sortByKey !== 'manual' && sorted.length > 1 && (
        <p className="view-footnote">当前按「{sortByKey === 'priority' ? '优先级' : sortByKey === 'due' ? '日期' : sortByKey === 'created' ? '创建时间' : '标题'}」排序，切换到自定义排序后可以拖动调整顺序。</p>
      )}
      {layout === 'list' && sortByKey === 'manual' && sorted.length > 1 && groupBy !== 'status' && groupBy !== 'none' && (
        <p className="view-footnote">提示：在同一个分组内可以拖动调整顺序。</p>
      )}
    </div>
  );
}
