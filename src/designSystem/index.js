/**
 * Swarika™ Design System — Unified Entry Point
 */

const { colors, resolveColor } = require('./colors');
const { theme, getFooter } = require('./theme');
const ArtworkHandler = require('./artworkHandler');
const Formatters = require('./formatters');
const EmbedFactory = require('./embedFactory');
const ComponentBuilders = require('./componentBuilders');

module.exports = {
    colors,
    resolveColor,
    theme,
    getFooter,
    ArtworkHandler,
    Formatters,
    EmbedFactory,
    ComponentBuilders,

    // Top-level convenience exports
    createBaseEmbed: EmbedFactory.createBaseEmbed.bind(EmbedFactory),
    createStatusEmbed: EmbedFactory.createStatusEmbed.bind(EmbedFactory),
    createSuccessEmbed: EmbedFactory.createSuccessEmbed.bind(EmbedFactory),
    createWarningEmbed: EmbedFactory.createWarningEmbed.bind(EmbedFactory),
    createErrorEmbed: EmbedFactory.createErrorEmbed.bind(EmbedFactory),
    createInfoEmbed: EmbedFactory.createInfoEmbed.bind(EmbedFactory),
    createLoadingEmbed: EmbedFactory.createLoadingEmbed.bind(EmbedFactory),
    createPremiumEmbed: EmbedFactory.createPremiumEmbed.bind(EmbedFactory),
    createControlButtons: ComponentBuilders.createControlButtons.bind(ComponentBuilders),
    createQueueButtons: ComponentBuilders.createQueueButtons.bind(ComponentBuilders),
    createViewSongsButtonRow: ComponentBuilders.createViewSongsButtonRow.bind(ComponentBuilders)
};

