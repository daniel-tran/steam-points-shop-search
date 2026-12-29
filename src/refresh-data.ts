import axios from 'axios';
import https from 'https';
import path from 'path';
import { promises as fs } from 'fs';
import { AppConfig, loadAppConfig } from './config';
import {
    API_RESPONSE_COUNT,
    RateLimiter,
    formatDuration,
    getConfigData,
    getWithRetry,
    processConfigData,
} from './utils';

export type RefreshPhase = 'idle' | 'fetching_pages' | 'fetching_steam' | 'writing' | 'completed' | 'error';

export interface RefreshStatus {
    running: boolean;
    phase: RefreshPhase;
    message: string;
    percent: number;
    pagesCompleted: number;
    pagesTotal: number;
    batchesCompleted: number;
    batchesTotal: number;
    appsDiscovered: number;
    itemsCollected: number;
    failedBatches: number;
    startedAt: number | null;
    finishedAt: number | null;
    elapsedMs: number;
    etaMs: number | null;
    error: string | null;
}

export function createIdleStatus(): RefreshStatus {
    return {
        running: false,
        phase: 'idle',
        message: 'Idle',
        percent: 0,
        pagesCompleted: 0,
        pagesTotal: URL_LIST.length,
        batchesCompleted: 0,
        batchesTotal: 0,
        appsDiscovered: 0,
        itemsCollected: 0,
        failedBatches: 0,
        startedAt: null,
        finishedAt: null,
        elapsedMs: 0,
        etaMs: null,
        error: null,
    };
}

export const URL_LIST = [
    'https://www.steamcardexchange.net/index.php?showcase-filter-ac',
    'https://www.steamcardexchange.net/index.php?showcase-filter-df',
    'https://www.steamcardexchange.net/index.php?showcase-filter-gi',
    'https://www.steamcardexchange.net/index.php?showcase-filter-jl',
    'https://www.steamcardexchange.net/index.php?showcase-filter-mo',
    'https://www.steamcardexchange.net/index.php?showcase-filter-pr',
    'https://www.steamcardexchange.net/index.php?showcase-filter-su',
    'https://www.steamcardexchange.net/index.php?showcase-filter-vx',
    'https://www.steamcardexchange.net/index.php?showcase-filter-yz',
    'https://www.steamcardexchange.net/index.php?showcase-filter-09',
    'https://www.steamcardexchange.net/index.php?showcase-filter-sym',
];

const STEAM_API_PREFIX = `https://api.steampowered.com/ILoyaltyRewardsService/QueryRewardItems/v1/?count=${API_RESPONSE_COUNT}`;
const APPS_PER_BATCH = 70;
const JSON_INDENTATION = '  ';

