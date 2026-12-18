import test from 'node:test';
import assert from 'node:assert/strict';
import { makeStore, notificationAdded, notificationRemoved } from '../src/store/store.ts';

test('Redux stores isolate client state between requests and bound notification growth', () => {
  const first = makeStore(), second = makeStore();
  const action = notificationAdded('Saved', 'success');
  first.dispatch(action);
  assert.equal(second.getState().notifications.length, 0);
  first.dispatch(notificationAdded('Saved', 'success'));
  assert.equal(first.getState().notifications.length, 1);
  for (let i = 0; i < 20; i++) first.dispatch(notificationAdded('Event ' + i, 'info'));
  assert.equal(first.getState().notifications.length, 4);
  const last = first.getState().notifications.at(-1);
  first.dispatch(notificationRemoved(last.id));
  assert.equal(first.getState().notifications.some(item => item.id === last.id), false);
  assert.notEqual(first.getState().engineApi, second.getState().engineApi);
});
