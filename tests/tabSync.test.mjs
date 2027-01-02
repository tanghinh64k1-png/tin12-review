import test from 'node:test';
import assert from 'node:assert/strict';
import { createTabSync } from '../src/js/tabSync.js';

class MockBroadcastChannel {
  static peers = new Map();

  constructor(name) {
    this.name = name;
    this.listeners = new Set();
    if (!MockBroadcastChannel.peers.has(name)) {
      MockBroadcastChannel.peers.set(name, new Set());
    }
    MockBroadcastChannel.peers.get(name).add(this);
  }

  addEventListener(type, fn) {
    if (type === 'message') this.listeners.add(fn);
  }

  removeEventListener(type, fn) {
    if (type === 'message') this.listeners.delete(fn);
  }

  postMessage(data) {
    const peers = MockBroadcastChannel.peers.get(this.name) || new Set();
    for (const peer of peers) {
      for (const fn of peer.listeners) {
        fn({ data });
      }
    }
  }

  close() {
    MockBroadcastChannel.peers.get(this.name)?.delete(this);
    this.listeners.clear();
  }
}

test('createTabSync broadcasts to remote tabs and ignores its own tabId', () => {
  const prev = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = MockBroadcastChannel;
  MockBroadcastChannel.peers.clear();

  const receivedA = [];
  const receivedB = [];
  const tabA = createTabSync((msg) => receivedA.push(msg));
  const tabB = createTabSync((msg) => receivedB.push(msg));

  tabA.broadcast('tasks');
  assert.equal(receivedA.length, 0);
  assert.equal(receivedB.length, 1);
  assert.equal(receivedB[0].scope, 'tasks');
  assert.equal(receivedB[0].tabId, tabA.tabId);

  tabB.broadcast('srs');
  assert.equal(receivedA.length, 1);
  assert.equal(receivedA[0].scope, 'srs');

  tabA.close();
  tabB.close();
  globalThis.BroadcastChannel = prev;
});
