const DEFAULT_REPOSITORY = 'Kitua2100/Vectra-XMD';
const REQUEST_TIMEOUT_MS = 8000;
const MAX_DESCRIPTION_LENGTH = 240;

function safeText(value, max = MAX_DESCRIPTION_LENGTH) {
  if (typeof value !== 'string' || !value.trim()) return 'Not provided';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

async function requestJson(fetchImpl, url) {
  const response = await fetchImpl(url, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Vectra-XMD' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response?.ok) {
    if (response?.status === 404) throw new Error('GitHub account or repository was not found.');
    if (response?.status === 403 || response?.status === 429) throw new Error('GitHub rate limit reached. Try again later.');
    throw new Error('GitHub could not complete the request.');
  }
  return response.json();
}

export function registerGitHubInformationCommands(router, {
  fetchImpl = globalThis.fetch,
  repository = process.env.VECTRA_GITHUB_REPOSITORY || DEFAULT_REPOSITORY
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required');
  if (!/^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(repository)) {
    throw new Error('Invalid Vectra repository configuration');
  }

  const showRepository = async ({ reply }) => {
    try {
      const data = await requestJson(fetchImpl, 'https://api.github.com/repos/' + repository);
      await reply(
        '*VECTRA-XMD REPOSITORY*\n' +
        '*Name:* ' + safeText(data.full_name || data.name, 120) + '\n' +
        '*Owner:* ' + safeText(data.owner?.login, 80) + '\n' +
        '*Stars:* ' + Number(data.stargazers_count || 0) + '\n' +
        '*Forks:* ' + Number(data.forks_count || 0) + '\n' +
        '*Open issues:* ' + Number(data.open_issues_count || 0) + '\n' +
        '*Description:* ' + safeText(data.description) + '\n' +
        '*URL:* ' + safeText(data.html_url, 200)
      );
    } catch (error) {
      await reply(error?.name === 'TimeoutError' || error?.name === 'AbortError'
        ? 'GitHub request timed out. Please try again.'
        : error?.message || 'Unable to retrieve repository information.');
    }
  };
  router.register('repoinfo', showRepository);
  router.register('sc', showRepository);
  router.register('script', showRepository);

  const githubProfile = async ({ args, reply }) => {
    const username = args.trim().split(/\s+/)[0] || '';
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(username)) {
      return reply('Usage: .githubstalk <GitHub username>');
    }
    try {
      const encoded = encodeURIComponent(username);
      const [user, repos] = await Promise.all([
        requestJson(fetchImpl, 'https://api.github.com/users/' + encoded),
        requestJson(fetchImpl, 'https://api.github.com/users/' + encoded + '/repos?per_page=5&sort=stargazers_count&direction=desc')
      ]);
      const topRepos = Array.isArray(repos) ? repos.slice(0, 5) : [];
      const repoLines = topRepos.map(repo =>
        '- ' + safeText(repo.name, 100) + ' — ⭐ ' + Number(repo.stargazers_count || 0) +
        '\n  ' + safeText(repo.html_url, 200)
      );
      const output = [
        '*GITHUB PROFILE*',
        '*Name:* ' + safeText(user.name, 100),
        '*Username:* @' + safeText(user.login, 39),
        '*Bio:* ' + safeText(user.bio),
        '*Location:* ' + safeText(user.location, 100),
        '*Public repositories:* ' + Number(user.public_repos || 0),
        '*Followers:* ' + Number(user.followers || 0),
        '*Following:* ' + Number(user.following || 0),
        '*Profile:* ' + safeText(user.html_url, 200),
        '',
        '*Top repositories:*',
        ...(repoLines.length ? repoLines : ['No public repositories found.'])
      ].join('\n');
      await reply(output.slice(0, 3500));
    } catch (error) {
      await reply(error?.name === 'TimeoutError' || error?.name === 'AbortError'
        ? 'GitHub request timed out. Please try again.'
        : error?.message || 'Unable to retrieve this GitHub profile.');
    }
  };
  router.register('githubstalk', githubProfile);
  router.register('ghstalk', githubProfile);

  return router;
}
