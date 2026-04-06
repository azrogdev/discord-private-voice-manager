import {
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  Client,
  DiscordAPIError,
  GatewayIntentBits,
  Guild,
  GuildMember,
  LabelBuilder,
  MessageCreateOptions,
  MessageEditOptions,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  OverwriteResolvable,
  PermissionFlagsBits,
  PermissionResolvable,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  UserSelectMenuInteraction,
  VoiceChannel,
  SeparatorSpacingSize,
  type CacheType,
  type VoiceState
} from "discord.js";
import { ContainerBuilder } from "@discordjs/builders";
import { PrismaClient, type PrivateVoiceChannel } from "@prisma/client";
import { config, createDefaultPrivateChannelName, t } from "./config.js";

const prisma = new PrismaClient();
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const UNKNOWN_CHANNEL_ERROR = 10_003;

const MEMBER_CHANNEL_PERMISSIONS: PermissionResolvable[] = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.Connect,
  PermissionFlagsBits.Speak,
  PermissionFlagsBits.Stream,
  PermissionFlagsBits.UseVAD,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.AddReactions
];

const OWNER_CHANNEL_PERMISSIONS: PermissionResolvable[] = [
  ...MEMBER_CHANNEL_PERMISSIONS,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.MoveMembers,
  PermissionFlagsBits.MuteMembers,
  PermissionFlagsBits.DeafenMembers
];

const BOT_CHANNEL_PERMISSIONS: PermissionResolvable[] = [
  ...OWNER_CHANNEL_PERMISSIONS,
  PermissionFlagsBits.ManageMessages
];

const memberLocks = new Map<string, Promise<unknown>>();
let cleanupTimer: NodeJS.Timeout | null = null;
let shuttingDown = false;

type PanelCreatePayload = Pick<MessageCreateOptions, "components" | "flags">;
type PanelUpdatePayload = Pick<MessageEditOptions, "components" | "content" | "flags">;

type PanelAction = "toggle" | "rename" | "rename_input" | "access";

type ParsedCustomId = {
  action: PanelAction;
  channelId: string;
  ownerId: string;
};

function sanitizeChannelName(input: string): string {
  return input.replace(/\s+/g, " ").trim().slice(0, 100);
}

function isManagedVoiceChannel(channel: unknown): channel is VoiceChannel {
  return channel instanceof VoiceChannel && channel.type === ChannelType.GuildVoice;
}

function parsePanelCustomId(customId: string): ParsedCustomId | null {
  const [prefix, action, ownerId, channelId] = customId.split(":");
  if (prefix !== "pvc" || !action || !ownerId || !channelId) {
    return null;
  }

  if (!["toggle", "rename", "rename_input", "access"].includes(action)) {
    return null;
  }

  return {
    action: action as PanelAction,
    channelId,
    ownerId
  };
}

function resolveMemberAccentColor(member: GuildMember): number {
  const coloredRole = member.roles.cache
    .sort((left, right) => right.position - left.position)
    .find((role) => role.colors.primaryColor > 0);

  return coloredRole?.colors.primaryColor ?? config.defaultAccentColor;
}

function composeAllowedIds(ownerId: string, selectedUserIds: string[]): string[] {
  return Array.from(new Set([ownerId, ...selectedUserIds]));
}

function isMemberAllowed(member: GuildMember, pvc: PrivateVoiceChannel): boolean {
  if (member.id === pvc.ownerId) {
    return true;
  }

  if (member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return true;
  }

  return !pvc.isPrivate || pvc.allowedIds.includes(member.id);
}

function logError(context: string, error: unknown): void {
  console.error(`[private-voice-manager] ${context}`);
  console.error(error);
}

async function withMemberLock<T>(guildId: string, memberId: string, task: () => Promise<T>): Promise<T> {
  const key = `${guildId}:${memberId}`;
  const previous = memberLocks.get(key) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const current = previous
    .catch(() => undefined)
    .then(() => gate);

  memberLocks.set(key, current);
  await previous.catch(() => undefined);

  try {
    return await task();
  } finally {
    releaseCurrent();
    if (memberLocks.get(key) === current) {
      memberLocks.delete(key);
    }
  }
}

