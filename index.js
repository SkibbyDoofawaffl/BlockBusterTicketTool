require("dotenv").config();
const {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionsBitField,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  Events,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  AttachmentBuilder,
} = require("discord.js");

// ---------- Client ----------
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

// ---------- ENV ----------
const {
  DISCORD_TOKEN,
  GUILD_ID,
  PANEL_CHANNEL_ID,
  TICKET_LOG_CHANNEL_ID,

  STAFF_ROLE_ID,
  ADMIN_ROLE_ID,

  CATEGORY_SUPPORT_ID,
  CATEGORY_REPORTS_ID,
  CATEGORY_APPEALS_ID,
  CATEGORY_STAFFAPPS_ID,
} = process.env;

const required = [
  "DISCORD_TOKEN",
  "GUILD_ID",
  "PANEL_CHANNEL_ID",
  "TICKET_LOG_CHANNEL_ID",
  "STAFF_ROLE_ID",
  "ADMIN_ROLE_ID",
  "CATEGORY_SUPPORT_ID",
  "CATEGORY_REPORTS_ID",
  "CATEGORY_APPEALS_ID",
  "CATEGORY_STAFFAPPS_ID",
];

for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing .env value: ${key}`);
    process.exit(1);
  }
}

// ---------- Ticket Types ----------
const TICKET_TYPES = {
  support: {
    label: "Support Ticket",
    emoji: "🛠️",
    categoryId: CATEGORY_SUPPORT_ID,
    pingRoleId: STAFF_ROLE_ID,
    adminOnly: false,
  },
  report: {
    label: "Player Report",
    emoji: "🚨",
    categoryId: CATEGORY_REPORTS_ID,
    pingRoleId: STAFF_ROLE_ID,
    adminOnly: false,
  },
  appeal: {
    label: "Ban Appeal",
    emoji: "⚖️",
    categoryId: CATEGORY_APPEALS_ID,
    pingRoleId: STAFF_ROLE_ID,
    adminOnly: false,
  },
  staffapp: {
    label: "Staff Application",
    emoji: "📝",
    categoryId: CATEGORY_STAFFAPPS_ID,
    pingRoleId: ADMIN_ROLE_ID,
    adminOnly: true, // Admin-only visibility + the applicant
  },
};

// ---------- Helpers ----------
function staffOrAdmin(member) {
  return member?.roles?.cache?.has(STAFF_ROLE_ID) || member?.roles?.cache?.has(ADMIN_ROLE_ID);
}

function ticketNumFromChannelId(channelId) {
  const n = Number(BigInt(channelId) % 10000n);
  return n.toString().padStart(4, "0");
}

function safeUserSlug(user) {
  return (user.username || "user").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 14) || "user";
}

function buildTicketName(typeKey, user, num4) {
  return `${typeKey}-${safeUserSlug(user)}-${num4}`.slice(0, 90);
}

async function logToChannel(guild, payload) {
  const ch = await guild.channels.fetch(TICKET_LOG_CHANNEL_ID).catch(() => null);
  if (!ch) return;
  await ch.send(payload).catch(() => {});
}

async function fetchTranscript(channel, maxMessages = 900) {
  let all = [];
  let lastId = null;

  while (all.length < maxMessages) {
    const batch = await channel.messages
      .fetch({ limit: 100, before: lastId ?? undefined })
      .catch(() => null);

    if (!batch || batch.size === 0) break;

    const arr = Array.from(batch.values());
    all.push(...arr);
    lastId = arr[arr.length - 1].id;
    if (batch.size < 100) break;
  }

  all = all.slice(0, maxMessages).reverse();

  const lines = [];
  lines.push(`Transcript for #${channel.name}`);
  lines.push(`Channel ID: ${channel.id}`);
  lines.push(`Created: ${channel.createdAt?.toISOString?.() ?? "unknown"}`);
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push("=".repeat(70));
  lines.push("");

  for (const m of all) {
    const time = m.createdAt?.toISOString?.() ?? "";
    const author = `${m.author?.tag ?? "unknown"} (${m.author?.id ?? "?"})`;
    lines.push(`[${time}] ${author}`);
    if (m.content) lines.push(m.content);

    if (m.attachments?.size) {
      for (const a of m.attachments.values()) lines.push(`Attachment: ${a.url}`);
    }

    if (m.embeds?.length) lines.push(`(embeds: ${m.embeds.length})`);
    lines.push("");
  }

  return lines.join("\n");
}

