import { serialize, decodeJid } from '../lib/Serializer.js';
import path from 'path';
import fs from 'fs/promises';
import config from '../config.cjs';
import { smsg } from '../lib/myfunc.cjs';
import { handleAntilink } from './antilink.js';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let pluginModulesPromise;
async function getPluginModules() {
    if (!pluginModulesPromise) {
        const pluginDir = path.resolve(__dirname, '..', 'plugins');
        pluginModulesPromise = (async () => {
            const files = (await fs.readdir(pluginDir)).filter(file => file.endsWith('.js')).sort();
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
            pluginModulesPromise = null;
            throw error;
        });
    }
    return pluginModulesPromise;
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
        const botId = sock.user.id.split(':')[0] + '@s.whatsapp.net';
        const isBotAdmins = m.isGroup ? groupAdmins.includes(botId) : false;
        const isAdmins = m.isGroup ? groupAdmins.includes(m.sender) : false;

        const PREFIX = /^[\\/!#.]/;
        const isCOMMAND = (body) => PREFIX.test(body);
        const prefixMatch = isCOMMAND(m.body) ? m.body.match(PREFIX) : null;
        const prefix = prefixMatch ? prefixMatch[0] : '/';
        const cmd = m.body.startsWith(prefix) ? m.body.slice(prefix.length).split(' ')[0].toLowerCase() : '';
        const text = m.body.slice(prefix.length + cmd.length).trim();
        const botNumber = await sock.decodeJid(sock.user.id);
        const ownerNumber = config.OWNER_NUMBER + '@s.whatsapp.net';
        let isCreator = false;

        if (m.isGroup) {
            isCreator = m.sender === ownerNumber || m.sender === botNumber;
        } else {
            isCreator = m.sender === ownerNumber || m.sender === botNumber;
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
        const pluginModules = await getPluginModules();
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
        
            