async function fetchVoiceChannelFromGuild(guild: Guild, channelId: string): Promise<VoiceChannel | null> {
  const cached = guild.channels.cache.get(channelId);
  if (isManagedVoiceChannel(cached)) {
    return cached;
  }

  try {
    const fetched = await guild.channels.fetch(channelId);
    return isManagedVoiceChannel(fetched) ? fetched : null;
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === UNKNOWN_CHANNEL_ERROR) {
      return null;
    }

    throw error;
  }
}

async function safelyDeleteChannel(channel: VoiceChannel, reason: string): Promise<void> {
  try {
    await channel.delete(reason);
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === UNKNOWN_CHANNEL_ERROR) {
      return;
    }

    throw error;
  }
}

async function removeTrackedChannel(channelId: string, reason: string): Promise<void> {
  const channel = await client.channels.fetch(channelId).catch((error: unknown) => {
    if (error instanceof DiscordAPIError && error.code === UNKNOWN_CHANNEL_ERROR) {
      return null;
    }

    throw error;
  });

  if (isManagedVoiceChannel(channel)) {
    await safelyDeleteChannel(channel, reason);
  }

  await prisma.privateVoiceChannel.deleteMany({
    where: {
      channelId
    }
  });
}

async function syncChannelPermissions(guild: Guild, channel: VoiceChannel, pvc: PrivateVoiceChannel): Promise<void> {
  const botUserId = guild.client.user?.id;
  if (!botUserId) {
    throw new Error("Bot user is not available.");
  }

  const overwrites: OverwriteResolvable[] = [
    {
      id: guild.roles.everyone.id,
      allow: pvc.isPrivate ? [] : MEMBER_CHANNEL_PERMISSIONS,
      deny: pvc.isPrivate ? [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] : []
    },
    {
      id: pvc.ownerId,
      allow: OWNER_CHANNEL_PERMISSIONS
    },
    {
      id: botUserId,
      allow: BOT_CHANNEL_PERMISSIONS
    }
  ];

  if (pvc.isPrivate) {
    for (const allowedId of pvc.allowedIds) {
      if (allowedId === pvc.ownerId) {
        continue;
      }

      overwrites.push({
        id: allowedId,
        allow: MEMBER_CHANNEL_PERMISSIONS
      });
    }
  }

  await channel.permissionOverwrites.set(overwrites, t("updateReason"));
}

