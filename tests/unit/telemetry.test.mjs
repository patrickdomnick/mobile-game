import assert from 'node:assert/strict';
import { test } from 'node:test';

const reporter = await import('../../src/errorReporter.ts');
const syncMod = await import('../../scripts/sync-feedback-to-github.mjs');

function captureFetch() {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response('{}', { status: 202 });
  };
  return { calls, fetchFn };
}

test('error reporter queues boot errors until configured, dedupes per session and caps at 5 reports', () => {
  const { calls, fetchFn } = captureFetch();
  reporter.resetErrorReporterForTests({ fetchFn, skipEnvironmentCheck: true });

  reporter.reportClientError('boot', new Error('WebGPU adapter unavailable'));
  assert.equal(calls.length, 0, 'nothing is sent before config.json tells us where the Worker is');

  reporter.configureErrorReporter({ apiBaseUrl: 'https://lb.example.test/', getScreen: () => 'playing' });
  assert.equal(calls.length, 1, 'queued boot error flushes on configure');
  assert.equal(calls[0].url, 'https://lb.example.test/api/client-error');
  assert.equal(calls[0].body.kind, 'boot');
  assert.equal(calls[0].body.message, 'Error: WebGPU adapter unavailable');
  assert.equal(calls[0].body.screen, 'boot', 'screen is captured when the error happens, not when it is sent');

  reporter.reportClientError('boot', new Error('WebGPU adapter unavailable'));
  assert.equal(calls.length, 1, 'same error twice in one session is sent once');

  reporter.reportClientError('gpu-validation', 'Invalid BindGroup');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.screen, 'playing');

  reporter.reportClientError('error', 'Script error.');
  reporter.reportClientError('error', 'ResizeObserver loop completed with undelivered notifications.');
  const ext = new Error('boom');
  ext.stack = 'Error: boom\n    at x (chrome-extension://abc/content.js:1:1)';
  reporter.reportClientError('error', ext);
  assert.equal(calls.length, 2, 'cross-origin, ResizeObserver and extension noise is ignored');

  for (let i = 0; i < 10; i++) reporter.reportClientError('rejection', `failure ${i}`);
  assert.equal(calls.length, 5, 'hard cap of 5 reports per session');
});

test('error reporter stays silent in mock leaderboard mode and on localhost', () => {
  const { calls, fetchFn } = captureFetch();
  reporter.resetErrorReporterForTests({ fetchFn, skipEnvironmentCheck: true });
  reporter.configureErrorReporter({ apiBaseUrl: '' });
  reporter.reportClientError('error', new Error('mock mode'));
  assert.equal(calls.length, 0);

  // Node has no `location`, which the environment check treats like local dev.
  reporter.resetErrorReporterForTests({ fetchFn });
  reporter.configureErrorReporter({ apiBaseUrl: 'https://lb.example.test' });
  reporter.reportClientError('error', new Error('local dev'));
  assert.equal(calls.length, 0);
});

test('crash issue payloads are sanitized and growth comments fire at 2x and +10', () => {
  const issue = syncMod.buildErrorIssuePayload({
    fingerprint: 'abc123',
    kind: 'gpu-device-lost',
    message: 'Device lost (unknown): ping @everyone <img src=x> ```',
    stack: 'at render (index.js)',
    count: 4,
    first_version: '4.0.1',
    last_version: '4.0.2',
    platform: 'ios-pwa',
    screen: 'playing',
    first_seen: Date.UTC(2026, 11, 4),
    last_seen: Date.UTC(2026, 11, 5),
  });
  assert.match(issue.title, /^💥 \[Crash\] Device lost/);
  assert.deepEqual(issue.labels, ['crash', 'bug']);
  assert.ok(issue.body.includes('WebGPU device lost'));
  assert.ok(issue.body.includes('`4.0.1` / `4.0.2`'));
  assert.equal((issue.body.match(/```/g) ?? []).length, 4, 'untrusted text cannot break out of its code fences');

  assert.equal(syncMod.shouldReportGrowth({ count: 9, reported_count: 1 }), false);
  assert.equal(syncMod.shouldReportGrowth({ count: 11, reported_count: 1 }), true);
  assert.equal(syncMod.shouldReportGrowth({ count: 150, reported_count: 100 }), false);
  assert.equal(syncMod.shouldReportGrowth({ count: 200, reported_count: 100 }), true);
  assert.match(syncMod.buildGrowthComment({ count: 200, reported_count: 100, last_version: '4.1.0' }), /\*\*200\*\*/);
});
