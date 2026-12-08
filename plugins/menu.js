import moment from 'moment-timezone';
import fs from 'fs';
import os from 'os';
import pkg from '@whiskeysockets/baileys';
const { generateWAMessageFromContent, proto } = pkg;
import config from '../config.cjs';
import axios from 'axios';
import { waitForMenuReply } from '../src/plugins/menuReply.js';

// Get total memory and free memory in bytes
const totalMemoryBytes = os.totalmem();
const freeMemoryBytes = os.freemem();

// Define unit conversions
const byteToKB = 1 / 1024;
const byteToMB = byteToKB / 1024;
const byteToGB = byteToMB / 1024;

// Function to format bytes to a human-readable format
function formatBytes(bytes) {
  if (bytes >= Math.pow(1024, 3)) {
    return (bytes * byteToGB).toFixed(2) + ' GB';
  } else if (bytes >= Math.pow(1024, 2)) {
    return (bytes * byteToMB).toFixed(2) + ' MB';
  } else if (bytes >= 1024) {
    return (bytes * byteToKB).toFixed(2) + ' KB';
  } else {
    return bytes.toFixed(2) + ' bytes';
  }
}

// Bot Process Time
const uptime = process.uptime();
const day = Math.floor(uptime / (24 * 3600)); // Calculate days
const hours = Math.floor((uptime % (24 * 3600)) / 3600); // Calculate hours
const minutes = Math.floor((uptime % 3600) / 60); // Calculate minutes
const seconds = Math.floor(uptime % 60); // Calculate seconds

// Uptime
const uptimeMessage = `*I am alive now since ${day}d ${hours}h ${minutes}m ${seconds}s*`;
const runMessage = `*☀️ ${day} Day*\n*🕐 ${hours} Hour*\n*⏰ ${minutes} Minutes*\n*⏱️ ${seconds} Seconds*\n`;

const xtime = moment.tz("Asia/Colombo").format("HH:mm:ss");
const xdate = moment.tz("Asia/Colombo").format("DD/MM/YYYY");
const time2 = moment().tz("Asia/Colombo").format("HH:mm:ss");
let pushwish = "";

if (time2 < "05:00:00") {
  pushwish = `Good Morning 🌄`;
} else if (time2 < "11:00:00") {
  pushwish = `Good Morning 🌄`;
} else if (time2 < "15:00:00") {
  pushwish = `Good Afternoon 🌅`;
} else if (time2 < "18:00:00") {
  pushwish = `Good Evening 🌃`;
} else if (time2 < "19:00:00") {
  pushwish = `Good Evening 🌃`;
} else {
  pushwish = `Good Night 🌌`;
}

