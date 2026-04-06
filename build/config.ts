import dotenv from "dotenv";

dotenv.config();

export type SupportedLanguage = "fr" | "en";

type TranslationSet = {
  accessPlaceholder: string;
  accessUpdated: string;
  channelMissing: string;
  channelNotManaged: string;
  channelRenameSuccess: (newName: string) => string;
  controlPanelIntro: (ownerMention: string) => string;
  createReason: string;
  defaultChannelName: (displayName: string) => string;
  fallbackNames: string[];
  invalidName: string;
  modalTitle: string;
  noLongerExists: string;
  notOwner: string;
  panelDescription: (channelName: string, isPrivate: boolean, allowedCount: number) => string;
  panelFooter: string;
  panelTitle: string;
  privateButton: string;
  privateStatus: string;
  publicButton: string;
  publicStatus: string;
  renameButton: string;
  renameInputLabel: string;
  transferNotice: (ownerMention: string) => string;
  unauthorizedJoin: string;
  updateReason: string;
};

const translations: Record<SupportedLanguage, TranslationSet> = {
  fr: {
    accessPlaceholder: "Choisir les membres autorisés",
    accessUpdated: "La liste des membres autorisés a été mise à jour.",
    channelMissing: "Le salon vocal associé est introuvable.",
    channelNotManaged: "Ce salon vocal privé n'est plus géré par le bot.",
    channelRenameSuccess: (newName) => `Le salon vocal a ete renommé en **${newName}**.`,
    controlPanelIntro: (ownerMention) => `Panneau de gestion de ${ownerMention}`,
    createReason: "Création d'un salon vocal privé",
    defaultChannelName: (displayName) => {
      const firstCharacter = displayName.trim().charAt(0).toLowerCase();
      const needsElision = ["a", "e", "i", "o", "u", "y", "h"].includes(firstCharacter);
      return needsElision ? `Salon d'${displayName}` : `Salon de ${displayName}`;
    },
    fallbackNames: [
      "Le cocon de {name}",
      "Le quartier de {name}",
      "Le repaire de {name}",
      "La salle de {name}",
      "Le bureau de {name}",
      "Le studio de {name}"
    ],
    invalidName: "Le nom saisi est invalide.",
    modalTitle: "Renommer le salon vocal",
    noLongerExists: "Ce salon vocal privé n'existe plus.",
    notOwner: "Vous n'êtes pas le propriétaire de ce salon vocal privé.",
    panelDescription: (channelName, isPrivate, allowedCount) =>
      `**${channelName}**\n${isPrivate ? "Mode privé activé." : "Mode public activé."}\n${allowedCount} membre(s) autorisé(s) en plus du propriétaire.`,
    panelFooter: "Les changements sont appliqués en direct sur le salon vocal.",
    panelTitle: "Gestion du salon vocal",
    privateButton: "Rendre privé",
    privateStatus: "Seuls les membres autorisés peuvent rejoindre le salon.",
    publicButton: "Rendre public",
    publicStatus: "Tous les membres peuvent rejoindre le salon.",
    renameButton: "Renommer",
    renameInputLabel: "Nouveau nom",
    transferNotice: (ownerMention) => `${ownerMention} devient le nouveau propriétaire du salon vocal.`,
    unauthorizedJoin: "Vous n'êtes pas autorisé a rejoindre ce salon vocal privé.",
    updateReason: "Mise à jour des permissions du salon vocal privé"
  },
  en: {
    accessPlaceholder: "Choose allowed members",
    accessUpdated: "The allowed member list has been updated.",
    channelMissing: "The linked voice channel could not be found.",
    channelNotManaged: "This private voice channel is no longer managed by the bot.",
    channelRenameSuccess: (newName) => `The voice channel has been renamed to **${newName}**.`,
    controlPanelIntro: (ownerMention) => `${ownerMention}'s control panel`,
    createReason: "Creating a private voice channel",
    defaultChannelName: (displayName) => `${displayName}'s room`,
    fallbackNames: [
      "{name}'s lounge",
      "{name}'s studio",
      "{name}'s squad",
      "{name}'s hub",
      "{name}'s office",
      "{name}'s den"
    ],
    invalidName: "The provided name is invalid.",
    modalTitle: "Rename voice channel",
    noLongerExists: "This private voice channel no longer exists.",
    notOwner: "You are not the owner of this private voice channel.",
    panelDescription: (channelName, isPrivate, allowedCount) =>
      `**${channelName}**\n${isPrivate ? "Private mode is enabled." : "Public mode is enabled."}\n${allowedCount} allowed member(s) besides the owner.`,
    panelFooter: "Changes are applied live to the voice channel.",
    panelTitle: "Voice Channel Controls",
    privateButton: "Make private",
    privateStatus: "Only allowed members can join this channel.",
    publicButton: "Make public",
    publicStatus: "Everyone can join this channel.",
    renameButton: "Rename",
    renameInputLabel: "New name",
    transferNotice: (ownerMention) => `${ownerMention} is now the new voice channel owner.`,
    unauthorizedJoin: "You are not allowed to join this private voice channel.",
    updateReason: "Updating private voice channel permissions"
  }
};

type AppConfig = {
  categoryId: string;
  createChannelId: string;
  defaultAccentColor: number;
  emptyChannelSweepMs: number;
  lang: SupportedLanguage;
  maxAllowedUsers: number;
  panelMentionTtlMs: number;
  token: string;
};

type TranslationTextKey = Exclude<keyof TranslationSet, "fallbackNames">;

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function parsePositiveInteger(rawValue: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(rawValue ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseLanguage(rawValue: string | undefined): SupportedLanguage {
  return rawValue === "en" ? "en" : "fr";
}

function parseColor(rawValue: string | undefined): number {
  const normalized = (rawValue ?? "").replace("#", "").trim();
  if (!normalized) {
    return 0x2b8a3e;
  }

  const parsed = Number.parseInt(normalized, 16);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 0xffffff ? parsed : 0x2b8a3e;
}

export const config: AppConfig = {
  categoryId: requireEnv("PRIVATE_VOICE_CATEGORY_ID"),
  createChannelId: requireEnv("PRIVATE_VOICE_CREATE_CHANNEL_ID"),
  defaultAccentColor: parseColor(process.env.PVC_FALLBACK_COLOR),
  emptyChannelSweepMs: parsePositiveInteger(process.env.PVC_EMPTY_CHANNEL_SWEEP_MS, 60_000),
  lang: parseLanguage(process.env.PVC_LANG),
  maxAllowedUsers: Math.min(parsePositiveInteger(process.env.PVC_MAX_ALLOWED_USERS, 10), 25),
  panelMentionTtlMs: parsePositiveInteger(process.env.PVC_PANEL_MENTION_TTL_MS, 3_000),
  token: requireEnv("DISCORD_TOKEN")
};

export function t(key: TranslationTextKey, ...args: unknown[]): string {
  const entry = translations[config.lang][key] as string | ((...input: unknown[]) => string);
  if (typeof entry === "function") {
    return entry(...args);
  }

  return entry;
}

export function createDefaultPrivateChannelName(displayName: string): string {
  return translations[config.lang].defaultChannelName(displayName);
}

export function createSuggestedChannelName(displayName: string): string {
  const options = translations[config.lang].fallbackNames;
  const template = options[Math.floor(Math.random() * options.length)] ?? "{name}";
  return template.replace("{name}", displayName);
}
