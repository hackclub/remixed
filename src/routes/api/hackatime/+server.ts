import { decrypt } from '#lib/server/crypto.ts';
import { getProjects } from '#lib/server/hackatimeProjects.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user?.accessToken) {
		return new Response('Hackatime not connected', { status: 409 });
	}

	const accessToken = decrypt(locals.user!.accessToken);
	const projects = await getProjects(locals.user!.id, accessToken);

	return new Response(JSON.stringify(projects));
};