function parseTopic(channel) {
  const topic = channel.topic || "";
  const ownerMatch = topic.match(/owner:(\d+)/);
  const typeMatch = topic.match(/type:([a-z]+)/);
  return {
    ownerId: ownerMatch ? ownerMatch[1] : null,
    typeKey: typeMatch ? typeMatch[1] : "unknown",
  };
}

function buildCloseRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket_close").setLabel("Close Ticket").setStyle(ButtonStyle.Danger).setEmoji("🔒")
  );
}

function addField(fields, name, value, inline = false) {
  if (value === undefined || value === null) return;
  const v = String(value).trim();
  if (!v) return;
  fields.push({ name, value: v.slice(0, 1024), inline });
}

// ---------- MODALS (NO “example” placeholders like Java Survival/etc) ----------
function modalSupport() {
  const modal = new ModalBuilder().setCustomId("modal_support").setTitle("SUPPORT TICKET FORM");
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("username").setLabel("Username").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("platform").setLabel("Platform").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("server").setLabel("Server").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("description")
        .setLabel("Description")
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder("Describe your issue")
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("evidence")
        .setLabel("Video/Pictures (links if applicable)")
        .setStyle(TextInputStyle.Short)
        .setRequired(false)
    )
  );
  return modal;
}

function modalReport() {
  const modal = new ModalBuilder().setCustomId("modal_report").setTitle("PLAYER REPORT FORM");
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("reporter_ign").setLabel("Your Minecraft IGN").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("reported_ign").setLabel("Reported Player IGN").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("platform_server").setLabel("Platform + Server").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("rule_broken").setLabel("Rule Broken").setStyle(TextInputStyle.Paragraph).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("evidence").setLabel("Evidence (links if applicable)").setStyle(TextInputStyle.Short).setRequired(false)
    )
  );
  return modal;
}

function modalAppeal() {
  const modal = new ModalBuilder().setCustomId("modal_appeal").setTitle("PUNISHMENT APPEAL FORM");
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("username").setLabel("Username").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("rule_broken").setLabel("Rule Broken / Reason Punished").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("appeal_reason")
        .setLabel("Reasons for Appealing")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
    )
  );
  return modal;
}

// Staff App (18 questions) must be split: Discord modals max 5 fields
function modalStaff1() {
  const modal = new ModalBuilder().setCustomId("modal_staff_1").setTitle("STAFF APPLICATION (1/4)");
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("ign").setLabel("Minecraft IGN").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("discord").setLabel("Discord Username (including tag)").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("age").setLabel("Age").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("timezone").setLabel("Country & Timezone").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("playtime").setLabel("Total Playtime on the Server").setStyle(TextInputStyle.Short).setRequired(true)
    )
  );
  return modal;
}

function modalStaff2() {
  const modal = new ModalBuilder().setCustomId("modal_staff_2").setTitle("STAFF APPLICATION (2/4)");
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("active_times").setLabel("What days/times are you usually active?").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("hours_week").setLabel("How many hours per week can you reliably staff?").setStyle(TextInputStyle.Short).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("experience")
        .setLabel("Previous staff experience (servers/role/what you handled)")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("why_staff").setLabel("Why do you want to become staff on our server?").setStyle(TextInputStyle.Paragraph).setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("good_fit").setLabel("What makes you a good fit for the team?").setStyle(TextInputStyle.Paragraph).setRequired(true)
    )
  );
  return modal;
}

