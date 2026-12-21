import { db } from '#lib/server/db/index.ts';
import { projects } from '#lib/server/db/schema.ts';
import { redirect, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { decrypt } from '#lib/server/crypto.ts';
import { isProjectCategory, type ProjectCategory } from '#lib';
import { eq } from 'drizzle-orm';
import { getProjects } from '#lib/server/hackatimeProjects.ts';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) return new Response('Unauthorized', { status: 401 });
	if (!locals.user.accessToken) throw redirect(303, '/auth/hackatime');
	const accessToken = decrypt(locals.user.accessToken);

	const projects = await getProjects(locals.user.id, accessToken);

	return {
		projects: projects
			.filter((proj: any) => proj.claimedBy == null)
			.map((proj: any) => {
				return { name: proj.name, totalSeconds: proj.totalSeconds };
			}),
	};
};

export const actions: Actions = {
	default: async ({ locals, request }) => {
		if (!locals.user) return fail(401, { error: 'Unauthorized' });

		const data = await request.formData();
		const title = (data.get('title') as string)?.trim();
		const description = (data.get('desc') as string | null)?.trim();
		const categoryValue = String(data.get('category') ?? 'WILDCARD').trim();
		const hackatimeProjects = data.getAll('hackatime_projects') as string[];

		if (!title) return fail(400, { error: 'Missing required fields' });
		if (!isProjectCategory(categoryValue)) return fail(400, { error: 'Invalid category' });

		const category: ProjectCategory = categoryValue;

		await db.insert(projects).values({
			userId: locals.user.id,
			title,
			description,
			category,
			hackatimeProjects,
		});

		redirect(303, '/projects');
	},
};