export async function runDataRefresh(
    onProgress?: (status: RefreshStatus) => void,
    configOverride?: Partial<AppConfig>
): Promise<RefreshStatus> {
    const appConfig: AppConfig = { ...loadAppConfig(), ...configOverride };
    const startedAt = Date.now();
    const status: RefreshStatus = {
        ...createIdleStatus(),
        running: true,
        phase: 'fetching_pages',
        startedAt,
        message: `Starting refresh (concurrency: ${appConfig.concurrency}, rate limit: ${appConfig.requestsPerSecond} req/s)...`,
    };

    const emit = () => {
        status.elapsedMs = (status.finishedAt ?? Date.now()) - startedAt;
        if (onProgress) {
            onProgress({ ...status });
        }
    };

    emit();

    const axiosInstance = axios.create({
        timeout: 30000,
        httpsAgent: new https.Agent({ keepAlive: true, maxSockets: appConfig.concurrency }),
    });
    const rateLimiter = new RateLimiter(appConfig.requestsPerSecond);

    const rootDir = path.resolve(__dirname, '..');
    const debugDir = path.join(rootDir, 'debug');
    const docsDir = path.join(rootDir, 'docs');

    try {
        // Phase 1: Fetch all 11 SteamCardExchange index pages so we know the exact total batch count
        const combinedConfig: { app: Record<string, any>; urls: string[] } = { app: {}, urls: [] };
        const pagePhaseStart = Date.now();

        for (let i = 0; i < URL_LIST.length; i++) {
            const url = URL_LIST[i];
            const response = await getWithRetry(axiosInstance, url, 3, 1000, rateLimiter);
            status.pagesCompleted = i + 1;

            if (response && response.data) {
                const pageConfig = getConfigData(response.data, STEAM_API_PREFIX, APPS_PER_BATCH, /\d+/);
                Object.assign(combinedConfig.app, pageConfig.app);
                combinedConfig.urls.push(...pageConfig.urls);
            }

            status.appsDiscovered = Object.keys(combinedConfig.app).length;
            status.batchesTotal = combinedConfig.urls.length;
            status.percent = Math.round((status.pagesCompleted / status.pagesTotal) * 5 * 10) / 10;

            const avgPageMs = (Date.now() - pagePhaseStart) / status.pagesCompleted;
            const remainingPages = status.pagesTotal - status.pagesCompleted;
            const estimatedRemainingBatches =
                status.pagesCompleted > 0
                    ? Math.round((status.batchesTotal / status.pagesCompleted) * status.pagesTotal)
                    : 0;
            status.etaMs =
                remainingPages * avgPageMs +
                (estimatedRemainingBatches / appConfig.requestsPerSecond) * 1000;

            status.message = `Scanning catalog pages (${status.pagesCompleted}/${status.pagesTotal}) — ${status.appsDiscovered.toLocaleString()} apps, ${status.batchesTotal} Steam API batches queued`;
            emit();
        }

        if (combinedConfig.urls.length === 0) {
            throw new Error('No Steam app IDs were discovered from catalog pages. Aborting refresh without modifying docs/data.js.');
        }

        await fs.writeFile(
            path.join(debugDir, 'config.json'),
            JSON.stringify(combinedConfig, null, JSON_INDENTATION)
        ).catch(() => {});

        // Phase 2: Query Steam API batches with rate limiting + bounded concurrency
        status.phase = 'fetching_steam';
        const steamPhaseStart = Date.now();
        status.etaMs = (status.batchesTotal / appConfig.requestsPerSecond) * 1000;
        status.message = `Fetching Steam API batch 0/${status.batchesTotal} (ETA ~${formatDuration(status.etaMs)})`;
        emit();

        const itemMapping = await processConfigData(axiosInstance, combinedConfig, {
            concurrency: appConfig.concurrency,
            rateLimiter,
            onBatchComplete: ({ completed, total, itemsInBatch, failed }) => {
                status.batchesCompleted = completed;
                status.batchesTotal = total;
                status.itemsCollected += itemsInBatch;
                if (failed) {
                    status.failedBatches++;
                }

                // Steam phase spans 5% -> 98% of total progress
                status.percent = Math.round((5 + (completed / total) * 93) * 10) / 10;

                const steamElapsedMs = Date.now() - steamPhaseStart;
                const remainingBatches = total - completed;
                status.etaMs = completed > 0 ? (steamElapsedMs / completed) * remainingBatches : null;

                const etaText = status.etaMs !== null ? ` — ETA ~${formatDuration(status.etaMs)}` : '';
                const failText = status.failedBatches > 0 ? ` (${status.failedBatches} failed)` : '';
                status.message = `Fetching Steam API batch ${completed}/${total} — ${status.itemsCollected.toLocaleString()} items${failText}${etaText}`;
                emit();
            },
        });

        // Phase 3: Write output files atomically so interrupted runs never corrupt docs/data.js
        status.phase = 'writing';
        status.percent = 99;
        status.etaMs = 1000;
        status.message = 'Writing docs/data.js...';
        emit();

        await fs.writeFile(
            path.join(debugDir, 'output.json'),
            JSON.stringify(itemMapping, null, JSON_INDENTATION)
        ).catch(() => {});

        const dataJsPath = path.join(docsDir, 'data.js');
        const tempDataJsPath = path.join(docsDir, 'data.js.tmp');
        const exportedData = `var APPDATA = ${JSON.stringify(itemMapping, null, JSON_INDENTATION)};\n`;
        await fs.writeFile(tempDataJsPath, exportedData, 'utf8');
        await fs.rename(tempDataJsPath, dataJsPath);

        status.running = false;
        status.phase = 'completed';
        status.percent = 100;
        status.etaMs = 0;
        status.finishedAt = Date.now();
        const totalAppsWithItems = Object.keys(itemMapping).length;
        const failSuffix = status.failedBatches > 0 ? ` (${status.failedBatches} batch(es) failed)` : '';
        status.message = `Refresh complete in ${formatDuration(status.finishedAt - startedAt)}: ${totalAppsWithItems.toLocaleString()} apps, ${status.itemsCollected.toLocaleString()} items${failSuffix}.`;
        emit();

        return { ...status };
    } catch (err: any) {
        status.running = false;
        status.phase = 'error';
        status.finishedAt = Date.now();
        status.etaMs = null;
        status.error = err?.message || String(err);
        status.message = `Refresh failed: ${status.error}`;
        emit();
        return { ...status };
    }
}
