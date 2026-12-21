import { db } from '#lib/server/db/index.ts';
import { shopItems } from '#lib/server/db/schema.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const items = await db.select().from(shopItems).orderBy(shopItems.id);
	return new Response(JSON.stringify(items));
};
