import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { config } from '../config.js';

export function createPubSub(redisUrl = config.redisUrl) {
  const localBus = new EventEmitter();
  localBus.setMaxListeners(0);

  if (!redisUrl) {
    return {
      mode: 'memory',
      async publish(channel, payload) {
        localBus.emit(channel, payload);
      },
      subscribe(channel, handler) {
        localBus.on(channel, handler);
        return () => localBus.off(channel, handler);
      },
      async close() {
        localBus.removeAllListeners();
      }
    };
  }

  const pub = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
  const sub = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
  const handlers = new Map();

  sub.on('message', (channel, message) => {
    const set = handlers.get(channel);
    if (!set) return;
    let parsed;
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    for (const fn of set) fn(parsed);
  });

  return {
    mode: 'redis',
    async publish(channel, payload) {
      await pub.publish(channel, JSON.stringify(payload));
    },
    subscribe(channel, handler) {
      if (!handlers.has(channel)) {
        handlers.set(channel, new Set());
        sub.subscribe(channel);
      }
      handlers.get(channel).add(handler);
      return () => {
        const set = handlers.get(channel);
        if (!set) return;
        set.delete(handler);
        if (set.size === 0) {
          handlers.delete(channel);
          sub.unsubscribe(channel);
        }
      };
    },
    async close() {
      await pub.quit();
      await sub.quit();
    }
  };
}
