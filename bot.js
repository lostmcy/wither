const fs = require("fs");
const { Client, GatewayIntentBits, SlashCommandBuilder, Events, MessageFlags, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
  TextInputBuilder, TextInputStyle, PermissionFlagsBits: P } = require("discord.js");

const MODES = ["Sword","Axe","UHC","Pot","NethPot","SMP","Crystal","Mace","Spear Mace","Dia SMP"];
const EMOJI = ["⚔️","🪓","🍎","🧪","🔥","🛡️","💎","🔨","🔱","💠"];
const TIERS = ["LT5","HT5","LT4","HT4","LT3","HT3","LT2","HT2","LT1","HT1"];
const REGIONS = ["NA","EU","AS","AU","SA"];
const COOLDOWN = 30 * 24 * 60 * 60 * 1000;
const DB = process.env.DB_FILE || "data.json";
const SITE = process.env.PLAYERS_FILE || "players.js";

const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, "utf8")) : { players: {}, log: [] };
db.tickets ||= {};
const opening = new Set();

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
  new SlashCommandBuilder().setName("register").setDescription("Register your Minecraft username")
    .addStringOption(o => o.setName("ign").setDescription("Minecraft username").setRequired(true)),
  new SlashCommandBuilder().setName("result").setDescription("Post a test result (testers only)")
    .addUserOption(o => o.setName("player").setDescription("Player").setRequired(true))
    .addStringOption(o => o.setName("mode").setDescription("Game mode").setRequired(true).addChoices(...choices(MODES)))
    .addStringOption(o => o.setName("tier").setDescription("Tier earned").setRequired(true).addChoices(...choices(TIERS)))
    .addStringOption(o => o.setName("proof").setDescription("Recording link").setRequired(true))
    .addUserOption(o => o.setName("tester2").setDescription("Required for HT3 and above")),
  new SlashCommandBuilder().setName("tier").setDescription("View a player's tiers")
    .addUserOption(o => o.setName("player").setDescription("Player").setRequired(true)),
  new SlashCommandBuilder().setName("panel").setDescription("Send the test request panel (admin)")
    .setDefaultMemberPermissions(P.ManageGuild),
].map(c => c.setDMPermission(false).toJSON());

const esc = s => s.replace(/_/g, "\\_");
const secret = i => content => i.reply({ content, flags: MessageFlags.Ephemeral });
const isTester = m => m?.roles?.cache.some(r => r.name === "Tester");
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const button = (id, label, emoji, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);

function panel() {
  const embed = new EmbedBuilder().setColor(0x8b5cf6).setTitle("⚔️ Wither Tiers | Test Request")
    .setDescription("**Step 1:** Click 📝 **Register** and enter your username and region.\n**Step 2:** Click a game mode to open your test ticket.\n\nYou can only test one game mode at a time.\nFalse information will result in a denied test.");
  const buttons = MODES.map((m, n) => button("t:" + m, m, EMOJI[n], ButtonStyle.Success));
  const rows = [row(button("reg", "Register / Update Profile", "📝", ButtonStyle.Primary))];
  for (let n = 0; n < buttons.length; n += 5) rows.push(row(...buttons.slice(n, n + 5)));
  return { embeds: [embed], components: rows };
}

function form() {
  const field = (id, label, max) => row(new TextInputBuilder().setCustomId(id).setLabel(label)
    .setStyle(TextInputStyle.Short).setMaxLength(max).setRequired(true));
  return new ModalBuilder().setCustomId("regm").setTitle("Register Profile")
    .addComponents(field("ign", "Minecraft username", 16), field("region", "Region: NA, EU, AS, AU, SA", 2));
}