function modalStaff3() {
  const modal = new ModalBuilder().setCustomId("modal_staff_3").setTitle("STAFF APPLICATION (3/4)");
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("strength_weakness")
        .setLabel("One strength + one weakness you're working on")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("difficult_situation")
        .setLabel("Explain a time you defused/handled a difficult situation")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("rules_rating")
        .setLabel("How familiar are you with our server rules? (1–10) Explain")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("anything_else")
        .setLabel("Is there anything else you want us to know about you?")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("improved_year")
        .setLabel("Something you improved over the past year + how it changed you")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
    )
  );
  return modal;
}

function modalStaff4() {
  const modal = new ModalBuilder().setCustomId("modal_staff_4").setTitle("STAFF APPLICATION (4/4)");
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("personal_challenge")
        .setLabel("Personal challenge + how you handled it + what you learned")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("overlooked_qualities")
        .setLabel("Qualities you bring that people overlook at first")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("first_month_goals")
        .setLabel("If you join staff, first-month goals you’d set for yourself")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
    )
  );
  return modal;
}

// Cache staff answers across modals
const staffAppCache = new Map(); // userId -> { answers, startedAt }
function cacheStaff(userId, answers) {
  const existing = staffAppCache.get(userId) || { answers: {}, startedAt: Date.now() };
  existing.answers = { ...existing.answers, ...answers };
  staffAppCache.set(userId, existing);
}
function getStaff(userId) {
  return staffAppCache.get(userId)?.answers || null;
}
function clearStaff(userId) {
  staffAppCache.delete(userId);
}
setInterval(() => {
  const now = Date.now();
  for (const [uid, data] of staffAppCache.entries()) {
    if (now - (data.startedAt || now) > 10 * 60 * 1000) staffAppCache.delete(uid);
  }
}, 60 * 1000);

// ---------- Ticket Creation ----------
async function createTicketChannel(interaction, typeKey, answersObj) {
  const type = TICKET_TYPES[typeKey];
  const guild = interaction.guild;

  // Duplicate prevention per type
  const existing = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildText &&
      c.parentId === type.categoryId &&
      c.topic === `owner:${interaction.user.id}|type:${typeKey}`
  );

  if (existing) {
    const msg = `You already have a **${type.label}** open: ${existing}`;
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content: msg, ephemeral: true }).catch(() => {});
    } else {
      await interaction.reply({ content: msg, ephemeral: true }).catch(() => {});
    }
    return null;
  }

  // Permission overwrites
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
    {
      id: interaction.user.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.EmbedLinks,
      ],
    },
  ];

  if (type.adminOnly) {
    overwrites.push({
      id: ADMIN_ROLE_ID,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
      ],
    });
  } else {
    overwrites.push({
      id: STAFF_ROLE_ID,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
      ],
    });
  }

  // Create channel with temp name, then rename based on channel id ticket #
  const channel = await guild.channels.create({
    name: `ticket-${interaction.user.id}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent: type.categoryId,
    topic: `owner:${interaction.user.id}|type:${typeKey}`,
    permissionOverwrites: overwrites,
  });

  const ticketNum = ticketNumFromChannelId(channel.id);
  await channel.setName(buildTicketName(typeKey, interaction.user, ticketNum)).catch(() => {});

  // Summary Card embed (like your screenshot)
  const fields = [];
  addField(fields, "Created by", `${interaction.user}`, true);

  if (typeKey === "support") {
    addField(fields, "Platform", answersObj.platform, true);
    addField(fields, "Server", answersObj.server, true);
    addField(fields, "Username", answersObj.username, false);
    addField(fields, "Description", answersObj.description, false);
  } else if (typeKey === "report") {
    addField(fields, "Platform + Server", answersObj.platform_server, true);
    addField(fields, "Your Minecraft IGN", answersObj.reporter_ign, true);
    addField(fields, "Reported Player IGN", answersObj.reported_ign, true);
    addField(fields, "Rule Broken", answersObj.rule_broken, false);
  } else if (typeKey === "appeal") {
    addField(fields, "Username", answersObj.username, true);
    addField(fields, "Rule Broken", answersObj.rule_broken, true);
    addField(fields, "Reasons for Appealing", answersObj.appeal_reason, false);
  } else if (typeKey === "staffapp") {
    addField(fields, "Minecraft IGN", answersObj.ign, true);
    addField(fields, "Discord", answersObj.discord, true);
    addField(fields, "Age", answersObj.age, true);
    addField(fields, "Country & Timezone", answersObj.timezone, true);
    addField(fields, "Hours/Week", answersObj.hours_week, true);
    addField(fields, "Active Times", answersObj.active_times, true);
  }

  const summaryEmbed = new EmbedBuilder()
    .setTitle(`${type.label} #${ticketNum}`)
    .addFields(fields)
    .setTimestamp();

  // Full form details embed (includes everything)
  const prettyLines = [];
  for (const [k, v] of Object.entries(answersObj)) {
    const key = String(k);
    const val = (v ?? "").toString().trim() || "_No answer_";
    prettyLines.push(`**${key}**\n${val}\n`);
  }

  const detailsEmbed = new EmbedBuilder()
    .setTitle("Submitted Form")
    .setDescription(prettyLines.join("\n").slice(0, 4000))
    .setTimestamp();

  await channel.send({
    content: `<@&${type.pingRoleId}>`,
    embeds: [summaryEmbed, detailsEmbed],
    components: [buildCloseRow()],
  });

  await logToChannel(guild, { content: `📨 **Ticket opened** (${type.label}) by <@${interaction.user.id}> → ${channel}` });

  const createdMsg = `Created: ${channel}`;
  if (interaction.deferred || interaction.replied) {
    await interaction.followUp({ content: createdMsg, ephemeral: true }).catch(() => {});
  } else {
    await interaction.reply({ content: createdMsg, ephemeral: true }).catch(() => {});
  }

  return channel;
}

// ---------- Ready ----------
client.once(Events.ClientReady, () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
});

