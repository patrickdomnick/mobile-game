#!/usr/bin/env node
/**
 * Pearl Loom — Daily Cloudflare D1 Feedback -> GitHub Issues Sync
 *
 * Queries `feedback_reports` where `status = 'pending'`, creates sanitized GitHub Issues,
 * and marks synced rows in D1 (`status = 'synced'`, `github_issue_number`, `github_issue_url`).
 * Then syncs deduplicated crash telemetry from `client_errors`: one Issue per new fingerprint, plus a
 * comment on that Issue when the occurrence count has grown a lot since the last sync.
 * Exits cleanly with 0 D1 writes when there are no pending reports.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CATEGORY_META = {
  bug: { label: 'bug', heading: 'Bug Report', icon: '🐞' },
  idea: { label: 'enhancement', heading: 'Feature Idea', icon: '💡' },
  feedback: { label: 'player-feedback', heading: 'Player Feedback', icon: '💬' },
};

/**
 * Neutralizes markdown injection, raw HTML tags, triple-backtick breakouts,
 * and accidental GitHub `@mentions` in untrusted player-submitted text.
 */
export function sanitizeMarkdown(raw) {
  return String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/```/g, '\\`\\`\\`')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/(^|[\s([{"'])@([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38}))/g, '$1`@$2`')
    .trim();
}

/** Builds a clean GitHub Issue `{ title, body, labels }` payload from a D1 `feedback_reports` row. */
export function buildIssuePayload(row) {
  const cat = CATEGORY_META[row?.category] ?? CATEGORY_META.feedback;
  const rawMessage = String(row?.message ?? '').trim();
  const singleLine = rawMessage.replace(/\s+/g, ' ').trim();
  const snippet = singleLine.length > 68 ? `${singleLine.slice(0, 65)}…` : singleLine || 'Untitled report';
  const title = `${cat.icon} [${cat.heading}] ${sanitizeMarkdown(snippet).replace(/`/g, '')}`;

  let diagObj = {};
  try {
    if (typeof row?.diagnostics_json === 'string' && row.diagnostics_json.trim()) {
      const parsed = JSON.parse(row.diagnostics_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        diagObj = parsed;
      }
    }
  } catch {
    diagObj = {};
  }

  const submittedAt =
    typeof row?.created_at === 'number' && Number.isFinite(row.created_at)
      ? new Date(row.created_at).toISOString()
      : 'unknown';

  const metaRows = [
    ['Report ID', `\`${sanitizeMarkdown(row?.id ?? 'unknown')}\``],
    ['Category', `\`${sanitizeMarkdown(row?.category ?? 'feedback')}\``],
    ['Player', sanitizeMarkdown(row?.display_name || 'Anonymous') || 'Anonymous'],
    ['App Version', `\`${sanitizeMarkdown(row?.app_version || String(diagObj.appVersion ?? 'unknown'))}\``],
    ['Platform', `\`${sanitizeMarkdown(row?.platform || 'web')}\``],
    ['Screen / Level', `\`${sanitizeMarkdown(row?.screen || 'unknown')}\` / \`${sanitizeMarkdown(row?.level_key || 'none')}\``],
    ['Submitted (UTC)', `\`${submittedAt}\``],
  ];

  const metaTable = [
    '| Field | Value |',
    '| :--- | :--- |',
    ...metaRows.map(([k, v]) => `| ${k} | ${v} |`),
  ].join('\n');

  const diagKeys = Object.keys(diagObj);
  const diagSection =
    diagKeys.length > 0
      ? `\n### Client Diagnostics\n\n\`\`\`json\n${JSON.stringify(diagObj, null, 2).replace(/```/g, '\\`\\`\\`')}\n\`\`\`\n`
      : '';

  const uaSection = row?.user_agent
    ? `\n<details>\n<summary>User-Agent</summary>\n\n\`${sanitizeMarkdown(row.user_agent)}\`\n\n</details>\n`
    : '';

  const body = [
    `### ${cat.icon} Player Message`,
    '',
    sanitizeMarkdown(rawMessage),
    '',
    '### Context',
    '',
    metaTable,
    diagSection + uaSection,
    '---',
    '_Automatically synced from Cloudflare D1 (`feedback_reports`)._',
  ].join('\n');

  const labels = Array.from(new Set(['player-feedback', cat.label]));
  return { title, body, labels };
}

const ERROR_KIND_LABELS = {
  error: 'JS exception',
  rejection: 'Unhandled promise rejection',
  'gpu-validation': 'WebGPU validation error',
  'gpu-device-lost': 'WebGPU device lost',
  boot: 'Boot failure',
  wasm: 'WASM stderr / panic',
  worker: 'Worker 500',
};

function isoOrUnknown(ms) {
  return typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : 'unknown';
}

