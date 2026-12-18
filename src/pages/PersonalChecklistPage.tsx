import { useState, type FormEvent } from 'react';
import { formatTaskDeadline } from '../services/trackerService';
import type { TaskStats } from '../hooks/useTrackerData';
import type { Task } from '../types/database';

interface PersonalChecklistPageProps {
  tasks: Task[];
  taskStats: TaskStats;
  onAddTask: (title: string, deadline?: string | Date | null) => Promise<unknown>;
  onToggleTask: (taskId: string) => Promise<void>;
  onUpdateTaskDeadline: (taskId: string, deadline: string | Date | null) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
}

type ChecklistFilter = 'all' | 'pending' | 'completed';

export function PersonalChecklistPage({
  tasks,
  taskStats,
  onAddTask,
  onToggleTask,
  onUpdateTaskDeadline,
  onDeleteTask,
}: PersonalChecklistPageProps) {
  const [titleInput, setTitleInput] = useState('');
  const [deadlineInput, setDeadlineInput] = useState('');
  const [activeFilter, setActiveFilter] = useState<ChecklistFilter>('all');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingDeadlineValue, setEditingDeadlineValue] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isAllDone = taskStats.total > 0 && taskStats.completed === taskStats.total;
  const filteredTasks = tasks.filter((t) => {
    if (activeFilter === 'pending') return !t.is_completed;
    if (activeFilter === 'completed') return t.is_completed;
    return true;
  });

  const todayFormatted = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date());

  async function handleAddSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = titleInput.trim();
    if (!trimmed || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onAddTask(trimmed, deadlineInput.trim() || 'Today');
      setTitleInput('');
      setDeadlineInput('');
    } catch {
      // Error surfaced via AppShell error banner from useTrackerData.
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeadlineSave(taskId: string) {
    try {
      await onUpdateTaskDeadline(taskId, editingDeadlineValue.trim() || null);
      setEditingTaskId(null);
    } catch {
      // Error surfaced via AppShell error banner from useTrackerData.
    }
  }

  return (
    <main className="p-page-margin flex flex-col gap-gutter-xl">
      {/* 1. Page Header Bar */}
      <div className="flex flex-wrap items-end justify-between gap-gutter-lg">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg font-bold uppercase text-brutal-ink">
            Personal Checklist
          </h1>
          <p className="font-mono text-mono-sm text-brutal-muted">{todayFormatted}</p>
        </div>

        <div className="flex flex-col gap-gutter-sm w-60">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md font-semibold text-brutal-muted">
              Progress
            </span>
            <span
              className={`font-mono text-mono-sm font-bold tabular-nums ${
                isAllDone ? 'text-brutal-green' : 'text-brutal-blue'
              }`}
            >
              {taskStats.completed} / {taskStats.total} completed
            </span>
          </div>
          <div className="w-full h-2.5 bg-brutal-surface border-2 border-brutal-ink rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${isAllDone ? 'bg-brutal-green' : 'bg-brutal-blue'}`}
              style={{ width: `${taskStats.completionPercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* 2. Add Task Bar (Top Card) */}
      <section aria-label="Add Task" className="brutal-card rounded-md p-gutter-lg">
        <form
          onSubmit={(e) => void handleAddSubmit(e)}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-gutter-md"
        >
          <input
            type="text"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="Add a daily task..."
            aria-label="Add a daily task"
            className="flex-1 min-w-0 px-gutter-md py-gutter-sm brutal-input rounded-md text-body-sm placeholder:text-brutal-muted focus:outline-none focus:ring-2 focus:ring-brutal-accent"
          />
          <input
            type="text"
            value={deadlineInput}
            onChange={(e) => setDeadlineInput(e.target.value)}
            placeholder="Set deadline (e.g. Today, 9:00 PM)"
            aria-label="Set deadline"
            className="w-full sm:w-56 px-gutter-md py-gutter-sm brutal-input rounded-md font-mono text-mono-sm placeholder:text-brutal-muted focus:outline-none focus:ring-2 focus:ring-brutal-accent"
          />
          <button
            type="submit"
            disabled={isSubmitting}
            className="shrink-0 inline-flex items-center justify-center px-gutter-lg py-gutter-sm bg-brutal-accent text-white rounded-md brutal-btn font-mono text-mono-sm font-semibold uppercase disabled:opacity-50"
          >
            <span>+ Add Task</span>
          </button>
        </form>
      </section>

      {/* 3. Task List Card (Main Content) */}
      <section
        aria-label="Task List"
        className="brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-lg"
      >
        {/* Filter Tabs (Top of Card) */}
        <div
          className="flex items-center gap-gutter-xl border-b-2 border-brutal-ink pb-gutter-md"
          role="tablist"
          aria-label="Filter tasks"
        >
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'pending', label: 'Pending' },
              { key: 'completed', label: 'Completed' },
            ] as const
          ).map((tab) => {
            const isSelected = activeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveFilter(tab.key)}
                className={`font-mono text-mono-sm font-bold border-b-2 pb-gutter-xs transition-colors duration-state-change ${
                  isSelected
                    ? 'text-brutal-accent border-brutal-accent'
                    : 'text-brutal-muted hover:text-brutal-ink border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Task Rows (Vertical Stack) or Empty State */}
        {filteredTasks.length === 0 ? (
          <div className="py-section text-center">
            <span className="font-body text-body-md text-brutal-muted">
              No tasks added yet
            </span>
          </div>
        ) : (
          <ul className="flex flex-col gap-gutter-sm w-full">
            {filteredTasks.map((task) => {
              const dl = formatTaskDeadline(task.deadline);
              const isEditing = editingTaskId === task.id;
              const deadlineBtnClass =
                dl.status === 'overdue' && !task.is_completed
                  ? 'font-mono text-mono-sm font-semibold px-gutter-sm py-gutter-xs rounded bg-brutal-accent text-white border border-brutal-ink tabular-nums'
                  : dl.status === 'today' && !task.is_completed
                    ? 'font-mono text-mono-sm font-semibold text-brutal-blue tabular-nums hover:underline'
                    : 'font-mono text-mono-sm text-brutal-muted tabular-nums hover:text-brutal-ink';

              return (
                <li
                  key={task.id}
                  className={`flex items-center justify-between gap-gutter-lg px-gutter-lg py-gutter-md border-2 rounded-md transition-colors duration-state-change ${
                    task.is_completed
                      ? 'bg-brutal-bg border-brutal-green'
                      : 'bg-brutal-surface border-brutal-ink hover:bg-brutal-bg'
                  }`}
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <button
                      type="button"
                      onClick={() => void onToggleTask(task.id)}
                      aria-label={
                        task.is_completed ? 'Mark task as incomplete' : 'Mark task as complete'
                      }
                      className={`shrink-0 inline-flex items-center justify-center ${
                        task.is_completed
                          ? 'text-brutal-green'
                          : 'text-brutal-muted hover:text-brutal-ink'
                      }`}
                    >
                      <span
                        className="material-symbols-outlined icon-lg"
                        style={
                          task.is_completed ? { fontVariationSettings: "'FILL' 1" } : undefined
                        }
                        aria-hidden="true"
                      >
                        {task.is_completed ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </button>
                    <span
                      className={`font-body text-body-md ${
                        task.is_completed
                          ? 'text-brutal-muted line-through'
                          : 'text-brutal-ink font-medium'
                      }`}
                    >
                      {task.title}
                    </span>
                  </div>

                  <div className="flex items-center gap-gutter-md shrink-0">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleDeadlineSave(task.id);
                        }}
                        className="flex items-center gap-gutter-xs"
                      >
                        <input
                          type="text"
                          value={editingDeadlineValue}
                          onChange={(e) => setEditingDeadlineValue(e.target.value)}
                          placeholder="Today, 9:00 PM"
                          aria-label="Edit deadline"
                          autoFocus
                          className="w-40 px-gutter-sm py-gutter-xs brutal-input rounded font-mono text-mono-sm focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="px-gutter-sm py-gutter-xs bg-brutal-accent text-white border border-brutal-ink rounded font-mono text-mono-sm font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTaskId(null)}
                          className="px-gutter-sm py-gutter-xs bg-brutal-surface border border-brutal-ink text-brutal-ink rounded font-mono text-mono-sm"
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTaskId(task.id);
                          setEditingDeadlineValue(
                            dl.label === 'No deadline'
                              ? ''
                              : dl.label.replace(/^Overdue\s*·\s*/i, ''),
                          );
                        }}
                        title="Click to edit deadline"
                        className={deadlineBtnClass}
                      >
                        {dl.label}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void onDeleteTask(task.id)}
                      aria-label="Delete task"
                      className="inline-flex items-center justify-center text-brutal-muted hover:text-brutal-accent"
                    >
                      <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
