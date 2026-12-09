import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionCommandRouter } from '../src/plugins/SessionCommandRouter.js';
import { registerGitHubInformationCommands } from '../src/plugins/registerGitHubInformationCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};

function makeRouter(fetchImpl) {
  const router = new SessionCommandRouter({ authorize, prefix: '.' });
  registerGitHubInformationCommands(router, { fetchImpl, repository: 'Kitua2100/Vectra-XMD' });
  return router;
}

async function dispatch(router, text) {
  let output = '';
  await router.dispatch({
    principal: 'alice', sessionId: 'alice', text,
    reply: value => { output = value; }
  });
  return output;
}

test('repo command fetches configured repository information', async () => {
  const calls = [];
  const router = makeRouter(async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({
      full_name: 'Kitua2100/Vectra-XMD', owner: { login: 'Kitua2100' },
      stargazers_count: 12, forks_count: 3, open_issues_count: 2,
      description: 'A WhatsApp bot', html_url: 'https://github.com/Kitua2100/Vectra-XMD'
    }) };
  });
  const output = await dispatch(router, '.repoinfo');
  assert.match(output, /Kitua2100\/Vectra-XMD/);
  assert.match(output, /Stars:\* 12/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.headers['user-agent'], 'Vectra-XMD');
  assert.ok(calls[0].options.signal);
});

test('githubstalk validates usernames and formats profile plus repositories', async () => {
  const router = makeRouter(async url => ({
    ok: true,
    json: async () => url.includes('/repos?')
      ? [{ name: 'vectra', stargazers_count: 9, html_url: 'https://github.com/Kitua2100/Vectra-XMD' }]
      : { login: 'octocat', name: 'Octo Cat', bio: 'Developer', public_repos: 8, followers: 20, following: 4, html_url: 'https://github.com/octocat' }
  }));
  const invalid = await dispatch(router, '.githubstalk bad/name');
  assert.match(invalid, /Usage:/);
  const output = await dispatch(router, '.githubstalk octocat');
  assert.match(output, /@octocat/);
  assert.match(output, /vectra — ⭐ 9/);
});

test('GitHub commands handle not-found and rate-limit responses without throwing', async () => {
  const router = makeRouter(async () => ({ ok: false, status: 404 }));
  assert.match(await dispatch(router, '.repoinfo'), /not found/i);
  const limited = makeRouter(async () => ({ ok: false, status: 429 }));
  assert.match(await dispatch(limited, '.githubstalk octocat'), /rate limit/i);
});

test('GitHub commands are registered as hosted commands', () => {
  const router = makeRouter(async () => ({ ok: true, json: async () => ({}) }));
  const names = router.list('alice', 'alice').map(item => item.name);
  for (const name of ['repoinfo', 'sc', 'script', 'githubstalk', 'ghstalk']) assert.ok(names.includes(name));
});