/** Builds a GitHub Issue `{ title, body, labels }` payload from a D1 `client_errors` row. */
export function buildErrorIssuePayload(row) {
  const kindLabel = ERROR_KIND_LABELS[row?.kind] ?? String(row?.kind ?? 'error');
  const singleLine = String(row?.message ?? '').replace(/\s+/g, ' ').trim();
  const snippet = singleLine.length > 72 ? `${singleLine.slice(0, 69)}…` : singleLine || 'Unknown error';
  const title = `💥 [Crash] ${sanitizeMarkdown(snippet).replace(/`/g, '')}`;

  const metaRows = [
    ['Fingerprint', `\`${sanitizeMarkdown(row?.fingerprint ?? 'unknown')}\``],
    ['Kind', `${kindLabel} (\`${sanitizeMarkdown(row?.kind ?? 'error')}\`)`],
    ['Occurrences', `\`${Number(row?.count ?? 1)}\``],
    ['First / last version', `\`${sanitizeMarkdown(row?.first_version || 'unknown')}\` / \`${sanitizeMarkdown(row?.last_version || 'unknown')}\``],
    ['Platform / screen', `\`${sanitizeMarkdown(row?.platform || 'web')}\` / \`${sanitizeMarkdown(row?.screen || 'unknown')}\``],
    ['First seen (UTC)', `\`${isoOrUnknown(row?.first_seen)}\``],
    ['Last seen (UTC)', `\`${isoOrUnknown(row?.last_seen)}\``],
  ];

  const stack = String(row?.stack ?? '').trim();
  const stackSection = stack
    ? `\n### Stack\n\n\`\`\`text\n${stack.replace(/```/g, '\\`\\`\\`')}\n\`\`\`\n`
    : '';
  const uaSection = row?.user_agent
    ? `\n<details>\n<summary>User-Agent (latest)</summary>\n\n\`${sanitizeMarkdown(row.user_agent)}\`\n\n</details>\n`
    : '';

  const body = [
    '### 💥 Error',
    '',
    '```text',
    String(row?.message ?? '').replace(/```/g, '\\`\\`\\`'),
    '```',
    '',
    '### Context',
    '',
    '| Field | Value |',
    '| :--- | :--- |',
    ...metaRows.map(([k, v]) => `| ${k} | ${v} |`),
    stackSection + uaSection,
    '---',
    '_Automatically reported by client error telemetry (`client_errors` in Cloudflare D1). Repeats of this error are counted on this issue instead of opening new ones._',
  ].join('\n');

  return { title, body, labels: ['crash', 'bug'] };
}

/** True when a synced error has grown enough since its last report to be worth a comment (2x and at least +10). */
export function shouldReportGrowth(row) {
  const count = Number(row?.count ?? 0);
  const reported = Number(row?.reported_count ?? 0);
  return count >= Math.max(reported * 2, reported + 10);
}

/** Comment body for an already-filed error whose count grew. */
export function buildGrowthComment(row) {
  return [
    `📈 Seen **${Number(row?.count ?? 0)}** times now (was ${Number(row?.reported_count ?? 0)} at the last report).`,
    '',
    `Latest version: \`${sanitizeMarkdown(row?.last_version || 'unknown')}\` · last seen \`${isoOrUnknown(row?.last_seen)}\``,
  ].join('\n');
}

function discoverDatabaseId() {
  try {
    const toml = fs.readFileSync(path.join(ROOT, 'workers/leaderboard/wrangler.toml'), 'utf8');
    const m = toml.match(/database_id\s*=\s*"([^"]+)"/);
    return m ? m[1] : '';
  } catch {
    return '';
  }
}

async function queryD1(accountId, databaseId, token, sql, params = []) {
  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sql, params }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  const payload = await resp.json().catch(() => null);
  if (!resp.ok || !payload?.success) {
    const msg = payload?.errors?.[0]?.message ?? `HTTP ${resp.status}`;
    throw new Error(`D1 query failed: ${msg}`);
  }
  return payload.result?.[0]?.results ?? [];
}

async function createGitHubIssue(repo, ghToken, issuePayload) {
  const endpoint = `https://api.github.com/repos/${repo}/issues`;
  const headers = {
    Authorization: `Bearer ${ghToken}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'pearl-loom-feedback-sync',
  };

  let resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(issuePayload),
    signal: AbortSignal.timeout(15_000),
  });

  // Retry without labels if a label doesn't exist and token lacks label creation permission
  if (resp.status === 422) {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: issuePayload.title, body: issuePayload.body }),
      signal: AbortSignal.timeout(15_000),
    });
  }

  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.number || !data?.html_url) {
    throw new Error(`GitHub issue creation failed (${resp.status}): ${JSON.stringify(data)}`);
  }
  return { number: Number(data.number), url: String(data.html_url) };
}

async function commentOnGitHubIssue(repo, ghToken, issueNumber, body) {
  const resp = await fetch(`https://api.github.com/repos/${repo}/issues/${issueNumber}/comments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ghToken}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'pearl-loom-feedback-sync',
    },
    body: JSON.stringify({ body }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    throw new Error(`GitHub comment failed (${resp.status}) on #${issueNumber}`);
  }
}

