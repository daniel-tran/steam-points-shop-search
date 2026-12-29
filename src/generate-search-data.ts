import { formatDuration } from './utils';
import { runDataRefresh } from './refresh-data';

async function main() {
    const finalStatus = await runDataRefresh(status => {
        const etaPart = status.etaMs !== null && status.running ? ` | ETA: ~${formatDuration(status.etaMs)}` : '';
        const elapsedPart = `Elapsed: ${formatDuration(status.elapsedMs)}`;
        console.log(`[${status.percent.toFixed(1)}%] ${status.message} (${elapsedPart}${etaPart})`);
    });

    if (finalStatus.phase === 'error') {
        process.exitCode = 1;
    }
}

main();
