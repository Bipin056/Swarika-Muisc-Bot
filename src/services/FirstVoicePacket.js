const SILENCE = Buffer.from([0xf8, 0xff, 0xfe]);

// The voice library prepares an Opus frame, then dispatches it on the following tick.
// Ignore padding/silence frames and packets prepared before this resource was armed.
module.exports = function observePacket(connection, isCurrent, onPacket) {
    const prepare = connection.prepareAudioPacket;
    const dispatch = connection.dispatchAudio;
    let armed = false;
    function restore() {
        if (connection.prepareAudioPacket === onPrepare) connection.prepareAudioPacket = prepare;
        if (connection.dispatchAudio === onDispatch) connection.dispatchAudio = dispatch;
    }
    function onPrepare(frame) {
        const packet = prepare.call(this, frame);
        armed = Boolean(packet && isCurrent() && Buffer.isBuffer(frame) && !frame.equals(SILENCE));
        return packet;
    }
    function onDispatch() {
        const sent = dispatch.call(this);
        if (sent && armed && isCurrent()) {
            restore();
            onPacket();
        }
        armed = false;
        return sent;
    }
    connection.prepareAudioPacket = onPrepare;
    connection.dispatchAudio = onDispatch;
    return restore;
};