async function syncClientErrors({ accountId, databaseId, cfToken, repo, ghToken, dryRun }) {
  let rows = [];
  try {
    rows = await queryD1(
      accountId,
      databaseId,
      cfToken,
      `SELECT fingerprint, kind, message, stack, first_version, last_version, platform, user_agent, screen,
              count, first_seen, last_seen, status, github_issue_number, reported_count
       FROM client_errors
       WHERE status = 'pending' OR (status = 'synced' AND count >= MAX(reported_count * 2, reported_count + 10))
       ORDER BY last_seen DESC
       LIMIT 25`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/no such table/i.test(msg)) {
      console.log('::notice::client_errors table not migrated yet — skipping crash sync.');
      return;
    }
    throw err;
  }

  if (rows.length === 0) {
    console.log('No new or growing client errors in D1 (0 writes).');
    return;
  }

  for (const row of rows) {
    if (row.status === 'pending') {
      const issuePayload = buildErrorIssuePayload(row);
      if (dryRun) {
        console.log(`[dry-run] Would open crash issue: ${issuePayload.title} (x${row.count})`);
        continue;
      }
      if (!ghToken) throw new Error('GITHUB_TOKEN is required to create GitHub issues.');
      const created = await createGitHubIssue(repo, ghToken, issuePayload);
      await queryD1(
        accountId,
        databaseId,
        cfToken,
        `UPDATE client_errors
         SET status = 'synced', github_issue_number = ?1, github_issue_url = ?2, reported_count = ?3, synced_at = ?4
         WHERE fingerprint = ?5`,
        [created.number, created.url, Number(row.count), Date.now(), row.fingerprint],
      );
      console.log(`Synced error ${row.fingerprint} -> Issue #${created.number} (${created.url})`);
    } else if (row.github_issue_number && shouldReportGrowth(row)) {
      if (dryRun) {
        console.log(`[dry-run] Would comment on #${row.github_issue_number}: ${row.reported_count} -> ${row.count}`);
        continue;
      }
      if (!ghToken) throw new Error('GITHUB_TOKEN is required to comment on GitHub issues.');
      await commentOnGitHubIssue(repo, ghToken, row.github_issue_number, buildGrowthComment(row));
      await queryD1(
        accountId,
        databaseId,
        cfToken,
        `UPDATE client_errors SET reported_count = ?1, synced_at = ?2 WHERE fingerprint = ?3`,
        [Number(row.count), Date.now(), row.fingerprint],
      );
      console.log(`Updated #${row.github_issue_number}: ${row.fingerprint} now x${row.count}`);
    }
  }
}

async function main() {
  const dryRun = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true';
  const accountId = String(process.env.CLOUDFLARE_ACCOUNT_ID ?? '').trim();
  const cfToken = String(process.env.CLOUDFLARE_API_TOKEN ?? '').trim();
  const databaseId = String(process.env.CLOUDFLARE_D1_DATABASE_ID || discoverDatabaseId()).trim();
  const repo = String(process.env.GITHUB_REPOSITORY || 'patrickdomnick/pearl-loom').trim();
  const ghToken = String(process.env.GITHUB_TOKEN ?? '').trim();

  if (!accountId || !cfToken || !databaseId) {
    console.log('::notice::Cloudflare D1 credentials not configured — skipping feedback sync.');
    return;
  }

  let pending = [];
  try {
    pending = await queryD1(
      accountId,
      databaseId,
      cfToken,
      `SELECT id, user_id, category, message, display_name, app_version, screen, level_key, platform, user_agent, diagnostics_json, created_at
       FROM feedback_reports
       WHERE status = 'pending'
       ORDER BY created_at ASC
       LIMIT 25`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/no such table/i.test(msg)) throw err;
    console.log('::notice::feedback_reports table not migrated yet — skipping feedback sync.');
  }

  if (pending.length === 0) {
    console.log('No pending feedback reports in D1 (0 writes).');
  } else {
    console.log(`Found ${pending.length} pending feedback report(s)${dryRun ? ' [DRY RUN]' : ''}.`);
  }

  for (const row of pending) {
    const issuePayload = buildIssuePayload(row);
    if (dryRun) {
      console.log(`[dry-run] Would open issue: ${issuePayload.title}`);
      continue;
    }
    if (!ghToken) {
      throw new Error('GITHUB_TOKEN is required to create GitHub issues.');
    }
    const created = await createGitHubIssue(repo, ghToken, issuePayload);
    await queryD1(
      accountId,
      databaseId,
      cfToken,
      `UPDATE feedback_reports
       SET status = 'synced', github_issue_number = ?1, github_issue_url = ?2, synced_at = ?3
       WHERE id = ?4`,
      [created.number, created.url, Date.now(), row.id],
    );
    console.log(`Synced report ${row.id} -> Issue #${created.number} (${created.url})`);
  }

  await syncClientErrors({ accountId, databaseId, cfToken, repo, ghToken, dryRun });
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.error(`[sync-feedback] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