const menu = async (m, Matrix) => {
  const prefix = config.PREFIX;
  const cmd = m.body.startsWith(prefix) ? m.body.slice(prefix.length).split(' ')[0].toLowerCase() : '';
  const mode = config.MODE === 'public' ? 'public' : 'private';
  const pref = config.PREFIX;

  const validCommands = ['list', 'help', 'menu'];

  if (validCommands.includes(cmd)) {
    const mainMenu = `
╭━━━〔 *Vectra-XMD* 〕━━━┈⊷
┃★╭──────────────
┃★│ Owner : *${config.OWNER_NAME}*
┃★│ User : *${m.pushName}*
┃★│ Baileys : *Multi Device*
┃★│ Type : *NodeJs*
┃★│ Mode : *${mode}*
┃★│ Platform : *${os.platform()}*
┃★│ Prefix : [${prefix}]
┃★│ Version : *3.1.0*
┃★╰──────────────
╰━━━━━━━━━━━━━━━┈⊷

> Ssup! *${m.pushName}*!

╭━━〔 *Menu List* 〕━━┈⊷
┃◈╭─────────────·๏
┃◈┃• 1. Download Menu      
┃◈┃• 2. Converter Menu        
┃◈┃• 3. AI Menu  
┃◈┃• 4. Tools Menu  
┃◈┃• 5. Group Menu 
┃◈┃• 6. Search Menu   
┃◈┃• 7. Main Menu
┃◈┃• 8. Owner Menu 
┃◈┃• 9. Stalk Menu     
┃◈┃• update
┃◈└───────────┈⊷
╰──────────────┈⊷
> *Reply with the number (1-9)*`;

    // Function to get menu image
    const getMenuImage = async () => {
      if (config.MENU_IMAGE && config.MENU_IMAGE.trim() !== '') {
        try {
          const response = await axios.get(config.MENU_IMAGE, { responseType: 'arraybuffer' });
          return Buffer.from(response.data, 'binary');
        } catch (error) {
          console.error('Error fetching menu image from URL, falling back to local image:', error);
          return fs.readFileSync('./media/khan.jpg');
        }
      } else {
        return fs.readFileSync('./media/khan.jpg');
      }
    };

    const menuImage = await getMenuImage();

    const sentMessage = await Matrix.sendMessage(m.from, {
      image: menuImage,
      caption: mainMenu,
      contextInfo: {
        mentionedJid: [m.sender],
        forwardingScore: 999,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
          newsletterJid: '120363398040175935@newsletter',
          newsletterName: "Vectra-XMD",
          serverMessageId: 143
        }
      }
    }, {
      quoted: m
    });

    // Send audio after sending the menu
    await Matrix.sendMessage(m.from, {
      audio: { url: 'https://github.com//raw/refs/heads/main/autovoice/menunew.m4a' },
      mimetype: 'audio/mp4',
      ptt: true
    }, { quoted: m });

    // Wait for one reply to this menu. The helper filters by chat, sender and
    // quoted menu ID, and always removes its listener after reply or timeout.
    const selection = await waitForMenuReply(Matrix, {
      chatJid: m.from,
      senderJid: m.sender,
      stanzaId: sentMessage.key.id,
      timeoutMs: 60_000
    });
    if (!selection) return;
    const { message: receivedMessage, text: receivedText } = selection;

      let menuResponse;
      let menuTitle;
      
      switch (receivedText) {
        case "1":
          menuTitle = "Download Menu";
          menuResponse = `*Downloads*\n• dl-tiktok\n• fb-dl\n• insta-dl\n• dl-ringtone\n• play\n• play2`;
          break;
          case "2":
          menuTitle = "Converter Menu";
          menuResponse = `*Converters*\n• audioeffect\n• dbinary\n• ebinary\n• emojimix\n• sticker\n• hd\n• take\n• romovebg`;
          break;
          case "3":
          menuTitle = "AI Menu";
          menuResponse = `*AI tools*\n• gemini\n• gpt\n• gimage`;
          break;
          case "4":
          menuTitle = "Tools Menu";
          menuResponse = `*Tools*\n• cal\n• crick\n• qrgenerater\n• readqr\n• flirt`;
          break;
          case "5":
          menuTitle = "Group Menu";
          menuResponse = `*Group tools*\n• promote\n• demote\n• remove\n• hidetag\n• tagall\n• setdesc\n• setgroupname`;
          break;
          case "6":
          menuTitle = "Search Menu";
          menuResponse = `*Search*\n• gimage\n• imdb\n• lyrics\n• play`;
          break;
          case "7":
          menuTitle = "Main Menu";
          menuResponse = `*Main commands*\n• ping\n• alive\n• menu\n• main-menu`;
          break;
          case "8":
          menuTitle = "Owner Menu";
          menuResponse = `*Session owner commands*\n• mode public/private\n• setprefix <prefix>\n• report <message>\n\nOwner contact must be configured in this session for report forwarding.`;
          break;
          case "9":
          menuTitle = "Stalk Menu";
          menuResponse = `*Lookup tools*\n• githubstalk\n• gpinfo`;
          break;
          default:
          menuTitle = "Invalid Choice";
          menuResponse = "*Invalid Reply Please Reply With A Number Between 1 to 9*";
      }

      // Format the full response with title and description
      const fullResponse = `
╭━━━〔 *${config.BOT_NAME} - ${menuTitle}* 〕━━━┈⊷
┃★╭──────────────
┃★│• Owner : *${config.OWNER_NAME}*
┃★│• User : *${m.pushName}*
┃★│• Prefix : [${prefix}]
┃★│• Version : *3.1.0*
┃★╰──────────────
╰━━━━━━━━━━━━━━━┈⊷

${menuResponse}

> Vectra-XMD`;

      // Send the response with image and context info
      await Matrix.sendMessage(m.from, {
        image: menuImage,
        caption: fullResponse,
        contextInfo: {
          mentionedJid: [m.sender],
          forwardingScore: 999,
          isForwarded: true,
          forwardedNewsletterMessageInfo: {
            newsletterJid: '120363398040175935@newsletter',
            newsletterName: "Vectra-XMD",
            serverMessageId: 143
          }
        }
      }, {
        quoted: receivedMessage
      });
  }
};

export default menu;