function register(i, ign, region) {
  const no = secret(i), id = i.user.id;
  if (!/^[A-Za-z0-9_]{3,16}$/.test(ign)) return no("Username must be 3-16 letters, numbers or _.");
  if (region !== undefined && !REGIONS.includes(region)) return no("Region must be NA, EU, AS, AU or SA.");
  if (Object.entries(db.players).some(([k, p]) => k !== id && p.ign.toLowerCase() === ign.toLowerCase()))
    return no("This username is already registered. Please contact staff.");
  const p = db.players[id] || { tiers: {}, tested: {} };
  if (Object.keys(p.tiers).length && p.ign !== ign) return no("Only staff can change your username after you have a tier.");
  p.ign = ign;
  if (region) p.region = region;
  db.players[id] = p;
  save();
  return no(`Registered: **${esc(ign)}**${p.region ? ` (${p.region})` : ""}`);
}

async function openTicket(i, mode) {
  const no = secret(i), id = i.user.id, guild = i.guild;
  const p = db.players[id];
  if (!p) return no("Please register first.");
  const old = db.tickets[id];
  if (old && guild.channels.cache.has(old.channel))
    return no(`You already have an open ticket: <#${old.channel}>. Only one game mode at a time.`);
  const left = (p.tested[mode] || 0) + COOLDOWN - Date.now();
  if (left > 0) return no(`You can retest ${mode} in ${Math.ceil(left / 86400000)} days.`);
  const tester = guild.roles.cache.find(r => r.name === "Tester");
  if (!tester) return no("Staff need to create a role named Tester first.");
  if (opening.has(id)) return no("Your ticket is being created.");
  opening.add(id);
  try {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const allow = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory];
    const category = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name.toLowerCase().includes("ticket"));
    const channel = await guild.channels.create({
      name: `${p.ign}-${mode}`.toLowerCase().replace(/ /g, "-"),
      type: ChannelType.GuildText,
      parent: category?.id,
      permissionOverwrites: [
        { id: guild.id, deny: [P.ViewChannel] },
        { id, allow }, { id: tester.id, allow }, { id: i.client.user.id, allow },
      ],
    });
    db.tickets[id] = { channel: channel.id, mode };
    save();
    await channel.send({
      content: `<@${id}> <@&${tester.id}>`,
      embeds: [new EmbedBuilder().setColor(0x8b5cf6).setTitle(`${mode} Test`)
        .setDescription(`**Username:** ${esc(p.ign)}\n**Region:** ${p.region || "N/A"}\n**Current tier:** ${p.tiers[mode] || "N/A"}\n\nPlease wait for a tester.`)],
      components: [row(button("close", "Close Ticket", "🔒", ButtonStyle.Danger))],
      allowedMentions: { users: [id], roles: [tester.id] },
    });
    await i.editReply(`Ticket created: <#${channel.id}>`);
  } finally {
    opening.delete(id);
  }
}

async function closeTicket(i) {
  const owner = Object.keys(db.tickets).find(k => db.tickets[k].channel === i.channelId);
  if (!owner) return secret(i)("This is not an open ticket.");
  if (i.user.id !== owner && !isTester(i.member) && !i.memberPermissions?.has(P.ManageGuild))
    return secret(i)("Only the player or a tester can close this ticket.");
  delete db.tickets[owner];
  save();
  await secret(i)("Closing ticket...");
  await i.channel.delete();
}

async function tierRole(guild, member, mode, tier) {
  try {
    const name = `${mode} ${tier}`;
    const role = guild.roles.cache.find(r => r.name === name) || await guild.roles.create({ name });
    const old = member.roles.cache.filter(r => r.name !== name && TIERS.some(t => r.name === `${mode} ${t}`));
    for (const r of old.values()) await member.roles.remove(r);
    await member.roles.add(role);
    return `✅ Assigned ${name} role`;
  } catch (e) {
    console.error(e);
    return "⚠️ Could not assign role (check bot permissions)";
  }
}

