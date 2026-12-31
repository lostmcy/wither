// WITHERTIERS — Discord.js v14
// Install: npm install discord.js dotenv
// .env: TOKEN=YOUR_BOT_TOKEN
//      CLIENT_ID=YOUR_APPLICATION_ID
//      GUILD_ID=YOUR_SERVER_ID

require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");

const {
  Client,
  GatewayIntentBits,
  Events,
  SlashCommandBuilder,
  REST,
  Routes,
  MessageFlags,
  ChannelType,
  PermissionFlagsBits: P,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require("discord.js");

// ======================================================
// CONFIG
// ======================================================

const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;

const GUILD_IDS = (process.env.GUILD_ID || "")
  .split(",")
  .map(x => x.trim())
  .filter(Boolean);

const DB_FILE = path.join(__dirname, "data.json");

const TESTER_ROLE = "Tester";
const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

const RESULTS_CHANNEL_ENDS_WITH = "results";

// Add your custom emoji names here.
// Example: "NethPot": "nethpot"
// Keep null to use the fallback emoji.

const MODE_EMOJIS = {
  NethPot: "1588074822401925130",
  Pot: "1588074445715800234",
  SMP: "1588072170880245790",
  UHC: "1588074577551171654",
  Mace: "1588072111287836682",
  Sword: "1588071799797846127",
  Axe: "1588074674703564931",
  Crystal: "1588075493218062436",
  "Spear Mace": "1588076323912552470",
  "Dia SMP": "1588076601197994014"
};

const FALLBACK_EMOJIS = {
  NethPot: "🔥",
  Pot: "🧪",
  SMP: "🛡️",
  UHC: "🍎",
  Mace: "🔨",
  Sword: "⚔️",
  Axe: "🪓",
  Crystal: "💎",
  "Spear Mace": "🔱",
  "Dia SMP": "💠"
};

// Set channel IDs to enable these features.
// Leave null to disable.

const WELCOME_CHANNEL_ID = null;
const LEAVE_CHANNEL_ID = null;
const LOG_CHANNEL_ID = null;

const WELCOME_TEXT = "Welcome {user} to **{server}**!";
const LEAVE_TEXT = "{tag} left the server.";

// AutoMod configuration

const AUTOMOD = {
  enabled: true,
  maxMessages: 6,
  intervalMs: 7000,
  duplicateLimit: 4,
  blockInvites: true,
  blockLinks: false,
  mentionLimit: 5,
  timeoutMinutes: 5
};

// ======================================================
// TIER SYSTEM
// ======================================================

const MODES = [
  "NethPot",
  "Pot",
  "SMP",
  "UHC",
  "Mace",
  "Sword",
  "Axe",
  "Crystal",
  "Spear Mace",
  "Dia SMP"
];

const TIERS = [
  "LT5",
  "HT5",
  "LT4",
  "HT4",
  "LT3",
  "HT3",
  "LT2",
  "HT2",
  "LT1",
  "HT1"
];

const REGIONS = ["NA", "EU", "AS", "AU", "SA"];

const PURPLE = 0x8b5cf6;

// ======================================================
// DATABASE
// ======================================================

function emptyDB() {
  return {
    players: {},
    tickets: {},
    history: [],
    warnings: {}
  };
}

let db;

try {
  db = fs.existsSync(DB_FILE)
    ? JSON.parse(fs.readFileSync(DB_FILE, "utf8"))
    : emptyDB();
} catch (error) {
  console.error("Could not read data.json:", error);
  process.exit(1);
}

db.players ||= {};
db.tickets ||= {};
db.history ||= [];
db.warnings ||= [];

for (const player of Object.values(db.players)) {
  player.tiers ||= {};
  player.tested ||= {};
  player.points ||= 0;
  player.modeStats ||= {};
  player.registeredAt ||= Date.now();

  for (const mode of MODES) {
    player.modeStats[mode] ||= {
      wins: 0,
      losses: 0,
      points: 0
    };
  }
}

function saveDB() {
  const temporaryFile = DB_FILE + ".tmp";

  fs.writeFileSync(
    temporaryFile,
    JSON.stringify(db, null, 2)
  );

  fs.renameSync(temporaryFile, DB_FILE);
}

function playerOf(id) {
  const player = db.players[id];

  if (!player) return null;

  player.tiers ||= {};
  player.tested ||= {};
  player.points ||= 0;
  player.modeStats ||= {};

  for (const mode of MODES) {
    player.modeStats[mode] ||= {
      wins: 0,
      losses: 0,
      points: 0
    };
  }

  return player;
}

// ======================================================
// GENERAL HELPERS
// ======================================================

const ephemeral = (interaction, content) =>
  interaction.reply({
    content,
    flags: MessageFlags.Ephemeral
  });

const choices = values =>
  values.map(value => ({
    name: value,
    value
  }));

const isTester = member =>
  !!member?.roles?.cache?.some(
    role => role.name === TESTER_ROLE
  );

const isStaff = member =>
  member?.permissions?.has(P.ManageGuild) ||
  member?.permissions?.has(P.Administrator);

function row(...components) {
  return new ActionRowBuilder().addComponents(...components);
}

function makeButton(id, label, emoji, style = ButtonStyle.Secondary) {
  return new ButtonBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setEmoji(emoji)
    .setStyle(style);
}

function modeEmoji(guild, mode) {
  const wantedName = MODE_EMOJIS[mode];
const emojiById = guild?.emojis?.cache?.get(wantedName);
if (emojiById) {
  return {
    id: emojiById.id,
    name: emojiById.name,
    animated: emojiById.animated
  };
}

  if (wantedName) {
    const emoji = guild?.emojis?.cache?.find(
      item => item.name === wantedName
    );

    if (emoji) {
      return {
        id: emoji.id,
        name: emoji.name,
        animated: emoji.animated
      };
    }
  }

  return FALLBACK_EMOJIS[mode] || "🎮";
}

function testerRole(guild) {
  return guild.roles.cache.find(
    role => role.name === TESTER_ROLE
  );
}

async function logTo(guild, message) {
  if (!LOG_CHANNEL_ID) return;

  const channel = await guild.channels
    .fetch(LOG_CHANNEL_ID)
    .catch(() => null);

  if (channel?.isTextBased()) {
    await channel.send({
      content: message,
      allowedMentions: { parse: [] }
    }).catch(() => {});
  }
}

// ======================================================
// REGISTRATION MODAL
// ======================================================

function registrationModal() {
  return new ModalBuilder()
    .setCustomId("wt:register-modal")
    .setTitle("Register WitherTiers Profile")
    .addComponents(
      row(
        new TextInputBuilder()
          .setCustomId("ign")
          .setLabel("Minecraft username")
          .setStyle(TextInputStyle.Short)
          .setMinLength(3)
          .setMaxLength(16)
          .setRequired(true)
      ),
      row(
        new TextInputBuilder()
          .setCustomId("region")
          .setLabel("Region: NA, EU, AS, AU, SA")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(2)
          .setRequired(true)
      )
    );
}

// ======================================================
// EMBED BUILDER MODAL
// ======================================================

function embedModal() {
  return new ModalBuilder()
    .setCustomId("wt:embed-modal")
    .setTitle("Embed Builder")
    .addComponents(
      row(
        new TextInputBuilder()
          .setCustomId("title")
          .setLabel("Title (optional)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(256)
          .setRequired(false)
      ),
      row(
        new TextInputBuilder()
          .setCustomId("description")
          .setLabel("Description")
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(3500)
          .setRequired(true)
      ),
      row(
        new TextInputBuilder()
          .setCustomId("color")
          .setLabel("Hex color, e.g. #8b5cf6")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(7)
          .setRequired(false)
      ),
      row(
        new TextInputBuilder()
          .setCustomId("footer")
          .setLabel("Footer (optional)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(2048)
          .setRequired(false)
      ),
      row(
        new TextInputBuilder()
          .setCustomId("image")
          .setLabel("Image URL (optional)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(500)
          .setRequired(false)
      )
    );
}

// ======================================================
// TEST REQUEST PANEL
// ======================================================

function requestPanel(guild) {
  const embed = new EmbedBuilder()
    .setColor(PURPLE)
    .setTitle("⚔️ WitherTiers | Test Request")
    .setDescription(
      "**Step 1:** Register your Minecraft username and region.\n" +
      "**Step 2:** Select a gamemode to open a private test ticket.\n\n" +
      "• One open ticket per player.\n" +
      "• 30-day cooldown per gamemode."
    );

  const components = [
    row(
      makeButton(
        "wt:register",
        "Register / Update Profile",
        "📝",
        ButtonStyle.Primary
      )
    )
  ];

  const buttons = MODES.map(mode =>
    new ButtonBuilder()
      .setCustomId("wt:mode:" + mode)
      .setLabel(mode)
      .setEmoji(modeEmoji(guild, mode))
      .setStyle(ButtonStyle.Success)
  );

  for (let i = 0; i < buttons.length; i += 5) {
    components.push(row(...buttons.slice(i, i + 5)));
  }

  return {
    embeds: [embed],
    components
  };
}

// ======================================================
// PLAYER PROFILE EMBED
// ======================================================

function buildProfileEmbed(guild, user, player) {
  const lines = MODES.map(mode =>
    `${modeEmoji(guild, mode)} **${mode}** — ${player.tiers[mode] || "Unranked"}`
  ).join("\n");

  return new EmbedBuilder()
    .setColor(PURPLE)
    .setTitle(`${player.ign}'s WitherTiers Profile`)
    .setThumbnail(
      `https://mc-heads.net/avatar/${encodeURIComponent(player.ign)}/128`
    )
    .setDescription(
      `**Player:** ${user}\n` +
      `**Region:** ${player.region || "N/A"}\n` +
      `**Total Points:** **${player.points || 0}**\n\n` +
      lines
    )
    .setFooter({
      text: "WitherTiers • Points = total rounds won"
    });
}

// ======================================================
// LEADERBOARD SORTING
// ======================================================

function overallSort(region) {
  return Object.entries(db.players)
    .filter(([, player]) =>
      player.ign &&
      (!region || player.region === region)
    )
    .sort((a, b) => {
      const pA = a[1];
      const pB = b[1];

      const winsA = Object.values(pA.modeStats || {})
        .reduce((sum, stat) => sum + (stat.wins || 0), 0);

      const winsB = Object.values(pB.modeStats || {})
        .reduce((sum, stat) => sum + (stat.wins || 0), 0);

      const lossesA = Object.values(pA.modeStats || {})
        .reduce((sum, stat) => sum + (stat.losses || 0), 0);

      const lossesB = Object.values(pB.modeStats || {})
        .reduce((sum, stat) => sum + (stat.losses || 0), 0);

      return (
        (pB.points || 0) - (pA.points || 0) ||
        winsB - winsA ||
        lossesA - lossesB ||
        (pA.registeredAt || 0) - (pB.registeredAt || 0)
      );
    });
}

// ======================================================
// SLASH COMMAND OPTION HELPER
// ======================================================

function addStringOption(name, description, required = true) {
  return option =>
    option
      .setName(name)
      .setDescription(description)
      .setRequired(required);
}

function addUserOption(name, description, required = true) {
  return option =>
    option
      .setName(name)
      .setDescription(description)
      .setRequired(required);
}

// ======================================================
// SLASH COMMAND DEFINITIONS
// ======================================================

const commands = [

  // Registration
  new SlashCommandBuilder()
    .setName("register")
    .setDescription("Register your Minecraft username")
    .addStringOption(
      addStringOption("ign", "Minecraft username")
    )
    .addStringOption(
      option =>
        addStringOption("region", "Your region")(option)
          .addChoices(...choices(REGIONS))
    ),

  // Profile
  new SlashCommandBuilder()
    .setName("profile")
    .setDescription("View a public player profile")
    .addUserOption(
      addUserOption("player", "Player to view", false)
    ),

  // Tier
  new SlashCommandBuilder()
    .setName("tier")
    .setDescription("View a player's tiers")
    .addUserOption(
      addUserOption("player", "Player")
    ),

  // Compare
  new SlashCommandBuilder()
    .setName("compare")
    .setDescription("Compare two players")
    .addUserOption(
      addUserOption("player1", "First player")
    )
    .addUserOption(
      addUserOption("player2", "Second player")
    ),

  // Overall leaderboard
  new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("Overall points leaderboard")
    .addStringOption(
      option =>
        addStringOption("region", "Optional region filter", false)(option)
          .addChoices(...choices(REGIONS))
    ),

  // Gamemode leaderboard
  new SlashCommandBuilder()
    .setName("rank")
    .setDescription("Gamemode leaderboard")
    .addStringOption(
      option =>
        addStringOption("mode", "Gamemode")(option)
          .addChoices(...choices(MODES))
    )
    .addStringOption(
      option =>
        addStringOption("region", "Optional region filter", false)(option)
          .addChoices(...choices(REGIONS))
    ),

  // Test history
  new SlashCommandBuilder()
    .setName("history")
    .setDescription("View test history")
    .addUserOption(
      addUserOption("player", "Player", false)
    ),

  // Result submission — no proof URL
  new SlashCommandBuilder()
    .setName("result")
    .setDescription("Submit a test result")
    .addUserOption(
      addUserOption("player", "Player")
    )
    .addStringOption(
      option =>
        addStringOption("mode", "Gamemode")(option)
          .addChoices(...choices(MODES))
    )
    .addStringOption(
      option =>
        addStringOption("tier", "Tier earned")(option)
          .addChoices(...choices(TIERS))
    )
    .addIntegerOption(option =>
      option
        .setName("wins")
        .setDescription("Rounds won")
        .setRequired(true)
        .setMinValue(0)
        .setMaxValue(10000)
    )
    .addIntegerOption(option =>
      option
        .setName("losses")
        .setDescription("Rounds lost")
        .setRequired(true)
        .setMinValue(0)
        .setMaxValue(10000)
    )
    .addUserOption(
      addUserOption(
        "tester2",
        "Second tester (required for HT3 and above)",
        false
      )
    ),

  // Panels
  new SlashCommandBuilder()
    .setName("panel")
    .setDescription("Post the test request panel")
    .setDefaultMemberPermissions(P.ManageGuild),

  new SlashCommandBuilder()
    .setName("embedbuilder")
    .setDescription("Open the embed builder")
    .setDefaultMemberPermissions(P.ManageGuild),

  new SlashCommandBuilder()
    .setName("config")
    .setDescription("Check bot configuration")
    .setDefaultMemberPermissions(P.ManageGuild),

  // Moderation commands
  new SlashCommandBuilder()
    .setName("purge")
    .setDescription("Delete recent messages")
    .setDefaultMemberPermissions(P.ManageMessages)
    .addIntegerOption(option =>
      option
        .setName("amount")
        .setDescription("Number of messages")
        .setMinValue(1)
        .setMaxValue(100)
        .setRequired(true)
    )
    .addUserOption(
      addUserOption("user", "Only messages from this user", false)
    ),

  new SlashCommandBuilder()
    .setName("slowmode")
    .setDescription("Set channel slowmode")
    .setDefaultMemberPermissions(P.ManageChannels)
    .addIntegerOption(option =>
      option
        .setName("seconds")
        .setDescription("0-21600 seconds")
        .setMinValue(0)
        .setMaxValue(21600)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("lock")
    .setDescription("Lock this channel")
    .setDefaultMemberPermissions(P.ManageChannels)
    .addStringOption(
      addStringOption("reason", "Reason", false)
    ),

  new SlashCommandBuilder()
    .setName("unlock")
    .setDescription("Unlock this channel")
    .setDefaultMemberPermissions(P.ManageChannels),

  new SlashCommandBuilder()
    .setName("kick")
    .setDescription("Kick a member")
    .setDefaultMemberPermissions(P.KickMembers)
    .addUserOption(
      addUserOption("user", "Member")
    )
    .addStringOption(
      addStringOption("reason", "Reason", false)
    ),

  new SlashCommandBuilder()
    .setName("ban")
    .setDescription("Ban a member")
    .setDefaultMemberPermissions(P.BanMembers)
    .addUserOption(
      addUserOption("user", "Member")
    )
    .addStringOption(
      addStringOption("reason", "Reason", false)
    )
    .addIntegerOption(option =>
      option
        .setName("delete_days")
        .setDescription("Delete 0-7 days of messages")
        .setMinValue(0)
        .setMaxValue(7)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("timeout")
    .setDescription("Timeout a member")
    .setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption(
      addUserOption("user", "Member")
    )
    .addIntegerOption(option =>
      option
        .setName("minutes")
        .setDescription("1-40320 minutes")
        .setMinValue(1)
        .setMaxValue(40320)
        .setRequired(true)
    )
    .addStringOption(
      addStringOption("reason", "Reason", false)
    ),

  new SlashCommandBuilder()
    .setName("untimeout")
    .setDescription("Remove member timeout")
    .setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption(
      addUserOption("user", "Member")
    ),

  new SlashCommandBuilder()
    .setName("warn")
    .setDescription("Warn a member")
    .setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption(
      addUserOption("user", "Member")
    )
    .addStringOption(
      addStringOption("reason", "Reason")
    ),

  new SlashCommandBuilder()
    .setName("warnings")
    .setDescription("View warnings")
    .setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption(
      addUserOption("user", "Member", false)
    ),

  new SlashCommandBuilder()
    .setName("clearwarnings")
    .setDescription("Clear member warnings")
    .setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption(
      addUserOption("user", "Member")
    ),

  new SlashCommandBuilder()
    .setName("nick")
    .setDescription("Change member nickname")
    .setDefaultMemberPermissions(P.ManageNicknames)
    .addUserOption(
      addUserOption("user", "Member")
    )
    .addStringOption(
      addStringOption("nickname", "New nickname; type none to clear")
    ),

  new SlashCommandBuilder()
    .setName("role")
    .setDescription("Add or remove a role")
    .setDefaultMemberPermissions(P.ManageRoles)
    .addUserOption(
      addUserOption("user", "Member")
    )
    .addRoleOption(option =>
      option
        .setName("role")
        .setDescription("Role")
        .setRequired(true)
    )
    .addStringOption(option =>
      option
        .setName("action")
        .setDescription("Add or remove")
        .setRequired(true)
        .addChoices(
          { name: "Add", value: "add" },
          { name: "Remove", value: "remove" }
        )
    ),

  new SlashCommandBuilder()
    .setName("say")
    .setDescription("Send a bot message")
    .setDefaultMemberPermissions(P.ManageMessages)
    .addStringOption(
      addStringOption("message", "Message to send")
    ),

  new SlashCommandBuilder()
    .setName("poll")
    .setDescription("Create a reaction poll")
    .addStringOption(
      addStringOption("question", "Poll question")
    )
    .addStringOption(
      addStringOption("option1", "Option A")
    )
    .addStringOption(
      addStringOption("option2", "Option B")
    )
    .addStringOption(
      addStringOption("option3", "Option C", false)
    )
    .addStringOption(
      addStringOption("option4", "Option D", false)
    )

].map(command =>
  command.setDMPermission(false).toJSON()
);

// ======================================================
// PART 2 CONTINUES BELOW
// ======================================================
// ======================================================
// REGISTER PLAYER
// ======================================================

async function registerProfile(interaction, ign, region) {
  ign = ign.trim();
  region = region.toUpperCase();

  if (!/^[A-Za-z0-9_]{3,16}$/.test(ign)) {
    return ephemeral(
      interaction,
      "IGN must be 3-16 letters, numbers or underscores."
    );
  }

  if (!REGIONS.includes(region)) {
    return ephemeral(
      interaction,
      "Region must be NA, EU, AS, AU or SA."
    );
  }

  const alreadyUsed = Object.entries(db.players).some(
    ([id, player]) =>
      id !== interaction.user.id &&
      player.ign?.toLowerCase() === ign.toLowerCase()
  );

  if (alreadyUsed) {
    return ephemeral(
      interaction,
      "That Minecraft username is already registered."
    );
  }

  const player = db.players[interaction.user.id] || {
    tiers: {},
    tested: {},
    points: 0,
    modeStats: {},
    registeredAt: Date.now()
  };

  if (
    Object.keys(player.tiers || {}).length &&
    player.ign?.toLowerCase() !== ign.toLowerCase() &&
    !isStaff(interaction.member)
  ) {
    return ephemeral(
      interaction,
      "A tiered username can only be changed by staff."
    );
  }

  player.ign = ign;
  player.region = region;
  player.registeredAt ||= Date.now();

  player.tiers ||= {};
  player.tested ||= {};
  player.modeStats ||= {};
  player.points ||= 0;

  db.players[interaction.user.id] = player;
  saveDB();

  return ephemeral(
    interaction,
    `Registered **${ign}** (${region}).`
  );
}

// ======================================================
// SUBMIT TEST RESULT
// ======================================================

async function submitResult(interaction) {
  if (!isTester(interaction.member)) {
    return ephemeral(
      interaction,
      `Only members with the **${TESTER_ROLE}** role can submit results.`
    );
  }

  const user = interaction.options.getUser("player");
  const mode = interaction.options.getString("mode");
  const tier = interaction.options.getString("tier");
  const wins = interaction.options.getInteger("wins");
  const losses = interaction.options.getInteger("losses");
  const tester2 = interaction.options.getUser("tester2");

  const player = playerOf(user.id);

  if (!player) {
    return ephemeral(interaction, "This player is not registered.");
  }

  if (user.id === interaction.user.id) {
    return ephemeral(interaction, "You cannot test yourself.");
  }

  const lastTest = player.tested[mode] || 0;
  const remaining = lastTest + COOLDOWN_MS - Date.now();

  if (remaining > 0) {
    return ephemeral(
      interaction,
      `This player can retest ${mode} in ${Math.ceil(remaining / 86400000)} day(s).`
    );
  }

  // HT3 and above requires a second distinct Tester.
  if (TIERS.indexOf(tier) >= TIERS.indexOf("HT3")) {
    const secondMember = tester2
      ? await interaction.guild.members.fetch(tester2.id).catch(() => null)
      : null;

    if (
      !tester2 ||
      tester2.id === interaction.user.id ||
      tester2.id === user.id ||
      !isTester(secondMember)
    ) {
      return ephemeral(
        interaction,
        "HT3 and above requires a second, different Tester."
      );
    }
  }

  await interaction.deferReply({
    flags: MessageFlags.Ephemeral
  });

  const previousTier = player.tiers[mode] || "Unranked";

  player.tiers[mode] = tier;
  player.tested[mode] = Date.now();

  player.modeStats[mode] ||= {
    wins: 0,
    losses: 0,
    points: 0
  };

  // Points are earned from wins only.
  player.modeStats[mode].wins += wins;
  player.modeStats[mode].losses += losses;
  player.modeStats[mode].points += wins;
  player.points = (player.points || 0) + wins;

  const testers = [
    interaction.user.id,
    ...(tester2 ? [tester2.id] : [])
  ];

  db.history.push({
    player: user.id,
    ign: player.ign,
    mode,
    tier,
    before: previousTier,
    wins,
    losses,
    pointsAdded: wins,
    testers,
    at: Date.now()
  });

  saveDB();

  // Assign tier role.
  let roleStatus = "Not assigned";

  try {
    const member = await interaction.guild.members.fetch(user.id);
    const roleName = `${mode} ${tier}`;

    let role = interaction.guild.roles.cache.find(
      item => item.name === roleName
    );

    if (!role) {
      role = await interaction.guild.roles.create({
        name: roleName,
        reason: "WitherTiers result"
      });
    }

    const oldRoles = member.roles.cache.filter(
      item =>
        item.name !== roleName &&
        MODES.some(modeName =>
          TIERS.some(tierName =>
            item.name === `${modeName} ${tierName}`
          )
        )
    );

    if (oldRoles.size) {
      await member.roles.remove(oldRoles);
    }

    await member.roles.add(role);

    roleStatus = `Assigned **${roleName}**`;
  } catch (error) {
    console.error("Tier role assignment failed:", error);
    roleStatus =
      "Could not assign role. Check bot role hierarchy and permissions.";
  }

  const embed = new EmbedBuilder()
    .setColor(PURPLE)
    .setTitle(`${player.ign} • Test Results 🏆`)
    .setThumbnail(
      `https://mc-heads.net/avatar/${encodeURIComponent(player.ign)}/128`
    )
    .addFields(
      {
        name: "Player",
        value: `${user} (${player.ign})`,
        inline: true
      },
      {
        name: "Gamemode",
        value: `${modeEmoji(interaction.guild, mode)} ${mode}`,
        inline: true
      },
      {
        name: "Tier",
        value: `${previousTier} → **${tier}**`,
        inline: true
      },
      {
        name: "Rounds",
        value: `**${wins} Wins** / **${losses} Losses**`,
        inline: true
      },
      {
        name: "Points added",
        value: `**+${wins}** (total: **${player.points}**)`,
        inline: true
      },
      {
        name: "Testers",
        value: testers.map(id => `<@${id}>`).join(" + "),
        inline: true
      },
      {
        name: "Tier role",
        value: roleStatus
      }
    )
    .setFooter({
      text: "WitherTiers • Points = total rounds won"
    })
    .setTimestamp();

  const resultsChannel = interaction.guild.channels.cache.find(
    channel =>
      channel.type === ChannelType.GuildText &&
      channel.name.toLowerCase().endsWith(RESULTS_CHANNEL_ENDS_WITH)
  );

  const targetChannel = resultsChannel || interaction.channel;

  try {
    await targetChannel.send({
      content: `${user}`,
      embeds: [embed],
      allowedMentions: {
        users: [user.id]
      }
    });

    await interaction.editReply(
      `Result saved and posted in ${targetChannel}.`
    );
  } catch (error) {
    console.error("Could not post result:", error);

    await interaction.editReply(
      "Result saved, but I could not post the result embed."
    );
  }
}

// ======================================================
// CREATE TEST TICKET
// ======================================================

async function openTestTicket(interaction, mode) {
  const player = playerOf(interaction.user.id);

  if (!player) {
    return ephemeral(
      interaction,
      "Register first using the Register button or /register."
    );
  }

  const existingTicket = db.tickets[interaction.user.id];

  if (
    existingTicket &&
    interaction.guild.channels.cache.has(existingTicket.channel)
  ) {
    return ephemeral(
      interaction,
      `You already have an open ticket: <#${existingTicket.channel}>.`
    );
  }

  const remaining =
    (player.tested[mode] || 0) + COOLDOWN_MS - Date.now();

  if (remaining > 0) {
    return ephemeral(
      interaction,
      `You can retest ${mode} in ${Math.ceil(remaining / 86400000)} day(s).`
    );
  }

  const tester = testerRole(interaction.guild);

  if (!tester) {
    return ephemeral(
      interaction,
      `Staff must create a role named **${TESTER_ROLE}** first.`
    );
  }

  await interaction.deferReply({
    flags: MessageFlags.Ephemeral
  });

  const category = interaction.guild.channels.cache.find(
    channel =>
      channel.type === ChannelType.GuildCategory &&
      channel.name.toLowerCase().includes("ticket")
  );

  const channel = await interaction.guild.channels.create({
    name: `${player.ign}-${mode}`
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .slice(0, 90),

    type: ChannelType.GuildText,
    parent: category?.id,

    permissionOverwrites: [
      {
        id: interaction.guild.id,
        deny: [P.ViewChannel]
      },
      {
        id: interaction.user.id,
        allow: [
          P.ViewChannel,
          P.SendMessages,
          P.ReadMessageHistory
        ]
      },
      {
        id: tester.id,
        allow: [
          P.ViewChannel,
          P.SendMessages,
          P.ReadMessageHistory
        ]
      },
      {
        id: interaction.client.user.id,
        allow: [
          P.ViewChannel,
          P.SendMessages,
          P.ReadMessageHistory
        ]
      }
    ]
  });

  db.tickets[interaction.user.id] = {
    channel: channel.id,
    mode
  };

  saveDB();

  const embed = new EmbedBuilder()
    .setColor(PURPLE)
    .setTitle(`${mode} Test Request`)
    .setDescription(
      `**IGN:** ${player.ign}\n` +
      `**Region:** ${player.region || "N/A"}\n` +
      `**Current tier:** ${player.tiers[mode] || "Unranked"}\n\n` +
      "A tester will assist you here."
    );

  await channel.send({
    content: `<@${interaction.user.id}> <@&${tester.id}>`,
    embeds: [embed],
    components: [
      row(
        makeButton(
          "wt:close-ticket",
          "Close Ticket",
          "🔒",
          ButtonStyle.Danger
        )
      )
    ],
    allowedMentions: {
      users: [interaction.user.id],
      roles: [tester.id]
    }
  });

  return interaction.editReply(
    `Ticket created: ${channel}`
  );
}

// ======================================================
// CLOSE TEST TICKET
// ======================================================

async function closeTestTicket(interaction) {
  const owner = Object.keys(db.tickets).find(
    id => db.tickets[id].channel === interaction.channelId
  );

  if (!owner) {
    return ephemeral(
      interaction,
      "This is not an active test ticket."
    );
  }

  if (
    interaction.user.id !== owner &&
    !isTester(interaction.member) &&
    !isStaff(interaction.member)
  ) {
    return ephemeral(
      interaction,
      "Only the player, a Tester, or staff can close this ticket."
    );
  }

  delete db.tickets[owner];
  saveDB();

  await ephemeral(interaction, "Closing ticket...");

  await interaction.channel.delete().catch(() => {});
}

// ======================================================
// TIERING COMMAND HANDLER
// ======================================================

async function handleTierCommand(interaction) {
  const command = interaction.commandName;

  if (command === "register") {
    return registerProfile(
      interaction,
      interaction.options.getString("ign"),
      interaction.options.getString("region")
    );
  }

  if (command === "result") {
    return submitResult(interaction);
  }

  if (command === "profile" || command === "tier") {
    const user =
      interaction.options.getUser("player") || interaction.user;

    const player = playerOf(user.id);

    if (!player) {
      return ephemeral(interaction, "Player is not registered.");
    }

    return interaction.reply({
      embeds: [
        buildProfileEmbed(interaction.guild, user, player)
      ]
    });
  }

  if (command === "compare") {
    const user1 = interaction.options.getUser("player1");
    const user2 = interaction.options.getUser("player2");

    const player1 = playerOf(user1.id);
    const player2 = playerOf(user2.id);

    if (!player1 || !player2) {
      return ephemeral(
        interaction,
        "Both players must be registered."
      );
    }

    const embed = new EmbedBuilder()
      .setColor(PURPLE)
      .setTitle("Player Comparison")
      .setDescription(
        `**${player1.ign}** — ${player1.points || 0} pts\n` +
        `**${player2.ign}** — ${player2.points || 0} pts`
      )
      .addFields(
        ...MODES.map(mode => ({
          name: `${modeEmoji(interaction.guild, mode)} ${mode}`,
          value:
            `${player1.tiers[mode] || "Unranked"} vs ` +
            `${player2.tiers[mode] || "Unranked"}`,
          inline: true
        }))
      );

    return interaction.reply({
      embeds: [embed]
    });
  }

  if (command === "leaderboard" || command === "rank") {
    const region = interaction.options.getString("region");

    let entries = overallSort(region);

    if (command === "rank") {
      const mode = interaction.options.getString("mode");

      entries = entries
        .filter(([, player]) =>
          (player.modeStats?.[mode]?.points || 0) > 0
        )
        .sort((a, b) =>
          (b[1].modeStats?.[mode]?.points || 0) -
          (a[1].modeStats?.[mode]?.points || 0)
        );

      const lines = entries.slice(0, 15).map(
        ([id, player], index) =>
          `**#${index + 1}** <@${id}> — ` +
          `**${player.modeStats[mode].points} pts** • ` +
          `${player.tiers[mode] || "Unranked"}`
      );

      const embed = new EmbedBuilder()
        .setColor(PURPLE)
        .setTitle(
          `${modeEmoji(interaction.guild, mode)} ${mode} Leaderboard`
        )
        .setDescription(
          lines.join("\n") || "No ranked players yet."
        )
        .setFooter({
          text: region ? `Region: ${region}` : "All regions"
        });

      return interaction.reply({
        embeds: [embed]
      });
    }

    const lines = entries.slice(0, 20).map(
      ([id, player], index) =>
        `**#${index + 1}** <@${id}> — **${player.points || 0} pts**\n` +
        MODES.map(mode =>
          `${modeEmoji(interaction.guild, mode)} ${player.tiers[mode] || "—"}`
        ).join("  ")
    );

    const embed = new EmbedBuilder()
      .setColor(PURPLE)
      .setTitle("🏆 Overall Points Leaderboard")
      .setDescription(
        lines.join("\n\n") || "No players registered yet."
      )
      .setFooter({
        text: region ? `Region: ${region}` : "All regions"
      });

    return interaction.reply({
      embeds: [embed]
    });
  }

  if (command === "history") {
    const user =
      interaction.options.getUser("player") || interaction.user;

    const history = db.history
      .filter(item => item.player === user.id)
      .slice(-10)
      .reverse();

    const lines = history.map(item =>
      `**${item.mode}** • ${item.before} → **${item.tier}** • ` +
      `${item.wins}W/${item.losses}L • +${item.pointsAdded} pts • ` +
      `<t:${Math.floor(item.at / 1000)}:R>`
    );

    return ephemeral(
      interaction,
      lines.join("\n") || "No test history found."
    );
  }
}

// ======================================================
// MODERATION COMMAND HANDLER
// ======================================================

async function handleModeration(interaction) {
  const command = interaction.commandName;

  const user = interaction.options.getUser("user");
  const reason =
    interaction.options.getString("reason") ||
    "No reason provided.";

  // PURGE
  if (command === "purge") {
    const amount = interaction.options.getInteger("amount");
    const target = interaction.options.getUser("user");

    await interaction.deferReply({
      flags: MessageFlags.Ephemeral
    });

    const fetched = await interaction.channel.messages.fetch({
      limit: 100
    });

    let messages = [...fetched.values()].filter(
      message =>
        Date.now() - message.createdTimestamp <
        14 * 24 * 60 * 60 * 1000
    );

    if (target) {
      messages = messages.filter(
        message => message.author.id === target.id
      );
    }

    messages = messages.slice(0, amount);

    if (!messages.length) {
      return interaction.editReply(
        "No eligible recent messages found."
      );
    }

    const deleted = await interaction.channel.bulkDelete(
      messages,
      true
    );

    return interaction.editReply(
      `Deleted **${deleted.size}** message(s).`
    );
  }

  // SLOWMODE
  if (command === "slowmode") {
    const seconds = interaction.options.getInteger("seconds");

    await interaction.channel.setRateLimitPerUser(
      seconds,
      `Changed by ${interaction.user.tag}`
    );

    return ephemeral(
      interaction,
      `Slowmode set to **${seconds} seconds**.`
    );
  }

  // LOCK / UNLOCK
  if (command === "lock" || command === "unlock") {
    await interaction.channel.permissionOverwrites.edit(
      interaction.guild.roles.everyone,
      {
        SendMessages: command === "lock" ? false : null
      },
      {
        reason
      }
    );

    return ephemeral(
      interaction,
      command === "lock"
        ? "🔒 Channel locked."
        : "🔓 Channel unlocked."
    );
  }

  // KICK / BAN / TIMEOUT / UNTIMEOUT
  if (
    ["kick", "ban", "timeout", "untimeout"].includes(command)
  ) {
    const member = await interaction.guild.members
      .fetch(user.id)
      .catch(() => null);

    if (!member) {
      return ephemeral(
        interaction,
        "That member is not in this server."
      );
    }

    if (
      member.id === interaction.user.id ||
      member.id === interaction.guild.ownerId
    ) {
      return ephemeral(
        interaction,
        "You cannot moderate that member."
      );
    }

    if (command === "kick") {
      await member.kick(reason);

      return ephemeral(
        interaction,
        `Kicked ${user.tag}.`
      );
    }

    if (command === "ban") {
      const days =
        interaction.options.getInteger("delete_days") || 0;

      await interaction.guild.members.ban(user.id, {
        reason,
        deleteMessageSeconds: days * 86400
      });

      return ephemeral(
        interaction,
        `Banned ${user.tag}.`
      );
    }

    if (command === "timeout") {
      const minutes =
        interaction.options.getInteger("minutes");

      await member.timeout(
        minutes * 60000,
        reason
      );

      return ephemeral(
        interaction,
        `Timed out ${user.tag} for ${minutes} minute(s).`
      );
    }

    await member.timeout(
      null,
      "Timeout removed by staff"
    );

    return ephemeral(
      interaction,
      `Removed timeout from ${user.tag}.`
    );
  }

  // WARN
  if (command === "warn") {
    const target = interaction.options.getUser("user");
    const why = interaction.options.getString("reason");

    db.warnings[target.id] ||= [];

    db.warnings[target.id].push({
      reason: why,
      by: interaction.user.id,
      at: Date.now()
    });

    saveDB();

    return ephemeral(
      interaction,
      `Warned ${target.tag}. Total warnings: ${db.warnings[target.id].length}.`
    );
  }

  // VIEW WARNINGS
  if (command === "warnings") {
    const target =
      interaction.options.getUser("user") || interaction.user;

    const warnings = db.warnings[target.id] || [];

    const lines = warnings
      .slice(-15)
      .map((warning, index) =>
        `**${index + 1}.** ${warning.reason} — ` +
        `<@${warning.by}> ` +
        `(<t:${Math.floor(warning.at / 1000)}:R>)`
      );

    return ephemeral(
      interaction,
      `Warnings for **${target.tag}**:\n` +
      (lines.join("\n") || "None.")
    );
  }

  // CLEAR WARNINGS
  if (command === "clearwarnings") {
    const target = interaction.options.getUser("user");

    const count =
      (db.warnings[target.id] || []).length;

    db.warnings[target.id] = [];
    saveDB();

    return ephemeral(
      interaction,
      `Cleared ${count} warning(s) for ${target.tag}.`
    );
  }

  // NICKNAME
  if (command === "nick") {
    const target = interaction.options.getUser("user");
    const nickname = interaction.options.getString("nickname");

    const member = await interaction.guild.members.fetch(
      target.id
    );

    await member.setNickname(
      nickname.toLowerCase() === "none"
        ? null
        : nickname,
      "Nickname changed by staff"
    );

    return ephemeral(
      interaction,
      `Updated nickname for ${target.tag}.`
    );
  }

  // ROLE ADD / REMOVE
  if (command === "role") {
    const target = interaction.options.getUser("user");
    const role = interaction.options.getRole("role");
    const action = interaction.options.getString("action");

    const botMember = interaction.guild.members.me;

    if (
      role.managed ||
      role.position >= botMember.roles.highest.position
    ) {
      return ephemeral(
        interaction,
        "I cannot manage that role due to role hierarchy."
      );
    }

    const member = await interaction.guild.members.fetch(
      target.id
    );

    if (action === "add") {
      await member.roles.add(role);
    } else {
      await member.roles.remove(role);
    }

    return ephemeral(
      interaction,
      `${action === "add" ? "Added" : "Removed"} ${role} ` +
      `${action === "add" ? "to" : "from"} ${target.tag}.`
    );
  }

  // SAY
  if (command === "say") {
    const message =
      interaction.options.getString("message");

    await interaction.channel.send({
      content: message,
      allowedMentions: {
        parse: []
      }
    });

    return ephemeral(interaction, "Message sent.");
  }

  // POLL
  if (command === "poll") {
    const question =
      interaction.options.getString("question");

    const options = [1, 2, 3, 4]
      .map(number =>
        interaction.options.getString(`option${number}`)
      )
      .filter(Boolean);

    const emojis = ["🇦", "🇧", "🇨", "🇩"];

    const embed = new EmbedBuilder()
      .setColor(PURPLE)
      .setTitle("📊 " + question)
      .setDescription(
        options
          .map((option, index) =>
            `${emojis[index]} ${option}`
          )
          .join("\n")
      )
      .setFooter({
        text: `Poll by ${interaction.user.tag}`
      });

    const message = await interaction.channel.send({
      embeds: [embed]
    });

    for (let index = 0; index < options.length; index++) {
      await message.react(emojis[index]);
    }

    return ephemeral(interaction, "Poll created.");
  }
}

// ======================================================
// BOT STARTUP
// ======================================================

if (!TOKEN) {
  throw new Error("TOKEN missing in .env");
}

if (!CLIENT_ID || !GUILD_IDS.length) {
  throw new Error("CLIENT_ID or GUILD_ID missing in .env");
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

const messageActivity = new Map();

async function safeInteraction(interaction, error) {
  console.error("Interaction error:", error);

  const message =
    "Something went wrong. Check the bot console and permissions.";

  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({
        content: message,
        flags: MessageFlags.Ephemeral
      });
    } else {
      await interaction.reply({
        content: message,
        flags: MessageFlags.Ephemeral
      });
    }
  } catch {}
}

// ======================================================
// READY EVENT + SLASH COMMAND REGISTRATION
// ======================================================

client.once(Events.ClientReady, async readyClient => {
  console.log(`Logged in as ${readyClient.user.tag}`);

  const rest = new REST({
    version: "10"
  }).setToken(TOKEN);

  try {
    for (const guildId of GUILD_IDS) {
      await rest.put(
        Routes.applicationGuildCommands(
          CLIENT_ID,
          guildId
        ),
        {
          body: commands
        }
      );

      console.log(
        `Registered ${commands.length} commands in ${guildId}`
      );
    }
  } catch (error) {
    console.error(
      "Slash command registration failed:",
      error
    );
  }

  saveDB();
});

// ======================================================
// INTERACTION HANDLER
// ======================================================

client.on(Events.InteractionCreate, async interaction => {
  try {
    // SLASH COMMANDS
    if (interaction.isChatInputCommand()) {
      const tierCommands = [
        "register",
        "profile",
        "tier",
        "compare",
        "leaderboard",
        "rank",
        "history",
        "result"
      ];

      if (tierCommands.includes(interaction.commandName)) {
        return await handleTierCommand(interaction);
      }

      if (interaction.commandName === "panel") {
        await interaction.channel.send(
          requestPanel(interaction.guild)
        );

        return ephemeral(
          interaction,
          "Test request panel posted."
        );
      }

      if (interaction.commandName === "embedbuilder") {
        return interaction.reply({
          content: "Click below to build an embed.",
          components: [
            row(
              makeButton(
                "wt:open-embed",
                "Create Embed",
                "📝",
                ButtonStyle.Primary
              )
            )
          ],
          flags: MessageFlags.Ephemeral
        });
      }

      if (interaction.commandName === "config") {
        const tester = testerRole(interaction.guild);

        const resultsChannel =
          interaction.guild.channels.cache.find(
            channel =>
              channel.type === ChannelType.GuildText &&
              channel.name
                .toLowerCase()
                .endsWith(RESULTS_CHANNEL_ENDS_WITH)
          );

        return ephemeral(
          interaction,
          `Tester role: ${tester ? "Found" : "Missing"}\n` +
          `Results channel: ${resultsChannel || "Not found (command channel will be used)"}\n` +
          `Welcome channel: ${WELCOME_CHANNEL_ID || "Disabled"}\n` +
          `Leave channel: ${LEAVE_CHANNEL_ID || "Disabled"}\n` +
          `Log channel: ${LOG_CHANNEL_ID || "Disabled"}\n` +
          `Database: ${path.basename(DB_FILE)}`
        );
      }

      return await handleModeration(interaction);
    }

    // REGISTRATION MODAL
    if (
      interaction.isModalSubmit() &&
      interaction.customId === "wt:register-modal"
    ) {
      return registerProfile(
        interaction,
        interaction.fields.getTextInputValue("ign"),
        interaction.fields.getTextInputValue("region")
      );
    }

    // EMBED BUILDER MODAL
    if (
      interaction.isModalSubmit() &&
      interaction.customId === "wt:embed-modal"
    ) {
      const title =
        interaction.fields.getTextInputValue("title").trim();

      const description =
        interaction.fields.getTextInputValue("description").trim();

      const rawColor =
        interaction.fields.getTextInputValue("color").trim();

      const footer =
        interaction.fields.getTextInputValue("footer").trim();

      const image =
        interaction.fields.getTextInputValue("image").trim();

      const color = /^#?[0-9a-f]{6}$/i.test(rawColor)
        ? parseInt(rawColor.replace("#", ""), 16)
        : PURPLE;

      const embed = new EmbedBuilder()
        .setColor(color)
        .setDescription(description);

      if (title) {
        embed.setTitle(title);
      }

      if (footer) {
        embed.setFooter({
          text: footer
        });
      }

      if (/^https:\/\/\S+$/i.test(image)) {
        embed.setImage(image);
      }

      await interaction.channel.send({
        embeds: [embed]
      });

      return ephemeral(
        interaction,
        "Embed sent."
      );
    }

    // BUTTONS
    if (!interaction.isButton()) return;

    if (interaction.customId === "wt:register") {
      return interaction.showModal(
        registrationModal()
      );
    }

    if (interaction.customId === "wt:open-embed") {
      return interaction.showModal(
        embedModal()
      );
    }

    if (interaction.customId === "wt:close-ticket") {
      return closeTestTicket(interaction);
    }

    if (interaction.customId.startsWith("wt:mode:")) {
      const mode = interaction.customId.slice(
        "wt:mode:".length
      );

      if (!MODES.includes(mode)) {
        return ephemeral(
          interaction,
          "Invalid gamemode."
        );
      }

      return openTestTicket(
        interaction,
        mode
      );
    }

  } catch (error) {
    await safeInteraction(interaction, error);
  }
});

// ======================================================
// WELCOME / LEAVE EVENTS
// ======================================================

client.on(Events.GuildMemberAdd, async member => {
  if (WELCOME_CHANNEL_ID) {
    const channel = await member.guild.channels
      .fetch(WELCOME_CHANNEL_ID)
      .catch(() => null);

    if (channel?.isTextBased()) {
      await channel.send({
        content: WELCOME_TEXT
          .replaceAll("{user}", `${member}`)
          .replaceAll("{server}", member.guild.name),

        allowedMentions: {
          users: [member.id]
        }
      }).catch(() => {});
    }
  }

  await logTo(
    member.guild,
    `📥 ${member.user.tag} joined.`
  );
});

client.on(Events.GuildMemberRemove, async member => {
  if (LEAVE_CHANNEL_ID) {
    const channel = await member.guild.channels
      .fetch(LEAVE_CHANNEL_ID)
      .catch(() => null);

    if (channel?.isTextBased()) {
      await channel.send({
        content: LEAVE_TEXT
          .replaceAll("{tag}", member.user.tag)
          .replaceAll("{server}", member.guild.name),

        allowedMentions: {
          parse: []
        }
      }).catch(() => {});
    }
  }

  await logTo(
    member.guild,
    `📤 ${member.user.tag} left.`
  );
});

// ======================================================
// MESSAGE LOGGING
// ======================================================

client.on(Events.MessageDelete, message => {
  if (!message.guild) return;

  logTo(
    message.guild,
    `🗑️ Message deleted in <#${message.channelId}> by ${message.author?.tag || "unknown"}.`
  );
});

client.on(Events.MessageUpdate, (oldMessage, newMessage) => {
  if (
    !newMessage.guild ||
    newMessage.author?.bot ||
    oldMessage.content === newMessage.content
  ) {
    return;
  }

  logTo(
    newMessage.guild,
    `✏️ Message edited in <#${newMessage.channelId}> by ${newMessage.author?.tag || "unknown"}.`
  );
});

// ======================================================
// AUTOMOD
// ======================================================

client.on(Events.MessageCreate, async message => {
  if (
    !AUTOMOD.enabled ||
    !message.guild ||
    message.author.bot ||
    message.member?.permissions.has(P.ManageMessages)
  ) {
    return;
  }

  const now = Date.now();
  const key = `${message.guild.id}:${message.author.id}`;

  const state = messageActivity.get(key) || {
    times: [],
    contents: []
  };

  state.times = state.times.filter(
    time => now - time < AUTOMOD.intervalMs
  );

  state.contents.push(message.content);
  state.contents = state.contents.slice(
    -AUTOMOD.duplicateLimit
  );

  state.times.push(now);

  messageActivity.set(key, state);

  const invite =
    AUTOMOD.blockInvites &&
    /(discord\.gg\/|discord(?:app)?\.com\/invite\/)/i.test(
      message.content
    );

  const link =
    AUTOMOD.blockLinks &&
    /https?:\/\//i.test(message.content);

  const mentionSpam =
    message.mentions.users.size +
    message.mentions.roles.size >
    AUTOMOD.mentionLimit;

  const duplicate =
    state.contents.length >= AUTOMOD.duplicateLimit &&
    new Set(state.contents).size === 1;

  const spam =
    state.times.length > AUTOMOD.maxMessages;

  if (
    invite ||
    link ||
    mentionSpam ||
    duplicate ||
    spam
  ) {
    await message.delete().catch(() => {});

    if (spam || duplicate) {
      await message.member
        ?.timeout(
          AUTOMOD.timeoutMinutes * 60000,
          "WitherTiers AutoMod: spam"
        )
        .catch(() => {});
    }

    const warning = await message.channel.send({
      content: `${message.author}, your message was removed by AutoMod.`
    }).catch(() => null);

    if (warning) {
      setTimeout(() => {
        warning.delete().catch(() => {});
      }, 5000);
    }

    await logTo(
      message.guild,
      `🛡️ AutoMod action on ${message.author.tag} in <#${message.channelId}>.`
    );
  }
});

// ======================================================
// LOGIN
// ======================================================

client.login(TOKEN);