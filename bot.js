const fs = require("fs");
const { Client, GatewayIntentBits, SlashCommandBuilder, Events, MessageFlags } = require("discord.js");

const MODES = ["Sword","Axe","UHC","Pot","NethPot","SMP","Crystal","Mace","Spear Mace"];
const TIERS = ["LT5","HT5","LT4","HT4","LT3","HT3","LT2","HT2","LT1","HT1"];
const COOLDOWN = 30 * 24 * 60 * 60 * 1000;
const DB = process.env.DB_FILE || "data.json";
const SITE = process.env.PLAYERS_FILE || "players.js";

const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, "utf8")) : { players: {}, queue: {}, log: [] };

function write(file, text) {
  fs.writeFileSync(file + ".tmp", text);
  fs.renameSync(file + ".tmp", file);
}
function save() {
  write(DB, JSON.stringify(db, null, 2));
  const list = Object.values(db.players)
    .filter(p => Object.keys(p.tiers).length)
    .map(p => ({ name: p.ign, tiers: p.tiers }));
  write(SITE, "const PLAYERS = " + JSON.stringify(list, null, 2) + ";\n");
}

const choices = list => list.map(x => ({ name: x, value: x }));
const commands = [
  new SlashCommandBuilder().setName("register").setDescription("Apna IGN register karo")
    .addStringOption(o => o.setName("ign").setDescription("Minecraft name").setRequired(true)),
  new SlashCommandBuilder().setName("queue").setDescription("Test queue join karo")
    .addStringOption(o => o.setName("mode").setDescription("Gamemode").setRequired(true).addChoices(...choices(MODES))),
  new SlashCommandBuilder().setName("result").setDescription("Test result daalo (testers only)")
    .addUserOption(o => o.setName("player").setDescription("Player").setRequired(true))
    .addStringOption(o => o.setName("mode").setDescription("Gamemode").setRequired(true).addChoices(...choices(MODES)))
    .addStringOption(o => o.setName("tier").setDescription("Tier").setRequired(true).addChoices(...choices(TIERS)))
    .addStringOption(o => o.setName("proof").setDescription("Recording link").setRequired(true))
    .addUserOption(o => o.setName("tester2").setDescription("HT3 ya upar ke liye zaroori")),
  new SlashCommandBuilder().setName("tier").setDescription("Kisi player ke tiers dekho")
    .addUserOption(o => o.setName("player").setDescription("Player").setRequired(true)),
].map(c => c.setDMPermission(false).toJSON());

async function handle(i) {
  const no = content => i.reply({ content, flags: MessageFlags.Ephemeral });
  const id = i.user.id;

  if (i.commandName === "register") {
    const ign = i.options.getString("ign").trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(ign)) return no("IGN 3-16 letters, numbers ya _ ka hona chahiye.");
    if (Object.entries(db.players).some(([k, p]) => k !== id && p.ign.toLowerCase() === ign.toLowerCase()))
      return no("Ye IGN already registered hai. Staff se baat karo.");
    const old = db.players[id];
    if (old && Object.keys(old.tiers).length) return no("Tier milne ke baad IGN sirf staff badal sakta hai.");
    db.players[id] = { ign, tiers: {}, tested: {} };
    save();
    return no(`Registered: **${ign.replace(/_/g, "\\_")}**`);
  }

  if (i.commandName === "queue") {
    const mode = i.options.getString("mode");
    const p = db.players[id];
    if (!p) return no("Pehle /register karo.");
    const left = (p.tested[mode] || 0) + COOLDOWN - Date.now();
    if (left > 0) return no(`Retest ${Math.ceil(left / 86400000)} din baad.`);
    const q = (db.queue[mode] ||= []);
    if (!q.includes(id)) q.push(id);
    save();
    return i.reply({ content: `<@${id}> ${mode} queue mein, number **${q.indexOf(id) + 1}**`, allowedMentions: { parse: [] } });
  }

  if (i.commandName === "result") {
    const isTester = m => m?.roles?.cache.some(r => r.name === "Tester");
    if (!isTester(i.member)) return no("Sirf Tester role wale result daal sakte hain.");
    const user = i.options.getUser("player");
    const mode = i.options.getString("mode");
    const tier = i.options.getString("tier");
    const proof = i.options.getString("proof").trim();
    const second = i.options.getUser("tester2");
    const p = db.players[user.id];
    if (!p) return no("Player registered nahi hai.");
    if (user.id === id) return no("Khud ko test nahi kar sakte.");
    if (!/^https:\/\/\S+$/.test(proof)) return no("Proof mein https link do.");
    if ((p.tested[mode] || 0) + COOLDOWN > Date.now()) return no("Is mode mein 30 din ka cooldown chal raha hai.");
    if (TIERS.indexOf(tier) >= TIERS.indexOf("HT3")) {
      if (!second || second.id === id || second.id === user.id || !isTester(i.options.getMember("tester2")))
        return no("HT3 ya upar ke liye doosra Tester (tester2) chahiye.");
    }
    p.tiers[mode] = tier;
    p.tested[mode] = Date.now();
    db.queue[mode] = (db.queue[mode] || []).filter(x => x !== user.id);
    db.log.push({ player: user.id, mode, tier, proof, testers: [id, second?.id].filter(Boolean), at: new Date().toISOString() });
    save();
    return i.reply({ content: `🏆 <@${user.id}> ko **${mode} ${tier}** mila\nTester: <@${id}>${second ? ` + <@${second.id}>` : ""}\nProof: ${proof}`, allowedMentions: { users: [user.id] } });
  }

  if (i.commandName === "tier") {
    const p = db.players[i.options.getUser("player").id];
    if (!p) return no("Player registered nahi hai.");
    const t = Object.entries(p.tiers).map(([m, v]) => `${m}: **${v}**`).join("\n") || "Abhi koi tier nahi.";
    return no(`**${p.ign.replace(/_/g, "\\_")}**\n${t}`);
  }
}

module.exports = { handle, db };

if (require.main === module) {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.once(Events.ClientReady, async c => {
    await c.application.commands.set(commands, process.env.GUILD_ID);
    save();
    console.log("Online:", c.user.tag);
  });
  client.on(Events.InteractionCreate, i => {
    if (i.isChatInputCommand()) handle(i).catch(console.error);
  });
  client.login(process.env.TOKEN);
}