function buildPanelContainer(owner: GuildMember, pvc: PrivateVoiceChannel, channelName: string): ContainerBuilder {
  const allowedCount = Math.max(pvc.allowedIds.filter((id) => id !== pvc.ownerId).length, 0);
  const container = new ContainerBuilder()
    .setAccentColor(resolveMemberAccentColor(owner))
    .addTextDisplayComponents((text) => text.setContent(`## ${t("panelTitle")}\n${t("controlPanelIntro", owner.toString())}`))
    .addSeparatorComponents((separator) => separator.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addSectionComponents((section) =>
      section
        .addTextDisplayComponents((text) =>
          text.setContent(
            `${t("panelDescription", channelName, pvc.isPrivate, allowedCount)}\n> ${pvc.isPrivate ? t("privateStatus") : t("publicStatus")}`
          )
        )
        .setButtonAccessory((button) =>
          button
            .setCustomId(`pvc:toggle:${pvc.ownerId}:${pvc.channelId}`)
            .setLabel(pvc.isPrivate ? t("publicButton") : t("privateButton"))
            .setStyle(pvc.isPrivate ? ButtonStyle.Success : ButtonStyle.Secondary)
        )
    )
    .addSeparatorComponents((separator) => separator.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addSectionComponents((section) =>
      section
        .addTextDisplayComponents((text) => text.setContent(t("panelFooter")))
        .setButtonAccessory((button) =>
          button
            .setCustomId(`pvc:rename:${pvc.ownerId}:${pvc.channelId}`)
            .setLabel(t("renameButton"))
            .setStyle(ButtonStyle.Primary)
        )
    );

  if (pvc.isPrivate) {
    container
      .addSeparatorComponents((separator) => separator.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
      .addActionRowComponents((row) =>
        row.addComponents(
          new UserSelectMenuBuilder()
            .setCustomId(`pvc:access:${pvc.ownerId}:${pvc.channelId}`)
            .setPlaceholder(t("accessPlaceholder"))
            .setMinValues(0)
            .setMaxValues(config.maxAllowedUsers)
            .setDefaultUsers(pvc.allowedIds.filter((id) => id !== pvc.ownerId))
        )
      );
  }

  return container;
}

function buildControlPanelCreateMessage(owner: GuildMember, pvc: PrivateVoiceChannel, channelName: string): PanelCreatePayload {
  return {
    components: [buildPanelContainer(owner, pvc, channelName)],
    flags: MessageFlags.IsComponentsV2
  };
}

function buildControlPanelUpdateMessage(owner: GuildMember, pvc: PrivateVoiceChannel, channelName: string): PanelUpdatePayload {
  return {
    content: null,
    components: [buildPanelContainer(owner, pvc, channelName)],
    flags: MessageFlags.IsComponentsV2
  };
}

async function sendManagedChannelMessage(
  channel: VoiceChannel,
  payload: string | MessageCreateOptions
): Promise<void> {
  if (!channel.isSendable()) {
    return;
  }

  await channel.send(payload).catch((error) => {
    logError(`failed to send a message in voice channel ${channel.id}`, error);
  });
}

async function refreshPanelMessage(
  interaction: ButtonInteraction<CacheType> | UserSelectMenuInteraction<CacheType>,
  owner: GuildMember,
  pvc: PrivateVoiceChannel,
  channelName: string
): Promise<void> {
  await interaction.message.edit(buildControlPanelUpdateMessage(owner, pvc, channelName)).catch((error) => {
    logError(`failed to refresh control panel for channel ${pvc.channelId}`, error);
  });
}

async function sendOwnerGreeting(channel: VoiceChannel, owner: GuildMember): Promise<void> {
  if (!channel.isSendable()) {
    return;
  }

  const pingMessage = await channel.send({
    content: owner.toString()
  }).catch((error) => {
    logError(`failed to send greeting in voice channel ${channel.id}`, error);
    return null;
  });

  if (!pingMessage) {
    return;
  }

  setTimeout(() => {
    void pingMessage.delete().catch(() => undefined);
  }, config.panelMentionTtlMs);
}

async function createPrivateVoiceChannel(guild: Guild, owner: GuildMember): Promise<{ channel: VoiceChannel; pvc: PrivateVoiceChannel }> {
  const category = guild.channels.cache.get(config.categoryId) ?? await guild.channels.fetch(config.categoryId);
  if (!category || category.type !== ChannelType.GuildCategory) {
    throw new Error(`Configured category ${config.categoryId} was not found or is not a category.`);
  }

  const channelName = sanitizeChannelName(createDefaultPrivateChannelName(owner.displayName));
  const channel = await guild.channels.create({
    name: channelName,
    type: ChannelType.GuildVoice,
    parent: category.id,
    permissionOverwrites: [
      {
        id: guild.roles.everyone.id,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect]
      },
      {
        id: owner.id,
        allow: OWNER_CHANNEL_PERMISSIONS
      },
      {
        id: guild.client.user!.id,
        allow: BOT_CHANNEL_PERMISSIONS
      }
    ],
    reason: t("createReason")
  });

  try {
    const pvc = await prisma.privateVoiceChannel.create({
      data: {
        allowedIds: [owner.id],
        channelId: channel.id,
        isPrivate: true,
        ownerId: owner.id
      }
    });

    await syncChannelPermissions(guild, channel, pvc);
    return { channel, pvc };
  } catch (error) {
    await safelyDeleteChannel(channel, "Rolling back failed private voice channel creation").catch(() => undefined);
    throw error;
  }
}

async function findReusablePrivateChannel(guild: Guild, ownerId: string): Promise<{ channel: VoiceChannel; pvc: PrivateVoiceChannel } | null> {
  const trackedChannels = await prisma.privateVoiceChannel.findMany({
    where: {
      ownerId
    },
    orderBy: {
      createdAt: "desc"
    }
  });

  const staleChannelIds: string[] = [];

  for (const pvc of trackedChannels) {
    const channel = await fetchVoiceChannelFromGuild(guild, pvc.channelId);
    if (!channel) {
      staleChannelIds.push(pvc.channelId);
      continue;
    }

    return { channel, pvc };
  }

  if (staleChannelIds.length > 0) {
    await prisma.privateVoiceChannel.deleteMany({
      where: {
        channelId: {
          in: staleChannelIds
        }
      }
    });
  }

  return null;
}

async function publishControlPanel(channel: VoiceChannel, owner: GuildMember, pvc: PrivateVoiceChannel): Promise<void> {
  await sendManagedChannelMessage(channel, buildControlPanelCreateMessage(owner, pvc, channel.name));
  await sendOwnerGreeting(channel, owner);
}

async function reassignOwnerIfNeeded(channel: VoiceChannel, pvc: PrivateVoiceChannel, leavingMemberId: string): Promise<void> {
  if (pvc.ownerId !== leavingMemberId || channel.members.size === 0) {
    return;
  }

  const nextOwner = channel.members.first();
  if (!nextOwner) {
    return;
  }

  const updated = await prisma.privateVoiceChannel.update({
    where: {
      channelId: channel.id
    },
    data: {
      allowedIds: composeAllowedIds(nextOwner.id, pvc.allowedIds),
      ownerId: nextOwner.id
    }
  });

  await syncChannelPermissions(channel.guild, channel, updated);
  await sendManagedChannelMessage(channel, {
    content: t("transferNotice", nextOwner.toString())
  });
  await publishControlPanel(channel, nextOwner, updated);
}

async function cleanupIfEmpty(channelId: string): Promise<void> {
  const pvc = await prisma.privateVoiceChannel.findUnique({
    where: {
      channelId
    }
  });

  if (!pvc) {
    return;
  }

  const channel = await client.channels.fetch(channelId).catch((error: unknown) => {
    if (error instanceof DiscordAPIError && error.code === UNKNOWN_CHANNEL_ERROR) {
      return null;
    }

    throw error;
  });

  if (!channel || !isManagedVoiceChannel(channel)) {
    await prisma.privateVoiceChannel.deleteMany({
      where: {
        channelId
      }
    });
    return;
  }

  if (channel.members.size > 0) {
    return;
  }

  await safelyDeleteChannel(channel, "Deleting an empty private voice channel");
  await prisma.privateVoiceChannel.deleteMany({
    where: {
      channelId
    }
  });
}

async function runCleanupSweep(): Promise<void> {
  const trackedChannels = await prisma.privateVoiceChannel.findMany();

  for (const pvc of trackedChannels) {
    await cleanupIfEmpty(pvc.channelId).catch((error) => {
      logError(`cleanup sweep failed for channel ${pvc.channelId}`, error);
    });
  }
}

async function handleCreateChannelJoin(newState: VoiceState, oldState: VoiceState): Promise<boolean> {
  const member = newState.member;
  if (!member) {
    return false;
  }

  const reused = await findReusablePrivateChannel(newState.guild, member.id);
  if (reused) {
    await member.voice.setChannel(reused.channel);
    return oldState.channelId === reused.channel.id;
  }

  const created = await createPrivateVoiceChannel(newState.guild, member);
  await member.voice.setChannel(created.channel);
  await publishControlPanel(created.channel, member, created.pvc);
  return false;
}

async function handleVoiceStateUpdate(oldState: VoiceState, newState: VoiceState): Promise<void> {
  if (oldState.channelId === newState.channelId) {
    return;
  }

  const member = newState.member ?? oldState.member;
  if (!member || member.user.bot) {
    return;
  }

  await withMemberLock(newState.guild.id, member.id, async () => {
    if (newState.channelId === config.createChannelId) {
      const movedBackToOwnedChannel = await handleCreateChannelJoin(newState, oldState);
      if (movedBackToOwnedChannel) {
        return;
      }
    }

    if (newState.channelId) {
      const joinedTrackedChannel = await prisma.privateVoiceChannel.findUnique({
        where: {
          channelId: newState.channelId
        }
      });

      if (joinedTrackedChannel && joinedTrackedChannel.isPrivate && !isMemberAllowed(member, joinedTrackedChannel)) {
        await member.voice.setChannel(null, "User is not allowed in this private voice channel").catch((error) => {
          logError(`failed to remove unauthorized member ${member.id} from ${newState.channelId}`, error);
        });
      }
    }

    if (!oldState.channelId) {
      return;
    }

    const previousPvc = await prisma.privateVoiceChannel.findUnique({
      where: {
        channelId: oldState.channelId
      }
    });

    if (!previousPvc) {
      return;
    }

    const oldChannel = await fetchVoiceChannelFromGuild(oldState.guild, oldState.channelId);
    if (!oldChannel) {
      await prisma.privateVoiceChannel.deleteMany({
        where: {
          channelId: oldState.channelId
        }
      });
      return;
    }

    if (oldChannel.members.size === 0) {
      await removeTrackedChannel(oldChannel.id, "Deleting an empty private voice channel");
      return;
    }

    await reassignOwnerIfNeeded(oldChannel, previousPvc, member.id);
  });
}

async function getTrackedChannel(guild: Guild, channelId: string): Promise<{ channel: VoiceChannel; pvc: PrivateVoiceChannel } | null> {
  const pvc = await prisma.privateVoiceChannel.findUnique({
    where: {
      channelId
    }
  });

  if (!pvc) {
    return null;
  }

  const channel = await fetchVoiceChannelFromGuild(guild, channelId);
  if (!channel) {
    await prisma.privateVoiceChannel.deleteMany({
      where: {
        channelId
      }
    });
    return null;
  }

  return { channel, pvc };
}

async function ensureOwnerInteraction(
  interaction: ButtonInteraction<CacheType> | ModalSubmitInteraction<CacheType> | UserSelectMenuInteraction<CacheType>,
  ownerId: string
): Promise<GuildMember | null> {
  const member = interaction.member instanceof GuildMember ? interaction.member : null;
  if (!member) {
    return null;
  }

  if (member.id !== ownerId) {
    if (interaction.isModalSubmit()) {
      await interaction.editReply({
        content: t("notOwner")
      }).catch(() => undefined);
    } else {
      await interaction.reply({
        content: t("notOwner"),
        flags: MessageFlags.Ephemeral
      }).catch(() => undefined);
    }

    return null;
  }

  return member;
}

async function handleButtonInteraction(interaction: ButtonInteraction<CacheType>, parsed: ParsedCustomId): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    return;
  }

  const owner = await ensureOwnerInteraction(interaction, parsed.ownerId);
  if (!owner) {
    return;
  }

  const tracked = await getTrackedChannel(guild, parsed.channelId);
  if (!tracked) {
    await interaction.reply({
      content: t("noLongerExists"),
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (parsed.action === "rename") {
    const modal = new ModalBuilder()
      .setCustomId(`pvc:rename_input:${parsed.ownerId}:${parsed.channelId}`)
      .setTitle(t("modalTitle"));

    const input = new TextInputBuilder()
      .setCustomId("name")
      .setRequired(true)
      .setMinLength(1)
      .setMaxLength(100)
      .setStyle(TextInputStyle.Short)
      .setValue(tracked.channel.name);

    const label = new LabelBuilder()
      .setLabel(t("renameInputLabel"))
      .setTextInputComponent(input);

    modal.addLabelComponents(label);
    await interaction.showModal(modal);
    return;
  }

  const updated = await prisma.privateVoiceChannel.update({
    where: {
      channelId: parsed.channelId
    },
    data: {
      isPrivate: !tracked.pvc.isPrivate
    }
  });

  await syncChannelPermissions(guild, tracked.channel, updated);
  await interaction.update(buildControlPanelUpdateMessage(owner, updated, tracked.channel.name));
}

async function handleModalInteraction(interaction: ModalSubmitInteraction<CacheType>, parsed: ParsedCustomId): Promise<void> {
  await interaction.deferReply({
    flags: MessageFlags.Ephemeral
  });

  const guild = interaction.guild;
  if (!guild) {
    return;
  }

  const owner = await ensureOwnerInteraction(interaction, parsed.ownerId);
  if (!owner) {
    return;
  }

  const tracked = await getTrackedChannel(guild, parsed.channelId);
  if (!tracked) {
    await interaction.editReply({
      content: t("noLongerExists")
    });
    return;
  }

  const requestedName = sanitizeChannelName(interaction.fields.getTextInputValue("name"));
  if (!requestedName) {
    await interaction.editReply({
      content: t("invalidName")
    });
    return;
  }

  await tracked.channel.setName(requestedName);
  await interaction.editReply({
    content: t("channelRenameSuccess", requestedName)
  });
}

async function handleUserSelectInteraction(interaction: UserSelectMenuInteraction<CacheType>, parsed: ParsedCustomId): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    return;
  }

  const owner = await ensureOwnerInteraction(interaction, parsed.ownerId);
  if (!owner) {
    return;
  }

  const tracked = await getTrackedChannel(guild, parsed.channelId);
  if (!tracked) {
    await interaction.reply({
      content: t("noLongerExists"),
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await interaction.deferUpdate();

  const allowedIds = composeAllowedIds(parsed.ownerId, interaction.values.slice(0, config.maxAllowedUsers));
  const updated = await prisma.privateVoiceChannel.update({
    where: {
      channelId: parsed.channelId
    },
    data: {
      allowedIds
    }
  });

  await syncChannelPermissions(guild, tracked.channel, updated);
  await refreshPanelMessage(interaction, owner, updated, tracked.channel.name);
  await interaction.followUp({
    content: t("accessUpdated"),
    flags: MessageFlags.Ephemeral
  });
}

async function handleInteraction(interaction: ButtonInteraction<CacheType> | ModalSubmitInteraction<CacheType> | UserSelectMenuInteraction<CacheType>): Promise<void> {
  const parsed = parsePanelCustomId(interaction.customId);
  if (!parsed) {
    return;
  }

  if (interaction.isButton()) {
    await handleButtonInteraction(interaction, parsed);
    return;
  }

  if (interaction.isModalSubmit()) {
    await handleModalInteraction(interaction, parsed);
    return;
  }

  if (interaction.isUserSelectMenu()) {
    await handleUserSelectInteraction(interaction, parsed);
  }
}

async function reconcileTrackedChannels(): Promise<void> {
  const trackedChannels = await prisma.privateVoiceChannel.findMany();

  for (const pvc of trackedChannels) {
    const channel = await client.channels.fetch(pvc.channelId).catch((error: unknown) => {
      if (error instanceof DiscordAPIError && error.code === UNKNOWN_CHANNEL_ERROR) {
        return null;
      }

      throw error;
    });

    if (!channel || !isManagedVoiceChannel(channel)) {
      await prisma.privateVoiceChannel.deleteMany({
        where: {
          channelId: pvc.channelId
        }
      });
      continue;
    }

    if (channel.members.size === 0) {
      await removeTrackedChannel(channel.id, "Deleting an empty private voice channel during startup");
      continue;
    }

    await syncChannelPermissions(channel.guild, channel, pvc).catch((error) => {
      logError(`failed to resync permissions for ${channel.id}`, error);
    });
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;

  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }

  console.log(`[private-voice-manager] shutting down after ${signal}`);

  client.destroy();
  await prisma.$disconnect();
}

client.once("ready", async (readyClient) => {
  console.log(`[private-voice-manager] logged in as ${readyClient.user.tag}`);

  await reconcileTrackedChannels();

  cleanupTimer = setInterval(() => {
    void runCleanupSweep().catch((error) => {
      logError("periodic cleanup sweep failed", error);
    });
  }, config.emptyChannelSweepMs);
});

client.on("voiceStateUpdate", (oldState, newState) => {
  void handleVoiceStateUpdate(oldState, newState).catch((error) => {
    logError("voiceStateUpdate failed", error);
  });
});

client.on("channelDelete", (channel) => {
  if (!isManagedVoiceChannel(channel)) {
    return;
  }

  void prisma.privateVoiceChannel.deleteMany({
    where: {
      channelId: channel.id
    }
  }).catch((error) => {
    logError(`channelDelete cleanup failed for ${channel.id}`, error);
  });
});

client.on("interactionCreate", (interaction) => {
  if (!interaction.isButton() && !interaction.isModalSubmit() && !interaction.isUserSelectMenu()) {
    return;
  }

  void handleInteraction(interaction).catch(async (error) => {
    logError("interactionCreate failed", error);

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({
        content: t("channelNotManaged"),
        flags: MessageFlags.Ephemeral
      }).catch(() => undefined);
      return;
    }

    await interaction.reply({
      content: t("channelNotManaged"),
      flags: MessageFlags.Ephemeral
    }).catch(() => undefined);
  });
});

client.on("error", (error) => {
  logError("client error", error);
});

process.on("SIGINT", () => {
  void shutdown("SIGINT").finally(() => process.exit(0));
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM").finally(() => process.exit(0));
});

process.on("unhandledRejection", (error) => {
  logError("unhandledRejection", error);
});

process.on("uncaughtException", (error) => {
  logError("uncaughtException", error);
});

void client.login(config.token).catch(async (error) => {
  logError("login failed", error);
  await prisma.$disconnect();
  process.exit(1);
});
