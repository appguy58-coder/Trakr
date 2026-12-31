import assert from 'node:assert/strict';
import test from 'node:test';
import { AttentionRole } from '../domain/types';
import { getRouteKey, parseHashToRoute, routeToHash, type Route } from './routes';

test('routeToHash and parseHashToRoute round-trip every supported route including encoded IDs', () => {
  const routes: Route[] = [
    { name: 'welcome' },
    { name: 'home' },
    { name: 'projects' },
    { name: 'create_project', presetRole: undefined },
    { name: 'create_project', presetRole: AttentionRole.Main },
    { name: 'create_project', presetRole: AttentionRole.Secondary },
    { name: 'import_project' },
    { name: 'edit_project', projectId: 'proj/alpha 1' },
    { name: 'project_details', projectId: 'proj-42' },
    { name: 'milestones', projectId: 'proj-42' },
    { name: 'create_milestone', projectId: 'proj-42' },
    { name: 'edit_milestone', projectId: 'proj-42', milestoneId: 'ms 1/2' },
    { name: 'tasks', projectId: 'proj-42' },
    { name: 'create_task', projectId: 'proj-42', milestoneId: null },
    { name: 'create_task', projectId: 'proj-42', milestoneId: 'ms-9' },
    { name: 'edit_task', projectId: 'proj-42', taskId: 'task:7' },
    { name: 'capture' },
    { name: 'inbox' },
    { name: 'settings' },
  ];

  for (const route of routes) {
    const hash = routeToHash(route);
    const parsed = parseHashToRoute(hash);
    assert.deepEqual(parsed, route, `Round-trip failed for ${hash}`);
  }
});

test('parseHashToRoute safely ignores invalid roles, unknown paths, and malformed percent-encoding', () => {
  assert.deepEqual(parseHashToRoute('#/projects/new?role=invalid'), {
    name: 'create_project',
    presetRole: undefined,
  });
  assert.equal(parseHashToRoute(''), null);
  assert.equal(parseHashToRoute('#no-slash'), null);
  assert.equal(parseHashToRoute('#/unknown/path'), null);
  assert.equal(parseHashToRoute('#/projects/%E0%A4%A'), null);
});

test('getRouteKey distinguishes entity routes cleanly', () => {
  assert.notEqual(
    getRouteKey({ name: 'edit_task', projectId: 'p1', taskId: 't1' }),
    getRouteKey({ name: 'edit_task', projectId: 'p1', taskId: 't2' })
  );
  assert.equal(getRouteKey({ name: 'inbox' }), 'inbox');
});
