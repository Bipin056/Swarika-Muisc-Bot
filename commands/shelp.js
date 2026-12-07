/**
 * Swarika™ — Staff Help Panel Command (Prefix & Team No-Prefix ONLY)
 * Never registered as a Discord slash command.
 */

const screens = require('../ui/screens');

const shelpTimers = new Map();

function scheduleShelpExpiry(target, opts) {
    const msgId = target?.id || target?.interaction?.id;
    if (msgId && shelpTimers.has(msgId)) clearTimeout(shelpTimers.get(msgId));
    const timer = setTimeout(async () => {
        if (msgId) shelpTimers.delete(msgId);
        try {
            const expiredPayload = screens.createStaffHelpPayload({ ...opts, expired: true });
            if (typeof target?.edit === 'function') await target.edit(expiredPayload).catch(() => {});
            else if (typeof target?.editReply === 'function') await target.editReply(expiredPayload).catch(() => {});
        } catch (_) {}
    }, 2 * 60 * 1000);
    if (timer.unref) timer.unref();
    if (msgId) shelpTimers.set(msgId, timer);
}

module.exports = {
    name: 'shelp',
    slash: false,
    teamOnly: true,
    scheduleShelpExpiry
};
