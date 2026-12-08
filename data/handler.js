import { serialize, decodeJid } from '../lib/Serializer.js';
import path from 'path';
import fs from 'fs/promises';
import config from '../config.cjs';
import { smsg } from '../lib/myfunc.cjs';
import { handleAntilink } from './antilink.js';
import { isHostedPluginAllowed } from '../src/plugins/hostedPluginPolicy.js';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pluginModulesPromises = new Map();
async function getPluginModules(hosted = false) {
    const cacheKey = hosted ? 'hosted' : 'legacy';
    if (!pluginModulesPromises.has(cacheKey)) {
        const pluginDir = path.resolve(__dirname, '..', 'plugins');
        const promise = (async () => {
            const files = (await fs.readdir(pluginDir))
                .filter(file => file.endsWith('.js') && (!hosted || isHostedPluginAllowed(file)))
                .sort();
            const modules = [];
            for (const file of files) {
                const pluginPath = path.join(pluginDir, file);
                try {
                    const pluginModule = await import(pathToFileURL(pluginPath).href);
                    if (typeof pluginModule.default === 'function') {
                        modules.push({ file, handler: pluginModule.default });
                    }
                } catch (error) {
                    console.error(`Failed to load Vectra plugin ${file}:`, error?.message || error);
                }
            }
            return modules;
        })().catch(error => {
            pluginModulesPromises.delete(cacheKey);
            throw error;
        });
        pluginModulesPromises.set(cacheKey, promise);
    }
    return pluginModulesPromises.get(cacheKey);
}

// Function to get group admins
export const getGroupAdmins = (participants) => {
    let admins = [];
    for (let i of participants) {
        if (i.admin === "superadmin" || i.admin === "admin") {
            admins.push(i.id);
        }
    }
    return admins || [];
};

const Handler = async (chatUpdate, sock, logger) => {
    try {
        if (chatUpdate.type !== 'notify') return;

        const m = serialize(JSON.parse(JSON.stringify(chatUpdate.messages[0])), sock, logger);
        if (!m.message) return;

        const participants = m.isGroup ? await sock.groupMetadata(m.from).then(metadata => metadata.participants) : [];
        const groupAdmins = m.isGroup ? getGroupAdmins(participants) : [];
        const botNumber = await sock.decodeJid(sock.user.id);
        const isBotAdmins = m.isGroup ? groupAdmins.includes(botNumber) : false;
        const isAdmins = m.isGroup ? groupAdmins.includes(m.sender) : false;

        // The command handlers read config.PREFIX inside the session context.
        const ownerNumber = config.OWNER_NUMBER
            ? `${config.OWNER_NUMBER.replace(/[^0-9]/g, '')}@s.whatsapp.net`
            : null;
        let isCreator = false;

        if (m.isGroup) {
            isCreator = m.sender === botNumber || (ownerNumber && m.sender === ownerNumber);
        } else {
            isCreator = m.sender === botNumber || (ownerNumber && m.sender === ownerNumber);
        }

        if (!sock.public) {
            if (!isCreator) {
                return;
            }
        }

        await handleAntilink(m, sock, logger, isBotAdmins, isAdmins, isCreator);

        const { isGroup, type, sender, from, body } = m;
      //  console.log(m);

        // Modules are imported once; every message is still offered to each
        // plugin because some plugins implement automatic message features.
        const pluginModules = await getPluginModules(config.HOSTED_SESSION === true);
        for (const plugin of pluginModules) {
            try {
                await plugin.handler(m, sock);
            } catch (err) {
                console.error(`Vectra plugin ${plugin.file} failed:`, err?.message || err);
            }
        }

    } catch (e) {
        console.error(e);
    }
};

export default Handler;
        
            
