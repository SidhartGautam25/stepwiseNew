import { Injectable, Logger } from '@nestjs/common';
import {
  buildWorkshopSnapshot,
  lintWorkshop,
  type WorkshopSnapshot,
} from '@app/content-core';
import { PrismaService } from '../prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { ContentSourceFactory } from '../content-source/content-source.factory.js';
import { PackagingService } from './packaging.service.js';
import type { IngestJob } from './ingest-job.interface.js';

@Injectable()
export class IngestService {
  private readonly logger = new Logger(IngestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly contentSourceFactory: ContentSourceFactory,
    private readonly packaging: PackagingService,
  ) {}

  async processJob(job: IngestJob): Promise<{ success: boolean; versionId?: string; error?: string }> {
    const { workshopSlug } = job;
    const workshop = await this.prisma.workshop.findUnique({
      where: { slug: workshopSlug },
      include: { languageRepos: true },
    });

    if (!workshop) {
      throw new Error(`Workshop with slug "${workshopSlug}" not registered`);
    }

    const langRepos: any[] = Array.isArray((workshop as any).languageRepos)
      ? [...(workshop as any).languageRepos]
      : [];

    // If workshop uses multi-repo mode and no single language/repo was targeted, sync all language repos (primary first)
    if (langRepos.length > 0 && !job.language && !job.repoFullName) {
      langRepos.sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
      let lastVersionId: string | undefined;
      const errors: string[] = [];

      for (const lr of langRepos) {
        const res = await this.processRepoIngest(workshop, {
          ...job,
          language: lr.language,
          repoFullName: lr.repoFullName,
          installationId: lr.installationId ?? job.installationId,
        }, lr);

        if (res.versionId) {
          lastVersionId = res.versionId;
        }
        if (!res.success && res.error) {
          errors.push(`[${lr.language}] ${res.error}`);
        }
      }

      if (errors.length > 0) {
        return { success: false, versionId: lastVersionId, error: errors.join('; ') };
      }
      return { success: true, versionId: lastVersionId };
    }

    const matchedLangRepo =
      langRepos.find(
        (lr) =>
          (job.repoFullName && lr.repoFullName === job.repoFullName) ||
          (job.language && lr.language === job.language),
      ) || (langRepos.length === 1 ? langRepos[0] : undefined);

    return this.processRepoIngest(workshop, job, matchedLangRepo);
  }

