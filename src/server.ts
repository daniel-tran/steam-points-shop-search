import http from 'http';
import path from 'path';
import { promises as fs } from 'fs';
import { loadAppConfig } from './config';
import { RefreshStatus, createIdleStatus, runDataRefresh } from './refresh-data';

const DOCS_DIR = path.resolve(__dirname, '../docs');

const MIME_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
};

let currentStatus: RefreshStatus = createIdleStatus();
const sseClients = new Set<http.ServerResponse>();

function broadcastStatus(status: RefreshStatus) {
    currentStatus = status;
    const payload = `data: ${JSON.stringify(status)}\n\n`;
    for (const client of sseClients) {
        try {
            client.write(payload);
        } catch {
            sseClients.delete(client);
        }
    }
}

function sendJson(res: http.ServerResponse, statusCode: number, body: any) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
    });
    res.end(JSON.stringify(body));
}

async function serveStaticFile(reqUrl: string, res: http.ServerResponse) {
    const pathname = decodeURIComponent(reqUrl.split('?')[0]);
    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = path.resolve(DOCS_DIR, relativePath);

    // Prevent directory traversal outside docs/
    if (!filePath.startsWith(DOCS_DIR + path.sep) && filePath !== DOCS_DIR) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
    }

    try {
        const data = await fs.readFile(filePath);
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': ext === '.html' || ext === '.json' || ext === '.js' ? 'no-cache' : 'public, max-age=300',
        });
        res.end(data);
    } catch (err: any) {
        if (err?.code === 'ENOENT') {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
        } else {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Internal Server Error');
        }
    }
}

const startupConfig = loadAppConfig();

const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const url = req.url || '/';
    const pathname = url.split('?')[0];

    if (pathname === '/api/refresh/status' && method === 'GET') {
        sendJson(res, 200, currentStatus);
        return;
    }

    if (pathname === '/api/refresh/events' && method === 'GET') {
        res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
        });
        res.write(`data: ${JSON.stringify(currentStatus)}\n\n`);
        sseClients.add(res);
        req.on('close', () => {
            sseClients.delete(res);
        });
        return;
    }

    if (pathname === '/api/refresh' && method === 'POST') {
        const latestConfig = loadAppConfig();
        if (!latestConfig.enableServerModeAdminRefresh) {
            sendJson(res, 403, { error: 'Admin refresh is disabled in docs/config.json.' });
            return;
        }
        if (currentStatus.running) {
            sendJson(res, 409, { error: 'A data refresh is already in progress.', status: currentStatus });
            return;
        }

        // Start refresh in background and stream updates via SSE + status endpoint
        runDataRefresh(status => {
            broadcastStatus(status);
            console.log(`[Refresh ${status.percent.toFixed(1)}%] ${status.message}`);
        }, latestConfig);

        sendJson(res, 202, currentStatus);
        return;
    }

    if (method === 'GET' || method === 'HEAD') {
        await serveStaticFile(url, res);
        return;
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
});

server.listen(startupConfig.port, () => {
    console.log(`Steam Points Shop Search running at http://localhost:${startupConfig.port}`);
    console.log(`Admin refresh: ${startupConfig.enableServerModeAdminRefresh ? 'ENABLED' : 'disabled'} | Load images: ${startupConfig.loadImages ? 'ENABLED' : 'disabled'} | Rate limit: ${startupConfig.requestsPerSecond} req/s (concurrency ${startupConfig.concurrency})`);
});
