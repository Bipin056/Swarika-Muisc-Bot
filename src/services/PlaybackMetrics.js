const { performance, monitorEventLoopDelay } = require('node:perf_hooks');
const { randomUUID } = require('node:crypto');
const context = new (require('node:async_hooks').AsyncLocalStorage)();
const samples = new Map();
const lag = monitorEventLoopDelay({ resolution: 50 });
lag.enable();
let ffmpegProcesses = 0;
let reconnections = 0;
function createFFmpeg(FFmpeg, options) {
    const stream = new FFmpeg(options);
    const process = stream.process;
    if (process) {
        ffmpegProcesses++;
        process.once('close', () => { ffmpegProcesses--; });
    }
    return stream;
}
let cpu = process.cpuUsage();
let previous = performance.now();

async function measure(stage, id, task) {
    const start = performance.now();
    let ok = false;
    try {
        const value = await context.run(id, task);
        ok = value != null && value !== false && value?.success !== false &&
            (!Array.isArray(value) || value.length > 0) && !['empty', 'error'].includes(value?.loadType);
        return value;
    } finally {
        const ms = performance.now() - start;
        record(stage, id, ms, ok);
    }
}

function record(stage, id, ms, ok = true) {
    if (!samples.has(stage)) samples.set(stage, { times: [], count: 0, failed: 0 });
    const row = samples.get(stage);
    row.times[row.count++ % 512] = ms;
    if (!ok) row.failed++;
    if (process.env.PERFORMANCE_DEBUG === 'true') console.log(JSON.stringify({ id, stage, ms, ok }));
}

function report(client) {
    const now = performance.now();
    const delta = process.cpuUsage(cpu);
    const cpuPercent = (delta.user + delta.system) / ((now - previous) * 10);
    cpu = process.cpuUsage();
    previous = now;
    const stages = {};
    for (const [stage, row] of samples) {
        const sorted = [...row.times].sort((a, b) => a - b);
        const at = p => sorted[Math.ceil(p * sorted.length) - 1];
        stages[stage] = { count: row.count, failed: row.failed, p50: at(.5), p95: at(.95), p99: at(.99) };
    }
    const players = client?.players ? [...client.players.values()] : [];
    const nodeStats = require('../LavalinkManager').getNode()?.stats;
    return { stages, cpuPercent, ffmpegProcesses, reconnections,
        legacyPlayingStreams: players.filter(p => p.audioPlayer?.state?.resource?.readable).length,
        nodePlayers: nodeStats?.playingPlayers ?? null, nodeFrameStats: nodeStats?.frameStats ?? null,
        memory: process.memoryUsage(), loopP95Ms: lag.percentile(95) / 1e6,
        players: client?.players?.size, cache: require('./CacheManager').getStats(),
        requests: require('./RequestDeduper').getMetrics() };
}
function currentId() { return context.getStore() || 'background'; }
module.exports = { createFFmpeg, countReconnect: () => { reconnections++; }, currentId, measure, record, report, requestId: randomUUID };
