/**
 * Swarika™ — Manual Slash Command Deployment Script
 * Purges old team commands from both guild & global scopes.
 * Usage:
 *   npm run deploy
 *   node scripts/deploy-commands.js --global
 */

require('dotenv').config();
const { registerCommands } = require('../handlers/registerCommands');

const forceGlobal = process.argv.includes('--global');

registerCommands({ forceGlobal, purgeBothScopes: true })
    .then((res) => {
        if (!res.ok) process.exit(1);
        process.exit(0);
    })
    .catch((err) => {
        console.error('Deployment failed:', err);
        process.exit(1);
    });
