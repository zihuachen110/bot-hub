/** @typedef {{ id: string, name: string, version: string, capabilities: string[] }} PluginManifest */

/**
 * @typedef {object} PluginContext
 * @property {string} appId
 * @property {object} user
 * @property {string} sessionId
 * @property {object} hostContext
 * @property {{ role: string, content: string }[]} messages
 * @property {object} app
 * @property {(system: string, userText: string) => Promise<string>} complete
 */

/**
 * @typedef {object} PluginResult
 * @property {string} reply
 * @property {string[]} [citations]
 * @property {object[]} [actions]
 */

/**
 * @typedef {object} BotPlugin
 * @property {PluginManifest} manifest
 * @property {(ctx: PluginContext) => Promise<PluginResult>} onMessage
 */
