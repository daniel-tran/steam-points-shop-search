import path from 'path';
import { readFileSync } from 'fs';

export interface AppConfig {
    loadImages: boolean;
    enableServerModeAdminRefresh: boolean;
    port: number;
    concurrency: number;
    requestsPerSecond: number;
}

export const DEFAULT_CONFIG: AppConfig = {
    loadImages: false,
    enableServerModeAdminRefresh: false,
    port: 3000,
    concurrency: 5,
    requestsPerSecond: 2,
};

export function loadAppConfig(configPath?: string): AppConfig {
    const resolvedPath = configPath ?? path.resolve(__dirname, '../docs/config.json');
    try {
        const parsed = JSON.parse(readFileSync(resolvedPath, 'utf8'));
        return {
            loadImages: typeof parsed?.loadImages === 'boolean' ? parsed.loadImages : DEFAULT_CONFIG.loadImages,
            enableServerModeAdminRefresh: typeof parsed?.enableServerModeAdminRefresh === 'boolean' ? parsed.enableServerModeAdminRefresh : DEFAULT_CONFIG.enableServerModeAdminRefresh,
            port: typeof parsed?.port === 'number' && Number.isInteger(parsed.port) && parsed.port > 0 && parsed.port <= 65535
                ? parsed.port
                : DEFAULT_CONFIG.port,
            concurrency: typeof parsed?.concurrency === 'number' && Number.isInteger(parsed.concurrency) && parsed.concurrency >= 1
                ? parsed.concurrency
                : DEFAULT_CONFIG.concurrency,
            requestsPerSecond: typeof parsed?.requestsPerSecond === 'number' && Number.isFinite(parsed.requestsPerSecond) && parsed.requestsPerSecond > 0
                ? parsed.requestsPerSecond
                : DEFAULT_CONFIG.requestsPerSecond,
        };
    } catch {
        return { ...DEFAULT_CONFIG };
    }
}