  private async processRepoIngest(
    workshop: any,
    job: IngestJob,
    matchedLangRepo?: any,
  ): Promise<{ success: boolean; versionId?: string; error?: string }> {
    const { workshopSlug, trigger, force } = job;
    const targetRepoFullName = matchedLangRepo?.repoFullName || job.repoFullName || workshop.repoFullName;
    const targetInstallationId = matchedLangRepo?.installationId ?? job.installationId ?? workshop.installationId;
    const targetLanguage: string | undefined = matchedLangRepo?.language || job.language;
    const isMultiRepo = Boolean(matchedLangRepo);

    if (!targetRepoFullName) {
      throw new Error(`Workshop "${workshopSlug}" has no repository configured`);
    }

    this.logger.log(
      `Starting ingest job for [${workshopSlug}]${targetLanguage ? ` (${targetLanguage})` : ''} (repo: ${targetRepoFullName}, trigger: ${trigger})`,
    );

    const ingestRun = await this.prisma.ingestRun.create({
      data: {
        workshopId: workshop.id,
        language: targetLanguage ?? null,
        repoFullName: targetRepoFullName,
        trigger: trigger as any,
        status: 'running',
      },
    });

    try {
      const source = this.contentSourceFactory.create(targetRepoFullName, targetInstallationId);

      // 1. Resolve branch tips
      const tips = await source.listBranchTips();
      const mainSha = tips.get('main');
      if (!mainSha) {
        throw new Error(`Repository ${targetRepoFullName} is missing "main" branch`);
      }

      await this.prisma.ingestRun.update({
        where: { id: ingestRun.id },
        data: { mainSha },
      });

      // 2. Idempotency check
      const existingDraft = await this.prisma.workshopVersion.findFirst({
        where: { workshopId: workshop.id, kind: 'draft' },
        include: { chapters: true, artifacts: true },
      });

      const isPrimaryTrack = !isMultiRepo || Boolean(matchedLangRepo?.isPrimary) || !existingDraft;

      if (existingDraft && !force) {
        if (isMultiRepo && !matchedLangRepo?.isPrimary) {
          const hasStarterArtifact = (existingDraft as any).artifacts?.some(
            (a: any) => a.kind === 'starter_zip' && a.language === targetLanguage,
          );
          if (matchedLangRepo?.lastMainSha === mainSha && hasStarterArtifact) {
            this.logger.log(
              `Language repo [${workshopSlug}/${targetLanguage}] already up to date at ${mainSha}. Reusing draft ${existingDraft.id}`,
            );
            await this.prisma.ingestRun.update({
              where: { id: ingestRun.id },
              data: {
                status: 'completed',
                logExcerpt: `Idempotent: ${targetLanguage} repo already matches mainSha ${mainSha}.`,
              },
            });
            return { success: true, versionId: existingDraft.id };
          }
        } else {
          const isMainIdentical = isMultiRepo
            ? matchedLangRepo?.lastMainSha === mainSha && existingDraft.mainSha === mainSha
            : existingDraft.mainSha === mainSha;
          const chaptersList = existingDraft.chapters || [];
          let areChaptersIdentical = true;

          for (const [branch, sha] of tips.entries()) {
            if (branch.startsWith('chapter/')) {
              const chMatch = chaptersList.find((c: any) => c.branch === branch);
              if (!chMatch || chMatch.commitSha !== sha) {
                areChaptersIdentical = false;
                break;
              }
            }
          }

          if (isMainIdentical && areChaptersIdentical && chaptersList.length > 0) {
            this.logger.log(
              `Draft for [${workshopSlug}] already up to date with branch tips. Reusing draft ${existingDraft.id}`,
            );
            await this.prisma.ingestRun.update({
              where: { id: ingestRun.id },
              data: {
                status: 'completed',
                logExcerpt: 'Idempotent: draft already matches current branch tips.',
              },
            });
            return { success: true, versionId: existingDraft.id };
          }
        }
      }

      // 3. Read main tree and chapter trees
      const mainTree = await source.readTree(mainSha);
      const chapterTrees = new Map<string, Map<string, Buffer>>();
      const chapterShas = new Map<string, string>();

      for (const [branch, sha] of tips.entries()) {
        if (branch.startsWith('chapter/')) {
          chapterShas.set(branch, sha);
          const chTree = await source.readTree(sha);
          chapterTrees.set(branch, chTree);
        }
      }

      // 4. Build snapshot and lint
      const snapshot: WorkshopSnapshot = buildWorkshopSnapshot({
        mainTree,
        chapterTrees,
        mainSha,
        chapterShas,
      });

      const lintReport = lintWorkshop({
        mainTree,
        chapterTrees,
        availableBranches: Array.from(tips.keys()),
      });
      const hasErrors = !lintReport.valid || lintReport.errorCount > 0;

      if (hasErrors) {
        const excerpt = JSON.stringify(lintReport.diagnostics, null, 2);
        this.logger.error(`Snapshot lint failed for [${workshopSlug}] with ${lintReport.errorCount} errors`);

        await this.prisma.$transaction(async (tx) => {
          let draft = await tx.workshopVersion.findFirst({
            where: { workshopId: workshop.id, kind: 'draft' },
          });

          if (!draft) {
            draft = await tx.workshopVersion.create({
              data: {
                workshopId: workshop.id,
                version: 'draft',
                kind: 'draft',
                mainSha,
                lintReportJson: lintReport as any,
              },
            });
          } else if (isPrimaryTrack) {
            await tx.workshopVersion.update({
              where: { id: draft.id },
              data: {
                mainSha,
                lintReportJson: lintReport as any,
              },
            });
          }

          await tx.ingestRun.update({
            where: { id: ingestRun.id },
            data: {
              status: 'failed',
              error: `Snapshot failed linting with ${lintReport.errorCount} error(s)`,
              logExcerpt: excerpt.slice(0, 4000),
            },
          });
        });

        return {
          success: false,
          error: `Lint errors found: ${lintReport.errorCount} error(s)`,
        };
      }

      // 5. Package and upload artifacts to S3
      const artifactDescriptors: Array<{
        kind: 'starter_zip' | 'test_bundle';
        language?: string;
        chapterKey?: string;
        storageKey: string;
        sha256: string;
        size: number;
      }> = [];

      const starterLanguages = isMultiRepo && targetLanguage
        ? [targetLanguage]
        : snapshot.workshop.languages;

      for (const lang of starterLanguages) {
        const starterZip = this.packaging.packageStarter(mainTree, lang);
        const storageKey = `workshops/${workshop.slug}/draft/starters/${lang}.zip`;
        const res = await this.storage.putObject(storageKey, starterZip, 'application/zip');
        artifactDescriptors.push({
          kind: 'starter_zip',
          language: lang,
          storageKey: res.key,
          sha256: res.sha256,
          size: res.size,
        });
      }

      if (isPrimaryTrack) {
        for (const chapter of snapshot.chapters) {
          const chTree = chapterTrees.get(chapter.branch);
          if (!chTree) {
            throw new Error(`Tree not found for branch ${chapter.branch}`);
          }
          const testTar = this.packaging.packageTestBundle(chTree, chapter);
          const storageKey = `workshops/${workshop.slug}/draft/chapters/${chapter.id}/tests.tar.gz`;
          const res = await this.storage.putObject(storageKey, testTar, 'application/gzip');
          artifactDescriptors.push({
            kind: 'test_bundle',
            chapterKey: chapter.id,
            storageKey: res.key,
            sha256: res.sha256,
            size: res.size,
          });
        }
      }

      // 6. Transactional Database update
      const versionId = await this.prisma.$transaction(async (tx) => {
        let draft = await tx.workshopVersion.findFirst({
          where: { workshopId: workshop.id, kind: 'draft' },
        });

        if (!draft) {
          draft = await tx.workshopVersion.create({
            data: {
              workshopId: workshop.id,
              version: 'draft',
              kind: 'draft',
              mainSha,
              lintReportJson: lintReport as any,
            },
          });
        } else if (isPrimaryTrack) {
          if (isMultiRepo && targetLanguage) {
            // Preserve sibling languages' starter_zip artifacts
            await tx.artifact.deleteMany({
              where: {
                versionId: draft.id,
                OR: [{ kind: 'test_bundle' }, { language: targetLanguage }, { language: null }],
              },
            });
          } else {
            await tx.artifact.deleteMany({ where: { versionId: draft.id } });
          }

          await tx.chapter.deleteMany({ where: { versionId: draft.id } });
          await tx.workshopOverview.deleteMany({ where: { versionId: draft.id } });

          await tx.workshopVersion.update({
            where: { id: draft.id },
            data: {
              mainSha,
              lintReportJson: lintReport as any,
            },
          });
        } else if (targetLanguage) {
          // Non-primary language track: replace only this language's starter_zip
          await tx.artifact.deleteMany({
            where: {
              versionId: draft.id,
              kind: 'starter_zip',
              language: targetLanguage,
            },
          });
        }

        const chapterIdMap = new Map<string, string>();

        if (isPrimaryTrack) {
          await tx.workshopOverview.create({
            data: {
              versionId: draft.id,
              sectionsJson: snapshot.overview as any,
            },
          });

          for (const ch of snapshot.chapters) {
            const manifest = {
              chapterId: ch.id,
              order: ch.order,
              steps: ch.steps.map((s) => ({
                stepKey: s.id,
                tests: s.tests.map((testId) => ({
                  id: testId,
                  description: ch.tests[testId]?.description || '',
                  hidden: Boolean(ch.tests[testId]?.hidden),
                })),
              })),
            };

            const createdChapter = await tx.chapter.create({
              data: {
                versionId: draft.id,
                orderNo: ch.order,
                chapterKey: ch.id,
                title: ch.title,
                summary: ch.summary,
                estMinutes: ch.estMinutes,
                branch: ch.branch,
                commitSha: ch.commitSha,
                manifestJson: manifest as any,
              },
            });
            chapterIdMap.set(ch.id, createdChapter.id);

            for (const level of ['beginner', 'intermediate', 'expert'] as const) {
              const introMd = ch.intro[level];
              if (introMd) {
                await tx.chapterIntro.create({
                  data: {
                    chapterId: createdChapter.id,
                    level,
                    md: introMd,
                  },
                });
              }
            }

            for (const step of ch.steps) {
              const createdStep = await tx.step.create({
                data: {
                  chapterId: createdChapter.id,
                  orderInChapter: step.order,
                  stepKey: step.id,
                  title: step.title,
                },
              });

              for (const level of ['beginner', 'intermediate', 'expert'] as const) {
                const content = step.content[level];
                if (content) {
                  if (content.task) {
                    await tx.stepContent.create({
                      data: {
                        stepId: createdStep.id,
                        kind: 'task',
                        level,
                        md: content.task,
                      },
                    });
                  }
                  if (content.theory) {
                    await tx.stepContent.create({
                      data: {
                        stepId: createdStep.id,
                        kind: 'theory',
                        level,
                        md: content.theory,
                      },
                    });
                  }
                  if (content.hints) {
                    await tx.stepContent.create({
                      data: {
                        stepId: createdStep.id,
                        kind: 'hint',
                        level,
                        md: content.hints,
                      },
                    });
                  }
                }
              }
            }
          }
        }

        for (const desc of artifactDescriptors) {
          const chId = desc.chapterKey ? chapterIdMap.get(desc.chapterKey) : undefined;
          await tx.artifact.create({
            data: {
              versionId: draft.id,
              chapterId: chId,
              language: desc.language,
              kind: desc.kind,
              storageKey: desc.storageKey,
              sha256: desc.sha256,
              size: desc.size,
            },
          });
        }

        if (matchedLangRepo && (tx as any).workshopLanguageRepo) {
          await (tx as any).workshopLanguageRepo.update({
            where: { id: matchedLangRepo.id },
            data: { lastMainSha: mainSha },
          });
        }

        await tx.ingestRun.update({
          where: { id: ingestRun.id },
          data: {
            status: 'completed',
            logExcerpt: isPrimaryTrack
              ? `Ingest completed successfully. ${snapshot.chapters.length} chapters, ${artifactDescriptors.length} artifacts generated.`
              : `Language track [${targetLanguage}] synced cleanly (${artifactDescriptors.length} starter artifact).`,
          },
        });

        return draft.id;
      });

      this.logger.log(
        `Ingest job for [${workshopSlug}]${targetLanguage ? ` (${targetLanguage})` : ''} completed: draft ${versionId}`,
      );
      return { success: true, versionId };
    } catch (err: any) {
      this.logger.error(`Ingest job failed for [${workshopSlug}]: ${err.message}`, err.stack);
      await this.prisma.ingestRun.update({
        where: { id: ingestRun.id },
        data: {
          status: 'failed',
          error: err.message,
          logExcerpt: err.stack?.slice(0, 4000),
        },
      });
      return { success: false, error: err.message };
    }
  }
}
