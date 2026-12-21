import posthog from 'posthog-js';
import { browser } from '$app/env';
import { PUBLIC_POSTHOG_PROJECT_KEY } from '$app/env/public';

export const load = async () => {
	if (browser && PUBLIC_POSTHOG_PROJECT_KEY) {
		posthog.init(PUBLIC_POSTHOG_PROJECT_KEY, {
			api_host: 'https://us.i.posthog.com',
			defaults: '2026-01-30',
		});
	}

	return;
};
