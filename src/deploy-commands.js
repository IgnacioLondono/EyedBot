const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;
const {
    DISABLED_SLASH_COMMANDS,
    resolveSlashPayloadsForRegister
} = require('./utils/slash-command-limit');

if (!token) {
    console.error('❌ Falta DISCORD_TOKEN en .env');
    process.exit(1);
}
if (!clientId) {
    console.error('❌ Falta CLIENT_ID en .env');
    process.exit(1);
}
if (!guildId) {
    console.error('❌ Falta GUILD_ID en .env');
    process.exit(1);
}

const MUSIC_ENABLED = (process.env.MUSIC_ENABLED || 'false').toLowerCase() === 'true';
const LAVALINK_ENABLED = (process.env.LAVALINK_ENABLED || 'false').toLowerCase() === 'true';
const REGISTER_MUSIC = MUSIC_ENABLED && LAVALINK_ENABLED;
const commands = [];
const byName = new Map();
const commandsPath = path.join(__dirname, 'commands');
const commandFolders = fs.readdirSync(commandsPath);

for (const folder of commandFolders) {
    if (folder.toLowerCase() === 'music') {
        continue;
    }

    const folderPath = path.join(commandsPath, folder);
    const commandFiles = fs.readdirSync(folderPath).filter(file => file.endsWith('.js'));

    for (const file of commandFiles) {
        const filePath = path.join(folderPath, file);
        const command = require(filePath);
        if (!('data' in command && 'execute' in command)) continue;
        if (DISABLED_SLASH_COMMANDS.has(command.data.name)) continue;

        // Evita registrar nombres duplicados por accidente.
        byName.set(command.data.name, command.data.toJSON());
    }
}

if (REGISTER_MUSIC) {
    const musicDir = path.join(commandsPath, 'music');
    if (fs.existsSync(musicDir)) {
        const musicFiles = fs.readdirSync(musicDir).filter((f) => f.endsWith('.js') && !f.startsWith('_'));
        for (const file of musicFiles) {
            try {
                const command = require(path.join(musicDir, file));
                if (!('data' in command && 'execute' in command)) continue;
                if (DISABLED_SLASH_COMMANDS.has(command.data.name)) continue;
                byName.set(command.data.name, command.data.toJSON());
            } catch (error) {
                console.error(`⚠️ Error cargando comando música ${file}:`, error?.message || error);
            }
        }
    }
}

commands.push(...resolveSlashPayloadsForRegister([...byName.values()]));

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
    try {
        console.log(`🔄 Registrando ${commands.length} comandos en guild ${guildId}...`);

        // PUT reemplaza todos los comandos del guild de una vez (no vaciar antes).
        const guildData = await rest.put(
            Routes.applicationGuildCommands(clientId, guildId),
            { body: commands }
        );
        console.log(`✅ Guild actualizado: ${guildData.length} comandos.`);

        await rest.put(Routes.applicationCommands(clientId), { body: [] }).catch((err) => {
            console.warn('⚠️ No se pudieron limpiar comandos globales:', err?.message || err);
        });

        console.log('🧹 Comandos globales limpiados (guild intacto).');
    } catch (error) {
        if (error?.status === 401) {
            console.error('❌ 401 Unauthorized: token invalido o regenerado.');
        }
        console.error('❌ Error al registrar comandos:', error);
        process.exit(1);
    }
})();