async function result(i) {
  const no = secret(i), id = i.user.id;
  if (!isTester(i.member)) return no("Only testers can post results.");
  const user = i.options.getUser("player");
  const mode = i.options.getString("mode");
  const tier = i.options.getString("tier");
  const proof = i.options.getString("proof").trim();
  const second = i.options.getUser("tester2");
  const p = db.players[user.id];
  if (!p) return no("This player is not registered.");
  if (user.id === id) return no("You cannot test yourself.");
  if (!/^https:\/\/\S+$/.test(proof)) return no("Proof must be an https link.");
  if ((p.tested[mode] || 0) + COOLDOWN > Date.now()) return no("This mode is on a 30 day cooldown.");
  if (TIERS.indexOf(tier) >= TIERS.indexOf("HT3") &&
      (!second || second.id === id || second.id === user.id || !isTester(i.options.getMember("tester2"))))
    return no("HT3 and above needs a second tester (tester2).");

  const before = p.tiers[mode] || "N/A";
  p.tiers[mode] = tier;
  p.tested[mode] = Date.now();
  const testers = [id, second?.id].filter(Boolean);
  db.log.push({ player: user.id, mode, tier, proof, testers, at: new Date().toISOString() });
  save();
  await i.deferReply({ flags: MessageFlags.Ephemeral });

  const roleText = await tierRole(i.guild, i.options.getMember("player"), mode, tier);
  const field = (name, value) => ({ name, value });
  const embed = new EmbedBuilder().setColor(0x8b5cf6).setTitle(`${p.ign}'s Test Results 🏆`)
    .setThumbnail(`https://mc-heads.net/avatar/${p.ign}/128`)
    .addFields(field("Player:", `<@${user.id}>`), field("Player Name:", esc(p.ign)),
      field("Tester Name:", testers.map(t => `<@${t}>`).join(" + ")), field("Rank Before:", before),
      field("Rank Earned:", tier), field("Game Mode:", mode), field("Tier Role:", roleText), field("Proof:", proof))
    .setFooter({ text: "Wither Tiers Ranking" }).setTimestamp();
  const channel = i.guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.name.endsWith("results")) || i.channel;
  try {
    const msg = await channel.send({ content: `<@${user.id}>`, embeds: [embed], allowedMentions: { users: [user.id] } });
    await i.editReply(`Result posted in <#${channel.id}>`);
    for (const e of ["👑","🎉","😱","😭","😂","💀"]) await msg.react(e);
  } catch (e) {
    console.error(e);
    await i.editReply("Result saved, but I could not post or react in the results channel.");
  }
}

async function handle(i) {
  if (i.commandName === "register") return register(i, i.options.getString("ign").trim());
  if (i.commandName === "result") return result(i);
  if (i.commandName === "panel") {
    if (!i.memberPermissions?.has(P.ManageGuild)) return secret(i)("Admins only.");
    return i.reply(panel());
  }
  if (i.commandName === "tier") {
    const p = db.players[i.options.getUser("player").id];
    if (!p) return secret(i)("This player is not registered.");
    const t = Object.entries(p.tiers).map(([m, v]) => `${m}: **${v}**`).join("\n") || "No tiers yet.";
    return secret(i)(`**${esc(p.ign)}**\n${t}`);
  }
}

async function component(i) {
  if (i.isModalSubmit() && i.customId === "regm") {
    const get = k => i.fields.getTextInputValue(k).trim();
    return register(i, get("ign"), get("region").toUpperCase());
  }
  if (!i.isButton()) return;
  if (i.customId === "reg") return i.showModal(form());
  if (i.customId === "close") return closeTicket(i);
  if (i.customId.startsWith("t:")) return openTicket(i, i.customId.slice(2));
}

async function fail(i, e) {
  console.error(e);
  const content = "Something went wrong. Please tell staff to check the bot permissions.";
  try {
    if (i.deferred) await i.editReply(content);
    else if (!i.replied) await secret(i)(content);
  } catch {}
}

module.exports = { handle, component, panel, form, db };

if (require.main === module) {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.once(Events.ClientReady, async c => {
    for (const g of process.env.GUILD_ID.split(",")) await c.application.commands.set(commands, g.trim());
    save();
    console.log("Online:", c.user.tag);
  });
  client.on(Events.InteractionCreate, i => {
    (i.isChatInputCommand() ? handle(i) : component(i)).catch(e => fail(i, e));
  });
  client.login(process.env.TOKEN);
}
