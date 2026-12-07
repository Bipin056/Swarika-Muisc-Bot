/**
 * Swarika™ — Local Lavalink v4.2+ Setup & Launcher
 * Checks Java 21+, downloads Lavalink 4.2.x + youtube-plugin + LavaSrc,
 * generates application.yml from .env, and starts Lavalink on 127.0.0.1:2333.
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const LAVALINK_DIR = path.join(__dirname, '..', 'lavalink');
const JAR_PATH = path.join(LAVALINK_DIR, 'Lavalink.jar');
const YML_PATH = path.join(LAVALINK_DIR, 'application.yml');
const LAVALINK_URL = 'https://github.com/lavalink-devs/Lavalink/releases/latest/download/Lavalink.jar';

function getJavaMajorVersion() {
    try {
        const res = spawnSync('java', ['-version'], { encoding: 'utf8' });
        const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
        return parseJavaVersion(combined);
    } catch (_) {
        return null;
    }
}

function parseJavaVersion(text) {
    const m = /version "(\d+)(?:\.(\d+))?/.exec(String(text || ''));
    if (!m) return null;
    const first = parseInt(m[1], 10);
    if (first === 1 && m[2]) return parseInt(m[2], 10); // e.g. 1.8.0 -> 8
    return first;
}

async function downloadFile(url, dest) {
    console.log(`Downloading ${url}...`);
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(dest, buf);
    console.log(`Saved ${(buf.length / 1024 / 1024).toFixed(1)} MB to ${dest}`);
}

function generateApplicationYml() {
    const port = process.env.LAVALINK_PORT || '2333';
    const password = process.env.LAVALINK_PASSWORD || 'changeme';
    const yml = `server:
  port: ${port}
  address: 127.0.0.1
  http2:
    enabled: false

lavalink:
  plugins:
    - dependency: "dev.lavalink.youtube:youtube-plugin:1.18.2"
      repository: "https://maven.lavalink.dev/releases"
    - dependency: "com.github.topi314.lavasrc:lavasrc-plugin:4.8.1"
      repository: "https://maven.lavalink.dev/releases"
  server:
    password: "${password}"
    sources:
      youtube: false
      bandcamp: true
      soundcloud: true
      twitch: true
      vimeo: true
      http: true
      local: false
    bufferDurationMs: 400
    frameBufferDurationMs: 5000
    opusEncodingQuality: 10
    resamplingQuality: HIGH

plugins:
  youtube:
    enabled: true
    allowSearch: true
    allowDirectVideoIds: true
    allowDirectPlaylistIds: true
    clients:
      - MUSIC
      - WEB
      - WEBEMBEDDED
      - ANDROID_VR
      - TVHTML5EMBEDDED
    oauth:
      enabled: ${process.env.YT_OAUTH_ENABLED || 'false'}
      refreshToken: "${process.env.YT_OAUTH_REFRESH_TOKEN || ''}"
    pot:
      token: "${process.env.YT_PO_TOKEN || ''}"
      visitorData: "${process.env.YT_VISITOR_DATA || ''}"
  lavasrc:
    providers:
      - "ytmsearch:\\"%ISRC%\\""
      - "ytmsearch:%QUERY%"
      - "scsearch:%QUERY%"
    sources:
      spotify: true
      applemusic: true
      deezer: true
      youtube: false
    spotify:
      clientId: "${process.env.SPOTIFY_CLIENT_ID || ''}"
      clientSecret: "${process.env.SPOTIFY_CLIENT_SECRET || ''}"
      countryCode: "US"
`;
    fs.writeFileSync(YML_PATH, yml, 'utf8');
}

(async () => {
    const javaMajor = getJavaMajorVersion();
    if (!javaMajor || javaMajor < 21) {
        console.error(`❌ Java 21+ is required for Lavalink v4.2+ (detected: ${javaMajor ? `Java ${javaMajor}` : 'none'}).`);
        console.error('Install Java 21 LTS:');
        console.error('  Windows (winget): winget install EclipseAdoptium.Temurin.21.JDK');
        console.error('  Or download from: https://adoptium.net/temurin/releases/?version=21');
        process.exit(1);
    }

    if (!fs.existsSync(LAVALINK_DIR)) fs.mkdirSync(LAVALINK_DIR, { recursive: true });
    if (!fs.existsSync(JAR_PATH)) {
        await downloadFile(LAVALINK_URL, JAR_PATH);
    }
    generateApplicationYml();

    console.log(`Starting Lavalink on 127.0.0.1:${process.env.LAVALINK_PORT || '2333'}...`);
    const child = spawn('java', ['-Xms512M', '-Xmx2G', '-XX:+UseG1GC', '-jar', JAR_PATH], {
        cwd: LAVALINK_DIR,
        stdio: 'inherit'
    });
    child.on('exit', (code) => process.exit(code ?? 0));
})();
