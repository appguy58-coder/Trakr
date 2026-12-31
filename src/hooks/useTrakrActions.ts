import { useCallback } from 'react';
import type { TrakrSnapshot } from '../domain/types';
import { pickNextActionByTime } from '../domain/nextAction';
import {
  restoreInboxItemMut,
  restoreMilestoneMut,
  restoreTaskMut,
  setPreferenceMut,
  updateTaskMut,
} from '../data/mutations';
import type { Route } from '../navigation/routes';

type CommitMutFn = (
  mutate: (
    latest: TrakrSnapshot
  ) => TrakrSnapshot | { snapshot: TrakrSnapshot; message?: string },
  defaultMessage?: string
) => Promise<boolean>;

type CommitMutWithResultFn = <T>(
  mutate: (latest: TrakrSnapshot) => { snapshot: TrakrSnapshot; value: T; message?: string },
  defaultMessage?: string
) => Promise<{ ok: boolean; value?: T; error?: Error }>;

export function useTrakrActions(
  commitMut: CommitMutFn,
  commitMutWithResult: CommitMutWithResultFn,
  setRootRoute: (route: Route) => void
) {
  const markOnboardingSeen = useCallback(
    async (target: Route) => {
      await commitMut((latest) => setPreferenceMut(latest, 'onboarding_seen', 'true'), '');
      setRootRoute(target);
    },
    [commitMut, setRootRoute]
  );

  const handleToggleTaskDone = useCallback(
    async (task: { id: string; status: string }) => {
      await commitMut((latest) => {
        const current = latest.tasks.find((t) => t.id === task.id && t.deleted_at === null);
        if (!current) return latest;
        const nextStatus = current.status === 'completed' ? 'todo' : 'completed';
        const res = updateTaskMut(latest, current.id, { status: nextStatus as never });
        const autoNext =
          res.nextActionClearedProjectIds.length > 0
            ? pickNextActionByTime(
                res.nextActionClearedProjectIds[0],
                res.snapshot.tasks,
                res.snapshot.milestones
              )
            : null;
        const msg =
          nextStatus === 'completed'
            ? res.nextActionClearedProjectIds.length > 0
              ? autoNext
                ? `Next: ${autoNext.task.title}`
                : 'Saved · pick a new next action'
              : 'Saved'
            : res.returnedMilestoneNames.length > 0
              ? `Saved · ${res.returnedMilestoneNames[0]} is In progress`
              : 'Saved';
        return { snapshot: res.snapshot, message: msg };
      });
    },
    [commitMut]
  );

  const formatTaskSaveMessage = useCallback(
    (res: ReturnType<typeof updateTaskMut>) => {
      const autoNext =
        res.nextActionClearedProjectIds.length > 0
          ? pickNextActionByTime(
              res.nextActionClearedProjectIds[0],
              res.snapshot.tasks,
              res.snapshot.milestones
            )
          : null;
      if (res.returnedMilestoneNames.length > 0) {
        return `Saved · ${res.returnedMilestoneNames[0]} returned to In progress`;
      }
      if (res.nextActionClearedProjectIds.length > 0) {
        return autoNext ? `Next: ${autoNext.task.title}` : 'Saved · pick a new next action';
      }
      return 'Saved';
    },
    []
  );

  const handleRestoreTask = useCallback(
    async (taskId: string) => {
      try {
        const res = await commitMutWithResult((latest) => {
          const out = restoreTaskMut(latest, taskId);
          const message = out.detachedFromMilestoneName
            ? `Task restored to project tasks (${out.detachedFromMilestoneName} was removed)`
            : out.returnedMilestoneNames.length > 0
              ? `Task restored · ${out.returnedMilestoneNames[0]} is In progress`
              : 'Task restored';
          return { snapshot: out.snapshot, value: undefined, message };
        }, 'Task restored');
        return res.ok ? { ok: true } : { ok: false, error: res.error?.message };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Task could not be restored.',
        };
      }
    },
    [commitMutWithResult]
  );

  const handleRestoreMilestone = useCallback(
    async (milestoneId: string) => {
      try {
        const res = await commitMutWithResult((latest) => {
          const out = restoreMilestoneMut(latest, milestoneId);
          return { snapshot: out.snapshot, value: undefined, message: 'Milestone restored' };
        }, 'Milestone restored');
        return res.ok ? { ok: true } : { ok: false, error: res.error?.message };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Milestone could not be restored.',
        };
      }
    },
    [commitMutWithResult]
  );

  const handleRestoreInboxItem = useCallback(
    async (itemId: string) => {
      try {
        const res = await commitMutWithResult((latest) => {
          const out = restoreInboxItemMut(latest, itemId);
          return { snapshot: out.snapshot, value: undefined, message: 'Inbox item restored' };
        }, 'Inbox item restored');
        return res.ok ? { ok: true } : { ok: false, error: res.error?.message };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Inbox item could not be restored.',
        };
      }
    },
    [commitMutWithResult]
  );

  return {
    markOnboardingSeen,
    handleToggleTaskDone,
    formatTaskSaveMessage,
    handleRestoreTask,
    handleRestoreMilestone,
    handleRestoreInboxItem,
  };
}
