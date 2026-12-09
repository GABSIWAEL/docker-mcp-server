import assert from 'node:assert/strict';
import test from 'node:test';
import { DockerClient, isValidContainerReference, limits, type DockerRunOptions, type DockerRunner } from '../src/docker.js';

const validId = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

test('container reference validation accepts safe IDs and names only', () => {
  assert.equal(isValidContainerReference(validId), true);
  assert.equal(isValidContainerReference('web.api_1-2'), true);
  for (const invalid of ['', 'short id', '-bad', '--help', 'name;whoami', '../container', 'a'.repeat(129)]) {
    assert.equal(isValidContainerReference(invalid), false, invalid);
  }
});

test('listContainers calls only the fixed read-only command and returns allowlisted fields', async () => {
  let captured: { args: readonly string[]; options: DockerRunOptions } | undefined;
  const runner: DockerRunner = async (args, options) => {
    captured = { args, options };
    return {
      stdout: `${validId}\tapi\tacme/api:1\tUp 2 minutes\trunning\n${'bad-id'}\tmalformed\timage\tUp\trunning\n`,
      stderr: '',
    };
  };
  const result = await new DockerClient(runner).listContainers();
  assert.deepEqual(result, {
    containers: [{ id: validId, name: 'api', image: 'acme/api:1', status: 'Up 2 minutes', state: 'running' }],
    truncated: false,
  });
  assert.deepEqual(captured?.args.slice(0, 3), ['ps', '--all', '--no-trunc']);
  assert.equal(captured?.args[3], '--format');
  assert.equal(captured?.options.timeout, 10_000);
  assert.ok(captured?.options.maxBuffer <= 1_048_576);
});

test('listContainers caps the returned number of summaries', async () => {
  const rows = Array.from({ length: limits.maxContainers + 1 }, (_, index) =>
    `${validId}\tcontainer${index}\timage\tUp\trunning`,
  ).join('\n');
  const client = new DockerClient(async () => ({ stdout: rows, stderr: '' }));
  const result = await client.listContainers();
  assert.equal(result.containers.length, limits.maxContainers);
  assert.equal(result.truncated, true);
});

test('getRecentLogs validates arguments and invokes only docker logs with bounded output', async () => {
  let captured: { args: readonly string[]; options: DockerRunOptions } | undefined;
  const client = new DockerClient(async (args, options) => {
    captured = { args, options };
    return { stdout: 'stdout line', stderr: 'stderr line' };
  });
  const logs = await client.getRecentLogs('api', 25);
  assert.deepEqual(captured?.args, ['logs', '--tail', '25', '--timestamps', 'api']);
  assert.equal(captured?.options.timeout, 10_000);
  assert.equal(captured?.options.maxBuffer, limits.maxLogBytes);
  assert.equal(logs.logs, 'stdout line\nstderr line');
  await assert.rejects(() => client.getRecentLogs('--help'), /valid Docker container/);
  await assert.rejects(() => client.getRecentLogs('api', 0), /Tail must be/);
  await assert.rejects(() => client.getRecentLogs('api', limits.maxTailLines + 1), /Tail must be/);
});

test('getRecentLogs bounds combined UTF-8 output', async () => {
  const client = new DockerClient(async () => ({ stdout: 'x'.repeat(limits.maxLogBytes), stderr: 'y' }));
  const result = await client.getRecentLogs(validId);
  assert.equal(Buffer.byteLength(result.logs, 'utf8'), limits.maxLogBytes);
  assert.equal(result.truncated, true);

  const unicodeClient = new DockerClient(async () => ({ stdout: 'a'.repeat(limits.maxLogBytes - 1) + '😀', stderr: '' }));
  const unicodeResult = await unicodeClient.getRecentLogs(validId);
  assert.ok(Buffer.byteLength(unicodeResult.logs, 'utf8') <= limits.maxLogBytes);
  assert.equal(unicodeResult.truncated, true);
});
