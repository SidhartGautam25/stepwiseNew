import { Command } from 'commander';
import { runNewWorkshop } from './commands/new-workshop.js';
import { runAddLanguage } from './commands/add-language.js';
import { runNewChapter } from './commands/new-chapter.js';
import { runSyncContent } from './commands/sync-content.js';
import { runLint } from './commands/lint.js';
import { runSnapshot } from './commands/snapshot.js';
import { runCascade } from './commands/cascade.js';
import { runPush } from './commands/push.js';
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

program.parse(process.argv);
