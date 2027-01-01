import { sanitizeFilename } from './media-resolver';
import type { DownloadJob } from './types';

const storageKey = 'downloadall_jobs_v1';
const maxRuleId = 0x7fffffff;
const MAX_TERMINAL_JOBS = 100;
let ruleCounter = Date.now() % maxRuleId;

interface DownloadParams {
  tabId: number;
  mediaId: string;
  variantId: string;
  url: string;
  filename: string;
  referrer?: string;
  totalBytes?: number;
  useFolders?: boolean;
}

interface StoredJob extends DownloadJob {
  referrer?: string;
}

function isActive(job: DownloadJob): boolean {
  return job.status === 'queued' || job.status === 'downloading';
}

async function readJobs(): Promise<StoredJob[]> {
  const stored = (await chrome.storage.session.get(storageKey))[storageKey];
  return Array.isArray(stored) ? stored : [];
}

async function saveJobs(jobs: StoredJob[]): Promise<void> {
  const terminal = jobs.filter(job => !isActive(job));
  if (terminal.length > MAX_TERMINAL_JOBS) {
    terminal.sort((a, b) => b.updatedAt - a.updatedAt);
    jobs = [...jobs.filter(isActive), ...terminal.slice(0, MAX_TERMINAL_JOBS)];
  }
  await chrome.storage.session.set({ [storageKey]: jobs });
}

// A download event can arrive before the download ID has been saved.
let pending = Promise.resolve();

function withJobs<T>(operation: (jobs: StoredJob[]) => Promise<T>): Promise<T> {
  const result = pending.then(readJobs).then(operation);
  pending = result.then(() => undefined, () => undefined);
  return result;
}

export function referrerOrigin(referrer?: string): string | undefined {
  if (!referrer) return;
  try {
    const source = new URL(referrer);
    if (source.protocol === 'https:' || source.protocol === 'http:') return source.origin;
  } catch {
    return;
  }
}

function ruleFilter(url: string): chrome.declarativeNetRequest.RuleCondition {
  const target = new URL(url);
  target.hash = '';
  const exact = target.href;
  if (/[|*^]/.test(exact)) {
    return { regexFilter: '^' + exact.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$' };
  }
  return { urlFilter: '|' + exact + '|' };
}

async function installReferrerRule(url: string, referrer: string, jobs: StoredJob[]): Promise<number> {
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const filter = ruleFilter(url);
  const owned = new Set(jobs.filter(isActive).map(job => job.ruleId));
  const stale = rules.filter(rule => !owned.has(rule.id)
    && rule.condition.urlFilter === filter.urlFilter && rule.condition.regexFilter === filter.regexFilter
    && rule.action.requestHeaders?.some(header => header.header.toLowerCase() === 'referer'));
  const used = new Set(rules.map(rule => rule.id));
  do {
    ruleCounter = (ruleCounter % maxRuleId) + 1;
  } while (used.has(ruleCounter));
  const rule: chrome.declarativeNetRequest.Rule = {
    id: ruleCounter,
    priority: 1,
    action: {
      type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
      requestHeaders: [{ header: 'Referer', operation: 'set' as chrome.declarativeNetRequest.HeaderOperation, value: referrer }],
    },
    condition: {
      ...filter,
      isUrlFilterCaseSensitive: true,
      initiatorDomains: [chrome.runtime.id],
      resourceTypes: ['other'] as chrome.declarativeNetRequest.ResourceType[],
    },
  };
  const removeRuleIds = stale.map(entry => entry.id);
  await chrome.declarativeNetRequest.updateSessionRules({ addRules: [rule], removeRuleIds });
  for (const job of jobs) {
    if (job.ruleId !== undefined && removeRuleIds.includes(job.ruleId)) delete job.ruleId;
  }
  return rule.id;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function removeRule(job: DownloadJob, jobs: StoredJob[]): Promise<void> {
  if (job.ruleId === undefined) return;
  try {
    if (!jobs.some(other => other !== job && isActive(other) && other.ruleId === job.ruleId)) {
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [job.ruleId] });
    }
    delete job.ruleId;
  } catch (error) {
    job.error = [job.error, errorMessage(error)].filter(Boolean).join(' · ');
  }
}

async function startJob(jobs: StoredJob[], params: DownloadParams): Promise<DownloadJob> {
  const now = Date.now();
  const job: StoredJob = {
    id: crypto.randomUUID(),
    tabId: params.tabId,
    mediaId: params.mediaId,
    variantId: params.variantId,
    url: params.url,
    filename: params.useFolders ? params.filename.split('/').map(segment => sanitizeFilename(segment)).join('/') : sanitizeFilename(params.filename),
    status: 'queued',
    bytesReceived: 0,
    totalBytes: params.totalBytes ?? 0,
    createdAt: now,
    updatedAt: now,
  };
  const origin = referrerOrigin(params.referrer);
  if (origin) job.referrer = origin + '/';
  jobs.push(job);
  try {
    if (job.referrer && /^https?:\/\//i.test(job.url)) {
      job.ruleId = await installReferrerRule(job.url, job.referrer, jobs);
    }
    await saveJobs(jobs);
    job.downloadId = await chrome.downloads.download({ url: job.url, filename: job.filename, saveAs: false });
    job.status = 'downloading';
  } catch (error) {
    job.status = 'failed';
    job.error = errorMessage(error);
    await removeRule(job, jobs);
  }
  job.updatedAt = Date.now();
  await saveJobs(jobs);
  return job;
}

