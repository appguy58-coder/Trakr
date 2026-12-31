import { AttentionRole } from '../domain/types';

export type Route =
  | { name: 'welcome' }
  | { name: 'home' }
  | { name: 'projects' }
  | { name: 'create_project'; presetRole?: AttentionRole }
  | { name: 'import_project' }
  | { name: 'edit_project'; projectId: string }
  | { name: 'project_details'; projectId: string }
  | { name: 'milestones'; projectId: string }
  | { name: 'create_milestone'; projectId: string }
  | { name: 'edit_milestone'; projectId: string; milestoneId: string }
  | { name: 'tasks'; projectId: string }
  | { name: 'create_task'; projectId: string; milestoneId?: string | null }
  | { name: 'edit_task'; projectId: string; taskId: string }
  | { name: 'capture' }
  | { name: 'inbox' }
  | { name: 'settings' };

export function routeToHash(route: Route): string {
  switch (route.name) {
    case 'welcome':
      return '#/welcome';
    case 'home':
      return '#/';
    case 'projects':
      return '#/projects';
    case 'create_project':
      return route.presetRole
        ? `#/projects/new?role=${encodeURIComponent(route.presetRole)}`
        : '#/projects/new';
    case 'import_project':
      return '#/projects/import';
    case 'edit_project':
      return `#/projects/${encodeURIComponent(route.projectId)}/edit`;
    case 'project_details':
      return `#/projects/${encodeURIComponent(route.projectId)}`;
    case 'milestones':
      return `#/projects/${encodeURIComponent(route.projectId)}/milestones`;
    case 'create_milestone':
      return `#/projects/${encodeURIComponent(route.projectId)}/milestones/new`;
    case 'edit_milestone':
      return `#/projects/${encodeURIComponent(route.projectId)}/milestones/${encodeURIComponent(route.milestoneId)}`;
    case 'tasks':
      return `#/projects/${encodeURIComponent(route.projectId)}/tasks`;
    case 'create_task':
      return route.milestoneId
        ? `#/projects/${encodeURIComponent(route.projectId)}/tasks/new?milestone=${encodeURIComponent(route.milestoneId)}`
        : `#/projects/${encodeURIComponent(route.projectId)}/tasks/new`;
    case 'edit_task':
      return `#/projects/${encodeURIComponent(route.projectId)}/tasks/${encodeURIComponent(route.taskId)}`;
    case 'capture':
      return '#/capture';
    case 'inbox':
      return '#/inbox';
    case 'settings':
      return '#/settings';
  }
}

export function parseHashToRoute(hash: string): Route | null {
  if (!hash || !hash.startsWith('#/')) return null;
  const raw = hash.slice(1); // starts with '/'
  const [pathPart, queryPart] = raw.split('?');
  let segments: string[];
  try {
    segments = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  const query = new URLSearchParams(queryPart ?? '');

  if (segments.length === 0) return { name: 'home' };
  if (segments[0] === 'welcome') return { name: 'welcome' };
  if (segments[0] === 'inbox') return { name: 'inbox' };
  if (segments[0] === 'capture') return { name: 'capture' };
  if (segments[0] === 'settings') return { name: 'settings' };
  if (segments[0] === 'projects') {
    if (segments.length === 1) return { name: 'projects' };
    if (segments[1] === 'new') {
      const role = query.get('role');
      const presetRole =
        role === AttentionRole.Main || role === AttentionRole.Secondary ? role : undefined;
      return { name: 'create_project', presetRole };
    }
    if (segments[1] === 'import') {
      return { name: 'import_project' };
    }
    const projectId = segments[1];
    if (segments.length === 2) return { name: 'project_details', projectId };
    if (segments[2] === 'edit') return { name: 'edit_project', projectId };
    if (segments[2] === 'milestones') {
      if (segments.length === 3) return { name: 'milestones', projectId };
      if (segments[3] === 'new') return { name: 'create_milestone', projectId };
      return { name: 'edit_milestone', projectId, milestoneId: segments[3] };
    }
    if (segments[2] === 'tasks') {
      if (segments.length === 3) return { name: 'tasks', projectId };
      if (segments[3] === 'new') {
        const milestoneId = query.get('milestone');
        return { name: 'create_task', projectId, milestoneId: milestoneId || null };
      }
      return { name: 'edit_task', projectId, taskId: segments[3] };
    }
  }
  return null;
}

export function getRouteKey(route: Route): string {
  switch (route.name) {
    case 'project_details':
    case 'edit_project':
    case 'milestones':
    case 'create_milestone':
    case 'tasks':
    case 'create_task':
      return `${route.name}:${route.projectId}`;
    case 'edit_milestone':
      return `${route.name}:${route.projectId}:${route.milestoneId}`;
    case 'edit_task':
      return `${route.name}:${route.projectId}:${route.taskId}`;
    default:
      return route.name;
  }
}