// ---------- Panel Command ----------
client.on(Events.MessageCreate, async (message) => {
  try {
    if (message.author.bot) return;
    if (!message.guild || message.guild.id !== GUILD_ID) return;
    if (!staffOrAdmin(message.member)) return;

    if (message.content.trim() === "!panel" && message.channel.id === PANEL_CHANNEL_ID) {
      const embed = new EmbedBuilder()
        .setTitle("🎫 BlockBusterMC Tickets")
        .setDescription("Choose the ticket type you need below.")
        .setColor(0x2b2d31);

      const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("open_support").setLabel("Support Ticket").setStyle(ButtonStyle.Primary).setEmoji("🛠️"),
        new ButtonBuilder().setCustomId("open_report").setLabel("Player Report").setStyle(ButtonStyle.Primary).setEmoji("🚨")
      );

      const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("open_appeal").setLabel("Ban Appeal").setStyle(ButtonStyle.Secondary).setEmoji("⚖️"),
        new ButtonBuilder().setCustomId("open_staffapp").setLabel("Staff Application").setStyle(ButtonStyle.Secondary).setEmoji("📝")
      );

      await message.channel.send({ embeds: [embed], components: [row1, row2] });
      await message.reply("✅ Panel posted.").catch(() => {});
    }
  } catch (e) {
    console.error(e);
  }
});

