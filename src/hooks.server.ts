import { db } from '$lib/server/db';
import { users } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { error, redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit';
import { signSession } from '$lib/server/crypto';
import type { RoleEnumPub } from '$lib';

const PROTECTED: { [key in RoleEnumPub]: string[] } = {
	USER: ['/projects', '/api/me', '/api/ship', '/api/project_time'],
	STAFF: [],
	REVIEWER: ['/admin/ships', '/admin/review'],
	ORGANIZER: [
		'/admin/users',
		'/admin/shop',
		'/admin/orders',
		'/admin/projects',
		'/admin/audit',
		'/admin/mcp',
		'/admin/export',
		'/api/admin/order_info',
	],
	HQ: ['/admin/hq', '/admin/ships'],
};

const HACKATIME_REQUIRED = ['/projects', '/api/hackatime', '/api/project_time', '/api/ship'];

// Remixed has ended, so the site is read-only. We still accept writes on the admin panel
// (which is already gated by roles above) and on the MCP and Sidekick APIs (which have their
// own token auth), so that organizers and HQ can close out whatever is left.
const WRITABLE_AFTER_END = ['/admin', '/api/mcp', '/api/sidekick'];

const READ_ONLY_METHODS = ['GET', 'HEAD', 'OPTIONS'];

export const handle: Handle = async ({ event, resolve }) => {
	const sessionToken = event.cookies.get('session_token');
	const userId = sessionToken ? verifySessionToken(sessionToken) : null;

	if (userId) {
		const user = await db.query.users.findFirst({ where: eq(users.id, Number(userId)) });
		if (!user) throw redirect(303, '/');
		event.locals.user = user;
	} else {
		event.locals.user = null;
	}

	if (HACKATIME_REQUIRED.some((p) => event.url.pathname.startsWith(p))) {
		if (!event.locals.user) {
			throw redirect(303, '/');
		}

		if (!event.locals.user.accessToken) {
			throw redirect(303, '/auth/hackatime');
		}
	}

	const matchedRoles: RoleEnumPub[] = [];
	for (const role in PROTECTED) {
		if (PROTECTED[role as RoleEnumPub].some((p) => event.url.pathname.startsWith(p))) {
			matchedRoles.push(role as RoleEnumPub);
		}
	}
	if (matchedRoles.length > 0) {
		if (!matchedRoles.some((role) => event.locals.user?.roles.includes(role))) {
			throw redirect(303, '/');
		}
	}

	const isWrite = !READ_ONLY_METHODS.includes(event.request.method);
	const isWritable = WRITABLE_AFTER_END.some((p) => event.url.pathname.startsWith(p));
	if (isWrite && !isWritable)
		error(403, 'Remixed has ended, so projects, ships and orders can no longer be changed.');

	return resolve(event);
};

function verifySessionToken(token: string): number | null {
	const [userId, signature] = token.split('.');
	if (!userId || !signature) return null;

	const expectedSignature = signSession(userId);
	if (signature != expectedSignature) return null;

	return Number(userId);
}