function updateProgress(job: DownloadJob, received?: number, total?: number): void {
  if (received !== undefined && received >= 0) job.bytesReceived = received;
  if (total !== undefined && total >= 0) job.totalBytes = total;
}

function updateStatus(job: DownloadJob, state?: string, error?: string): void {
  if (state === 'complete') {
    job.status = 'completed';
    job.bytesReceived = Math.max(job.totalBytes, job.bytesReceived);
    if (job.totalBytes <= 0) job.totalBytes = job.bytesReceived;
    delete job.error;
  } else if (state === 'interrupted') {
    job.status = 'interrupted';
  } else if (state === 'in_progress') {
    job.status = 'downloading';
  }
  if (error) job.error = error;
}

export class DownloadManager {
  async loadJobs(): Promise<DownloadJob[]> {
    await pending;
    return readJobs();
  }

  async getJobsForTab(tabId: number): Promise<DownloadJob[]> {
    return withJobs(async jobs => {
      const tabJobs = jobs.filter(job => job.tabId === tabId);
      let changed = false;
      for (const job of tabJobs) {
        if (!isActive(job) || job.downloadId === undefined) continue;
        const [download] = await chrome.downloads.search({ id: job.downloadId }).catch(() => []);
        if (!download) continue;
        const { bytesReceived, totalBytes, status, error } = job;
        updateProgress(job, download.bytesReceived, download.totalBytes);
        updateStatus(job, download.state, download.error);
        if (job.bytesReceived === bytesReceived && job.totalBytes === totalBytes && job.status === status && job.error === error) continue;
        job.updatedAt = Date.now();
        if (!isActive(job)) await removeRule(job, jobs);
        changed = true;
      }
      if (changed) await saveJobs(jobs);
      return tabJobs;
    });
  }

  async startDownload(params: DownloadParams): Promise<DownloadJob> {
    return withJobs(jobs => startJob(jobs, params));
  }

  async handleDownloadDelta(delta: chrome.downloads.DownloadDelta): Promise<DownloadJob | null> {
    return withJobs(async jobs => {
      const job = jobs.find(entry => entry.downloadId === delta.id);
      if (!job) return null;
      if (!isActive(job)) return job;

      const change: chrome.downloads.DownloadDelta & { bytesReceived?: { current?: number } } = delta;
      updateProgress(job, change.bytesReceived?.current, delta.totalBytes?.current);
      updateStatus(job, delta.state?.current, delta.error?.current);
      job.updatedAt = Date.now();
      if (!isActive(job)) await removeRule(job, jobs);
      await saveJobs(jobs);
      return job;
    });
  }

  async cancelDownload(jobId: string): Promise<DownloadJob | null> {
    return withJobs(async jobs => {
      const job = jobs.find(entry => entry.id === jobId);
      if (!job) return null;
      if (!isActive(job)) return job;
      let download: chrome.downloads.DownloadItem | undefined;
      if (job.downloadId !== undefined) {
        let cancelError: unknown;
        try {
          await chrome.downloads.cancel(job.downloadId);
        } catch (error) {
          cancelError = error;
        }
        [download] = await chrome.downloads.search({ id: job.downloadId }).catch(() => []);
        if (cancelError && (!download || download.state === 'in_progress')) throw cancelError;
      }
      if (download?.state === 'complete') {
        updateProgress(job, download.bytesReceived, download.totalBytes);
        updateStatus(job, download.state);
      } else {
        job.status = 'cancelled';
      }
      await removeRule(job, jobs);
      job.updatedAt = Date.now();
      await saveJobs(jobs);
      return job;
    });
  }

  async retryDownload(jobId: string): Promise<DownloadJob | null> {
    return withJobs(async jobs => {
      const job = jobs.find(entry => entry.id === jobId);
      if (!job || !['failed', 'interrupted', 'cancelled'].includes(job.status)) return null;
      return startJob(jobs, { ...job, useFolders: job.filename.includes('/') });
    });
  }

  async recoverJobsOnStartup(): Promise<{ jobs: DownloadJob[]; removedRuleIds: number[] }> {
    return withJobs(async jobs => {
      const owned = new Set<number>();
      for (const job of jobs) {
        if (!isActive(job)) continue;
        const [download] = job.downloadId === undefined ? [] : await chrome.downloads.search({ id: job.downloadId });
        updateProgress(job, download?.bytesReceived, download?.totalBytes);
        updateStatus(job, download?.state ?? 'interrupted', download?.error);
        job.updatedAt = Date.now();
        if (isActive(job) && job.ruleId !== undefined) owned.add(job.ruleId);
      }

      const rules = await chrome.declarativeNetRequest.getSessionRules();
      const removedRuleIds = rules.map(rule => rule.id).filter(id => !owned.has(id));
      if (removedRuleIds.length) {
        try {
          await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: removedRuleIds });
        } catch (error) {
          console.error('[SaveAll] Rule cleanup failed', error);
          removedRuleIds.length = 0;
        }
      }
      const remaining = new Set(rules.map(rule => rule.id));
      for (const id of removedRuleIds) remaining.delete(id);
      for (const job of jobs) {
        if (job.ruleId !== undefined && !remaining.has(job.ruleId)) delete job.ruleId;
      }
      await saveJobs(jobs);
      return { jobs, removedRuleIds };
    });
  }
}
