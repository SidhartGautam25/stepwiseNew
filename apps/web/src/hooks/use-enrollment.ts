'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/utils/auth/client';
import { API_CONFIG } from '../config/api.config';
import { QUERY_KEYS } from '../config/query-keys';
import type {
  WorkshopProgressResponseDto,
  EnrollResponseDto,
  StarterInfoResponseDto,
  StarterDownloadUrlV1,
} from '@app/contracts';

function toStarterInfo(
  workshopSlug: string,
  language: string,
  res: StarterDownloadUrlV1 | StarterInfoResponseDto,
): StarterInfoResponseDto {
  const anyRes = res as any;
  return {
    workshopSlug: anyRes.workshopSlug || workshopSlug,
    language: anyRes.language || language,
    version: anyRes.version || '1.0.0',
    checksum: anyRes.checksum || '',
    fileSize: typeof anyRes.fileSize === 'number' ? anyRes.fileSize : 0,
    downloadUrl: anyRes.downloadUrl || anyRes.url,
    instructions: anyRes.instructions || {
      gitInit: 'git init',
      gitAdd: 'git add .',
      gitCommit: 'git commit -m "initial starter commit"',
      gitBranch: 'git branch -M main',
      gitRemote: `git remote add origin https://github.com/<your-username>/${workshopSlug}-${language}.git`,
      gitPush: 'git push -u origin main',
    },
  };
}

export function useEnrollment(workshopSlug: string) {
  const queryClient = useQueryClient();

  const [activeStarter, setActiveStarter] = useState<StarterInfoResponseDto | null>(null);
  const [isDownloadModalOpen, setDownloadModalOpen] = useState(false);

  // 1. Fetch current user progress for workshop (uses session cookie via apiFetch)
  const progressQuery = useQuery<WorkshopProgressResponseDto, Error>({
    queryKey: QUERY_KEYS.workshops.progress(workshopSlug),
    queryFn: async () => {
      return apiFetch<WorkshopProgressResponseDto>(
        API_CONFIG.endpoints.workshopProgress(workshopSlug),
        { method: 'GET' },
      );
    },
    enabled: Boolean(workshopSlug),
    staleTime: 30 * 1000,
  });

  // 2. Enroll Mutation
  const enrollMutation = useMutation<EnrollResponseDto, Error, { language: string }>({
    mutationFn: async ({ language }) => {
      // 1. Enroll user in profile-service
      const enrollRes = await apiFetch<EnrollResponseDto>(
        API_CONFIG.endpoints.enroll(workshopSlug),
        {
          method: 'POST',
          body: JSON.stringify({ language }),
        },
      );

      // 2. Fetch starter signed download URL & metadata from catalog-service
      const rawStarter = await apiFetch<StarterDownloadUrlV1>(
        API_CONFIG.endpoints.starterInfo(workshopSlug, language),
        { method: 'GET' },
      );

      setActiveStarter(toStarterInfo(workshopSlug, language, rawStarter));
      setDownloadModalOpen(true);
      return enrollRes;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.workshops.progress(workshopSlug),
      });
      queryClient.invalidateQueries({
        queryKey: ['profile', 'enrollments'],
      });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.profile.activity,
      });
    },
  });

  // 3. Quick fetch starter info if already enrolled (via catalog-service S3 presigned URL)
  const fetchStarter = async (language: string) => {
    const rawStarter = await apiFetch<StarterDownloadUrlV1>(
      API_CONFIG.endpoints.starterInfo(workshopSlug, language),
      { method: 'GET' },
    );
    const normalized = toStarterInfo(workshopSlug, language, rawStarter);
    setActiveStarter(normalized);
    setDownloadModalOpen(true);
    return normalized;
  };

  return {
    progress: progressQuery.data,
    isLoadingProgress: progressQuery.isLoading,
    isEnrolled: Boolean(progressQuery.data?.isEnrolled ?? (progressQuery.data as any)?.id),
    enrolledLanguage: progressQuery.data?.language,
    enroll: (language: string) => enrollMutation.mutateAsync({ language }),
    isEnrolling: enrollMutation.isPending,
    enrollError: enrollMutation.error,
    starterInfo: activeStarter,
    fetchStarter,
    isDownloadModalOpen,
    setDownloadModalOpen,
    refetchProgress: progressQuery.refetch,
  };
}

