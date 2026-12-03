import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const signalKey = 'customer-messaging-api:agent-worker:wakeup';

export function createRedisWorkerSignal(connectionString: string) {
  const url = new URL(connectionString);
  if (
    !['redis:', 'rediss:'].includes(url.protocol) ||
    !url.hostname ||
    !/^\/(?:\d+)?$/.test(url.pathname || '/')
  ) {
    throw new Error('REDIS_URL must be a Redis URL with an optional database number');
  }

  const args = ['-h', url.hostname.replace(/^\[|\]$/g, ''), '-p', url.port || '6379'];
  if (url.pathname.length > 1) {
    args.push('-n', url.pathname.slice(1));
  }
  if (url.protocol === 'rediss:') {
    args.push('--tls');
  }
  if (url.username) {
    args.push('--user', decodeURIComponent(url.username));
  }

  const env = { ...process.env, REDISCLI_AUTH: url.password ? decodeURIComponent(url.password) : undefined };
  let notifying = false;

  return {
    notify() {
      if (notifying) {
        return;
      }

      notifying = true;
      // A single expiring wake-up is enough because the worker drains the database queue.
      const script = "if redis.call('LLEN', KEYS[1]) == 0 then redis.call('LPUSH', KEYS[1], '1'); redis.call('EXPIRE', KEYS[1], 10) end";
      void run('redis-cli', [...args, 'EVAL', script, '1', signalKey], { env, timeout: 1_500 })
        .catch(() => undefined)
        .finally(() => { notifying = false; });
    },

    async wait(abortSignal: AbortSignal) {
      const { stdout } = await run('redis-cli', [...args, '--raw', 'BLPOP', signalKey, '1'], {
        env,
        timeout: 2_500,
        signal: abortSignal,
      });
      if (stdout.trim() && stdout.trim() !== `${signalKey}\n1`) {
        throw new Error('Redis did not accept the worker wake-up request');
      }
    },
  };
}
