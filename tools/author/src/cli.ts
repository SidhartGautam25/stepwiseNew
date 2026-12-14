import { Command } from 'commander';
import { runNewWorkshop } from './commands/new-workshop.js';
import { runAddLanguage } from './commands/add-language.js';
import { runNewChapter } from './commands/new-chapter.js';
import { runSyncContent } from './commands/sync-content.js';
import { runLint } from './commands/lint.js';
import { runSnapshot } from './commands/snapshot.js';
import { runCascade } from './commands/cascade.js';
import { runPush } from './commands/push.js';
import { runLogin, runWhoami, runEnvList, runEnvUse } from './commands/login.js';
import {
  runRemoteRegister,
  runRemoteSync,
  runRemoteStatus,
  runRemotePublish,
  runRemoteDeprecate,
} from './commands/remote.js';
import { runGithubInit } from './commands/github.js';
import { SUPPORTED_LANGUAGES } from './templates/languages.js';

const program = new Command();

program
  .name('handrail-author')
  .description('Authoring and multi-repo management CLI for workshops')
  .version('0.2.0');

program
  .command('new-workshop <slug>')
  .description('Scaffold a new multi-repo workshop workspace outside the application repo')
  .option('-d, --target-dir <dir>', 'Target directory to scaffold in')
  .option(
    '-l, --languages <langs>',
    `Comma-separated languages (${SUPPORTED_LANGUAGES.join(', ')})`,
    'go,python',
  )
  .option('--org <org>', 'GitHub organization/owner for remote repos', 'handrail-courses')
  .option('--access <type>', 'Workshop access policy (free or paid)', 'free')
  .option('--no-git', 'Skip automatic git initialization')
  .action((slug, options) => {
    runNewWorkshop(slug, options);
  });

program
  .command('add-language <lang>')
  .description('Add a new language repository to an existing workshop workspace')
  .option('--no-git', 'Skip automatic git initialization')
  .action((lang, options) => {
    runAddLanguage(lang, options);
  });

program
  .command('new-chapter <id>')
  .description('Create a new chapter across _curriculum and all language repositories')
  .option('--from <branch>', 'Base branch to fork from (defaults to previous chapter or main)')
  .option('--no-commit', 'Do not automatically commit scaffolded chapter files')
  .action((id, options) => {
    runNewChapter(id, options);
  });

program
  .command('sync-content')
  .description('Sync canonical _curriculum markdown & tests into every language repository')
  .option('--commit', 'Automatically commit synced curriculum changes on each branch')
  .action((options) => {
    runSyncContent(options);
  });

program
  .command('lint')
  .description('Lint workshop content integrity across workspace repos or a single repo')
  .option('-a, --all', 'Inspect all branch tips in the repository')
  .option('-l, --lang <lang>', 'Lint only a specific language repo inside the workspace')
  .action(async (options) => {
    await runLint(options);
  });

program
  .command('snapshot')
  .description('Parse workshop and compile local distribution artifacts (zips, test bundles, snapshot.json)')
  .option('-o, --output-dir <dir>', 'Artifacts output directory', '.artifacts')
  .action(async (options) => {
    await runSnapshot(options);
  });

program
  .command('cascade')
  .description('Sequentially merge each chapter branch forward into the next across language repos')
  .option('-l, --lang <lang>', 'Cascade only a specific language repo inside the workspace')
  .action((options) => {
    runCascade(options);
  });

program
  .command('push')
  .description('Push main and all chapter/* branches across workspace language repos')
  .option('-l, --lang <lang>', 'Push only a specific language repo inside the workspace')
  .option('-r, --remote <remote>', 'Git remote name', 'origin')
  .option('--dry-run', 'Preview push without updating remote refs')
  .action((options) => {
    runPush(options);
  });

program
  .command('login')
  .description('Authenticate CLI with the Handrail API Gateway')
  .option('--env <profile>', 'Environment profile name (e.g. dev, prod)', 'dev')
  .option('--api-url <url>', 'API Gateway base URL')
  .option('-e, --email <email>', 'Admin email')
  .option('-p, --password <password>', 'Admin password')
  .option('-t, --token <token>', 'Direct Bearer JWT token')
  .option('--org <org>', 'Default GitHub org/owner for new workshops')
  .action(async (options) => {
    await runLogin(options);
  });

