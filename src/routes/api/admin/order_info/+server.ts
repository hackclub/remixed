import { recordAuditLog } from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import { orders } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { decrypt } from '#lib/server/crypto.ts';

export const GET: RequestHandler = async ({ url, locals }) => {
	const orderId = Number(url.searchParams.get('id'));
	if (!orderId) return new Response('Provide an id', { status: 400 });

	const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
	if (!order) {
		return new Response('Order not found', { status: 404 });
	}

	await recordAuditLog(db, {
		actorUserId: locals.user!.id,
		category: 'ORDER_INFO',
		entityType: 'order',
		entityId: orderId,
		changeType: 'view_private_info',
	});

	const decryptedOrder = {
		...order,
		fullName: decrypt(order.fullName),
		email: decrypt(order.email),
		addressLine1: decrypt(order.addressLine1),
		addressLine2: order.addressLine2 ? decrypt(order.addressLine2) : null,
		city: decrypt(order.city),
		state: decrypt(order.state),
		country: decrypt(order.country),
		zipCode: decrypt(order.zipCode),
	};
	return new Response(JSON.stringify(decryptedOrder));
};