// ---------- Interactions ----------
client.on(Events.InteractionCreate, async (interaction) => {
  try {
    // Buttons -> show modals / close ticket
    if (interaction.isButton()) {
      if (interaction.customId === "open_support") return interaction.showModal(modalSupport());
      if (interaction.customId === "open_report") return interaction.showModal(modalReport());
      if (interaction.customId === "open_appeal") return interaction.showModal(modalAppeal());

      if (interaction.customId === "open_staffapp") {
        clearStaff(interaction.user.id);
        return interaction.showModal(modalStaff1());
      }

      if (interaction.customId === "ticket_close") {
        const channel = interaction.channel;
        const guild = interaction.guild;
        if (!channel || !guild) return;

        const { ownerId, typeKey } = parseTopic(channel);
        const typeLabel = TICKET_TYPES[typeKey]?.label ?? typeKey;

        const isOwner = ownerId === interaction.user.id;
        const isStaff = interaction.member?.roles?.cache?.has(STAFF_ROLE_ID);
        const isAdmin = interaction.member?.roles?.cache?.has(ADMIN_ROLE_ID);
        const isStaffApp = typeKey === "staffapp";

        const allowed = isOwner || (isStaffApp ? isAdmin : (isStaff || isAdmin));
        if (!allowed) return interaction.reply({ content: "You can’t close this ticket.", ephemeral: true });

        await interaction.reply({ content: "Generating transcript & closing in 3 seconds…", ephemeral: true });

        const transcriptText = await fetchTranscript(channel);
        const file = new AttachmentBuilder(Buffer.from(transcriptText, "utf8"), {
          name: `transcript-${channel.name}.txt`,
        });

        // DM transcript to owner + log it
        let dmStatus = "✅ DM sent to ticket owner.";
        if (ownerId) {
          const ownerUser = await client.users.fetch(ownerId).catch(() => null);
          if (ownerUser) {
            const dmEmbed = new EmbedBuilder()
              .setTitle("📄 Your Ticket Transcript")
              .setDescription(`Your ticket **${channel.name}** has been closed.\nHere is a copy of the transcript.`)
              .setTimestamp();

            const ok = await ownerUser.send({ embeds: [dmEmbed], files: [file] }).then(() => true).catch(() => false);
            if (!ok) dmStatus = "⚠️ Could not DM ticket owner (DMs closed).";
          } else {
            dmStatus = "⚠️ Could not fetch ticket owner.";
          }
        } else {
          dmStatus = "⚠️ Ticket owner not found in channel topic.";
        }

        await logToChannel(guild, {
          content: `🔒 **Ticket closed** (${typeLabel}) by <@${interaction.user.id}> → #${channel.name}\n${dmStatus}`,
          files: [file],
        });

        setTimeout(() => channel.delete().catch(() => {}), 3000);
        return;
      }

      return;
    }

    // Modal submits -> create tickets
    if (interaction.isModalSubmit()) {
      if (interaction.customId === "modal_support") {
        const answers = {
          Username: interaction.fields.getTextInputValue("username"),
          Platform: interaction.fields.getTextInputValue("platform"),
          Server: interaction.fields.getTextInputValue("server"),
          Description: interaction.fields.getTextInputValue("description"),
          "Video/Pictures": interaction.fields.getTextInputValue("evidence") || "",
        };
        // map keys used in summary embed
        return createTicketChannel(interaction, "support", {
          username: answers.Username,
          platform: answers.Platform,
          server: answers.Server,
          description: answers.Description,
          evidence: answers["Video/Pictures"],
          ...answers,
        });
      }

      if (interaction.customId === "modal_report") {
        const answers = {
          "Your Minecraft IGN": interaction.fields.getTextInputValue("reporter_ign"),
          "Reported Player IGN": interaction.fields.getTextInputValue("reported_ign"),
          "Platform + Server": interaction.fields.getTextInputValue("platform_server"),
          "Rule Broken": interaction.fields.getTextInputValue("rule_broken"),
          Evidence: interaction.fields.getTextInputValue("evidence") || "",
        };
        return createTicketChannel(interaction, "report", {
          reporter_ign: answers["Your Minecraft IGN"],
          reported_ign: answers["Reported Player IGN"],
          platform_server: answers["Platform + Server"],
          rule_broken: answers["Rule Broken"],
          evidence: answers.Evidence,
          ...answers,
        });
      }

      if (interaction.customId === "modal_appeal") {
        const answers = {
          Username: interaction.fields.getTextInputValue("username"),
          "Rule Broken": interaction.fields.getTextInputValue("rule_broken"),
          "Reasons for Appealing": interaction.fields.getTextInputValue("appeal_reason"),
        };
        return createTicketChannel(interaction, "appeal", {
          username: answers.Username,
          rule_broken: answers["Rule Broken"],
          appeal_reason: answers["Reasons for Appealing"],
          ...answers,
        });
      }

      // Staff App chain
      if (interaction.customId === "modal_staff_1") {
        cacheStaff(interaction.user.id, {
          "Minecraft IGN": interaction.fields.getTextInputValue("ign"),
          "Discord Username (including tag)": interaction.fields.getTextInputValue("discord"),
          Age: interaction.fields.getTextInputValue("age"),
          "Country & Timezone": interaction.fields.getTextInputValue("timezone"),
          "Total Playtime on the Server": interaction.fields.getTextInputValue("playtime"),
          // summary keys
          ign: interaction.fields.getTextInputValue("ign"),
          discord: interaction.fields.getTextInputValue("discord"),
          age: interaction.fields.getTextInputValue("age"),
          timezone: interaction.fields.getTextInputValue("timezone"),
          playtime: interaction.fields.getTextInputValue("playtime"),
        });
        return interaction.showModal(modalStaff2());
      }

      if (interaction.customId === "modal_staff_2") {
        cacheStaff(interaction.user.id, {
          "What days/times are you usually active?": interaction.fields.getTextInputValue("active_times"),
          "How many hours per week can you reliably staff?": interaction.fields.getTextInputValue("hours_week"),
          "Previous staff experience (servers/role/what you handled)": interaction.fields.getTextInputValue("experience"),
          "Why do you want to become staff on our server?": interaction.fields.getTextInputValue("why_staff"),
          "What makes you a good fit for the team?": interaction.fields.getTextInputValue("good_fit"),
          // summary keys
          active_times: interaction.fields.getTextInputValue("active_times"),
          hours_week: interaction.fields.getTextInputValue("hours_week"),
          experience: interaction.fields.getTextInputValue("experience"),
          why_staff: interaction.fields.getTextInputValue("why_staff"),
          good_fit: interaction.fields.getTextInputValue("good_fit"),
        });
        return interaction.showModal(modalStaff3());
      }

      if (interaction.customId === "modal_staff_3") {
        cacheStaff(interaction.user.id, {
          "One strength + one weakness you're working on": interaction.fields.getTextInputValue("strength_weakness"),
          "Explain a time you defused/handled a difficult situation": interaction.fields.getTextInputValue("difficult_situation"),
          "How familiar are you with our server rules? (1–10) Explain": interaction.fields.getTextInputValue("rules_rating"),
          "Is there anything else you want us to know about you?": interaction.fields.getTextInputValue("anything_else") || "",
          "Something you improved over the past year + how it changed you": interaction.fields.getTextInputValue("improved_year"),
          // summary keys
          strength_weakness: interaction.fields.getTextInputValue("strength_weakness"),
          difficult_situation: interaction.fields.getTextInputValue("difficult_situation"),
          rules_rating: interaction.fields.getTextInputValue("rules_rating"),
          anything_else: interaction.fields.getTextInputValue("anything_else") || "",
          improved_year: interaction.fields.getTextInputValue("improved_year"),
        });
        return interaction.showModal(modalStaff4());
      }

      if (interaction.customId === "modal_staff_4") {
        cacheStaff(interaction.user.id, {
          "Personal challenge + how you handled it + what you learned": interaction.fields.getTextInputValue("personal_challenge"),
          "Qualities you bring that people overlook at first": interaction.fields.getTextInputValue("overlooked_qualities"),
          "If you join staff, first-month goals you’d set for yourself": interaction.fields.getTextInputValue("first_month_goals"),
          // summary keys
          personal_challenge: interaction.fields.getTextInputValue("personal_challenge"),
          overlooked_qualities: interaction.fields.getTextInputValue("overlooked_qualities"),
          first_month_goals: interaction.fields.getTextInputValue("first_month_goals"),
        });

        const answers = getStaff(interaction.user.id);
        clearStaff(interaction.user.id);

        if (!answers) {
          return interaction.reply({ content: "Staff application expired. Please try again.", ephemeral: true });
        }

        return createTicketChannel(interaction, "staffapp", answers);
      }
    }
  } catch (e) {
    console.error(e);
    if (interaction.isRepliable()) interaction.reply({ content: "Something went wrong.", ephemeral: true }).catch(() => {});
  }
});

// ---------- Start ----------
client.login(DISCORD_TOKEN);