program
  .command('whoami')
  .description('Show current authenticated CLI session and API target')
  .option('--env <profile>', 'Environment profile to inspect')
  .action(async (options) => {
    await runWhoami(options);
  });

const envCmd = program
  .command('env')
  .description('Manage dev/prod CLI environment profiles');

envCmd
  .command('list')
  .description('List configured CLI environment profiles')
  .action(() => {
    runEnvList();
  });

envCmd
  .command('use <profile>')
  .description('Switch active default CLI profile (e.g. dev or prod)')
  .action((profile) => {
    runEnvUse(profile);
  });

const remoteCmd = program
  .command('remote')
  .description('Manage workshop registration, ingest sync, and SemVer publishing on catalog-service');

remoteCmd
  .command('register')
  .description('Register workspace language repositories with catalog-service')
  .option('--env <profile>', 'Target CLI profile (dev or prod)')
  .option('--access <type>', 'Catalog access (public or private)')
  .option('--installation-id <id>', 'GitHub App installation ID')
  .option('--update', 'Update repo mappings if workshop is already registered')
  .option('-y, --yes', 'Skip interactive confirmation when targeting production')
  .action(async (options) => {
    await runRemoteRegister(options);
  });

remoteCmd
  .command('sync')
  .description('Trigger catalog ingest sync and poll until complete')
  .option('--env <profile>', 'Target CLI profile (dev or prod)')
  .option('-l, --lang <lang>', 'Sync only one language track')
  .option('-f, --force', 'Force re-ingest even when commit SHAs match')
  .option('--no-wait', 'Return immediately after enqueuing sync job')
  .option('--timeout-seconds <sec>', 'Polling timeout in seconds', '90')
  .action(async (options) => {
    await runRemoteSync({
      env: options.env,
      lang: options.lang,
      force: options.force,
      wait: options.wait,
      timeoutSeconds: Number(options.timeoutSeconds),
    });
  });

remoteCmd
  .command('status')
  .description('Inspect remote versions, lint status, and recent ingest runs')
  .option('--env <profile>', 'Target CLI profile (dev or prod)')
  .action(async (options) => {
    await runRemoteStatus(options);
  });

remoteCmd
  .command('publish <semver>')
  .description('Promote the current verified draft to an immutable SemVer release')
  .option('--env <profile>', 'Target CLI profile (dev or prod)')
  .option('-n, --notes <markdown>', 'Release notes markdown')
  .option('--version-id <id>', 'Explicit draft version ID')
  .option('-y, --yes', 'Skip interactive confirmation when targeting production')
  .action(async (semver, options) => {
    await runRemotePublish(semver, options);
  });

remoteCmd
  .command('deprecate <semver>')
  .description('Deprecate a published workshop version')
  .option('--env <profile>', 'Target CLI profile (dev or prod)')
  .option('-r, --reason <text>', 'Deprecation reason')
  .option('-y, --yes', 'Skip interactive confirmation when targeting production')
  .action(async (semver, options) => {
    await runRemoteDeprecate(semver, options);
  });

const githubCmd = program
  .command('github')
  .description('Provision GitHub repositories, remotes, and webhooks via gh CLI');

githubCmd
  .command('init')
  .description('Create GitHub repos for all workspace languages and attach remotes')
  .option('--public', 'Create public GitHub repositories (default: private)')
  .option('--push', 'Push main and chapter/* branches immediately after creating repos')
  .option('--webhook', 'Register catalog-service content-webhook on each repository')
  .option('--webhook-url <url>', 'Explicit webhook URL override')
  .option('--webhook-secret <secret>', 'Webhook secret for HMAC verification')
  .action((options) => {
    runGithubInit({
      private: !options.public,
      push: options.push,
      webhook: options.webhook,
      webhookUrl: options.webhookUrl,
      webhookSecret: options.webhookSecret,
    });
  });

program.parse(process.argv);
