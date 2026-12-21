import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => value;

export const variables = defineEnvVars({
	AIRTABLE_BASE_ID: { schema: optional },
	AIRTABLE_PAT: { schema: optional },
	AIRTABLE_TABLE_ID: { schema: optional },
	ASCPIXI_BYPASS: { schema: optional },
	BASE_URL: { schema: optional },
	DISABLE_SLACK_MESSAGES: { schema: optional },
	ENCRYPTION_KEY: { schema: optional },
	HACKATIME_OAUTH_SECRET: { schema: optional },
	HACKATIME_START_DATE: { schema: optional },
	HACKATIME_STATS_API_KEY: { schema: optional },
	HCA_BASE_URL: { schema: optional },
	HCA_CLIENT_SECRET: { schema: optional },
	POSTGRES_DATABASE_URL: { schema: optional },
	S3_ACCESS_KEY_ID: { schema: optional },
	S3_BUCKET: { schema: optional },
	S3_ENDPOINT: { schema: optional },
	S3_PUBLIC_URL: { schema: optional },
	S3_SECRET_ACCESS_KEY: { schema: optional },
	SESSION_SECRET: { schema: optional },
	SHIPS_ALLOWED: { schema: optional },
	SHOP_UPDATES_CHANNEL_ID: { schema: optional },
	SIDEKICK_SECRET: { schema: optional },
	SLACK_BOT_USER_OAUTH_TOKEN: { schema: optional },
	PUBLIC_HACKATIME_OAUTH_UID: { public: true, schema: optional },
	PUBLIC_HCA_CLIENT_ID: { public: true, schema: optional },
	PUBLIC_POSTHOG_PROJECT_KEY: { public: true, schema: optional },
});
