# Discord Private Voice Manager

This README includes both English and French sections.

The bot is multilingual through `PVC_LANG`, currently supports `en` and `fr`, and can be extended easily in `build/config.ts`.

## English

Open-source Discord bot to create, manage, and clean up private voice channels with `discord.js`, `TypeScript`, and `Prisma`.

### Features

- Automatically creates a private voice channel when a member joins the configured create channel
- Automatically moves the member into their own channel
- Components V2 control panel to rename the channel, toggle public/private mode, and manage allowed members
- Robust Discord permission synchronization
- Automatic cleanup for empty channels and stale database records
- Language support through `PVC_LANG` (`fr` or `en`)

### Structure

- `build/`: TypeScript source code
- `src/`: compiled JavaScript output
- `prisma/schema.prisma`: Prisma schema
- `index.js`: ESM root entrypoint

### Database setup

This project uses Prisma with a PostgreSQL database.

Recommended option: Neon

- Neon official site: https://neon.com/
- Prisma + Neon guide: https://neon.com/docs/guides/prisma
- Pricing: https://neon.com/pricing

As of April 6, 2026, Neon shows a Free plan at `$0`, with no time limit and no credit card required. It is a good fit for testing or small personal/community bots.

After creating your Neon database, copy the two PostgreSQL URLs from the Neon dashboard:

- `DATABASE_URL`: pooled connection, usually with `-pooler` in the hostname
- `DIRECT_URL`: direct connection for Prisma CLI commands

Example:

```env
DATABASE_URL=postgresql://user:password@ep-example-123456-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require
DIRECT_URL=postgresql://user:password@ep-example-123456.eu-central-1.aws.neon.tech/neondb?sslmode=require
```

### Installation

1. Copy `.env.example` to `.env`
2. Create a PostgreSQL database for Prisma
3. If you want a quick hosted database, create a Neon project and copy its connection URLs into `.env`
4. Fill in `DISCORD_TOKEN`, `DATABASE_URL`, `DIRECT_URL`, `PRIVATE_VOICE_CREATE_CHANNEL_ID`, and `PRIVATE_VOICE_CATEGORY_ID`
5. Install dependencies with `npm install`
6. Generate Prisma Client with `npx prisma generate`
7. Apply the schema with `npx prisma db push`
8. Compile the TypeScript code with `npx tsc`
9. Run the bot with `node index.js`

You can also use the package scripts:

- `npm run build`
- `npm start`

### Environment variables

- `DISCORD_TOKEN`: Discord bot token
- `DATABASE_URL`: pooled PostgreSQL connection string used by the app
- `DIRECT_URL`: direct PostgreSQL connection string used by Prisma CLI
- `PRIVATE_VOICE_CREATE_CHANNEL_ID`: ID of the voice channel used to trigger channel creation
- `PRIVATE_VOICE_CATEGORY_ID`: ID of the category that will contain private channels
- `PVC_LANG`: bot language, `fr` or `en`
- `PVC_EMPTY_CHANNEL_SWEEP_MS`: cleanup interval for empty channels
- `PVC_PANEL_MENTION_TTL_MS`: delay before deleting the welcome mention
- `PVC_MAX_ALLOWED_USERS`: maximum number of users selectable in the allowlist
- `PVC_FALLBACK_COLOR`: fallback hexadecimal accent color for the Components V2 panel

## Francais

Bot Discord open-source pour creer, gerer et nettoyer automatiquement des salons vocaux prives avec `discord.js`, `TypeScript` et `Prisma`.

### Fonctionnalites

- Création automatique d'un salon vocal privé quand un membre rejoint le salon de création
- Déplacement automatique du membre dans son salon
- Panneau de gestion Components V2 pour renommer le salon, basculer en public/privé et gérer les membres autorisés
- Synchronisation robuste des permissions Discord
- Nettoyage automatique des salons vides et suppression des entrees obsolètes en base
- Support multilingue via `PVC_LANG` (`fr` ou `en`)

### Structure

- `build/`: code source TypeScript
- `src/`: sortie compilée JavaScript
- `prisma/schema.prisma`: schema Prisma
- `index.js`: point d'entrée ESM a la racine

### Base de donnees

Le projet utilise Prisma avec une base PostgreSQL.

Option conseillée: Neon

- Site officiel: https://neon.com/
- Guide Prisma + Neon: https://neon.com/docs/guides/prisma
- Tarifs: https://neon.com/pricing

Au 6 avril 2026, Neon affiche un plan Free a `0 $`, sans limite de durée et sans carte bancaire obligatoire. C'est pratique pour tester le bot ou heberger un petit serveur communautaire.

Apres avoir créé la base Neon, recupère les deux URL PostgreSQL dans le dashboard:

- `DATABASE_URL`: URL pooled, avec en général `-pooler` dans l'hôte
- `DIRECT_URL`: URL directe pour les commandes Prisma CLI

Exemple:

```env
DATABASE_URL=postgresql://user:password@ep-example-123456-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require
DIRECT_URL=postgresql://user:password@ep-example-123456.eu-central-1.aws.neon.tech/neondb?sslmode=require
```

### Installation

1. Copier `.env.example` vers `.env`
2. Créer une base PostgreSQL pour Prisma
3. Si tu veux une base hebergée rapidement, créer un projet Neon puis copier ses URL de connexion dans `.env`
4. Renseigner `DISCORD_TOKEN`, `DATABASE_URL`, `DIRECT_URL`, `PRIVATE_VOICE_CREATE_CHANNEL_ID` et `PRIVATE_VOICE_CATEGORY_ID`
5. Installer les dépendances avec `npm install`
6. Générer Prisma Client avec `npx prisma generate`
7. Appliquer le schema avec `npx prisma db push`
8. Compiler le code avec `npx tsc`
9. Lancer le bot avec `node index.js`

Tu peux aussi utiliser les scripts npm:

- `npm run build`
- `npm start`

### Variables d'environnement

- `DISCORD_TOKEN`: token du bot Discord
- `DATABASE_URL`: URL PostgreSQL pooled utilisée par l'application
- `DIRECT_URL`: URL PostgreSQL directe utilisée par Prisma CLI
- `PRIVATE_VOICE_CREATE_CHANNEL_ID`: ID du salon vocal qui déclenche la création
- `PRIVATE_VOICE_CATEGORY_ID`: ID de la catégorie qui contiendra les salons privés
- `PVC_LANG`: langue des textes du bot, `fr` ou `en`
- `PVC_EMPTY_CHANNEL_SWEEP_MS`: fréquence de nettoyage des salons vides
- `PVC_PANEL_MENTION_TTL_MS`: délai avant suppression de la mention d'accueil
- `PVC_MAX_ALLOWED_USERS`: nombre maximum d'utilisateurs sélectionnables dans la liste blanche
- `PVC_FALLBACK_COLOR`: couleur héxadecimale de secours du panneau Components V2
