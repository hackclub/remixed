import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { recordAuditLog } from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import {
	projects,
	shipReviews,
	shipSuggestions,
	ships,
	users,
	notesLedger,
} from '#lib/server/db/schema.ts';
import { eq, and, desc, sql, inArray } from 'drizzle-orm';
import { sendReviewDM, editReviewDM } from '#lib/server/slack/review_message.ts';
import {
	sendMessage,
	deleteMessage,
	findAndDeleteMessages,
} from '#lib/server/slack/send_message.ts';
import { createAirtableShipRecord, extractGithubUsername } from '#lib/server/airtable.ts';
import { decrypt } from '#lib/server/crypto.ts';
import { NOTES_PER_HOUR, MIN_NOTES_PER_HOUR, MAX_NOTES_PER_HOUR, formatHours } from '#lib';

const decryptOrNull = (val: string | null) => (val ? decrypt(val) : null);

export const load: PageServerLoad = async ({ params, locals }) => {
	const projectId = Number(params.id);

	const [projectInfo] = await db
		.select({
			project: projects,
			user: {
				id: users.id,
				username: users.username,
				slackId: users.slackId,
				avatarUrl: users.avatarUrl,
			},
		})
		.from(projects)
		.innerJoin(users, eq(projects.userId, users.id))
		.where(eq(projects.id, projectId));

	if (!projectInfo) {
		error(404, 'Project not found');
	}

	const projectShips = await db
		.select()
		.from(ships)
		.where(eq(ships.projectId, projectId))
		.orderBy(ships.submittedAt);

	const shipIds = projectShips.map((s) => s.id);
	const reviews =
		shipIds.length > 0
			? await db
					.select({
						review: shipReviews,
						reviewer: {
							id: users.id,
							username: users.username,
							avatarUrl: users.avatarUrl,
						},
					})
					.from(shipReviews)
					.innerJoin(users, eq(shipReviews.reviewerId, users.id))
					.where(inArray(shipReviews.shipId, shipIds))
					.orderBy(shipReviews.createdAt)
			: [];

	// Pending-HQ ships carry reviewer suggestions rather than materialized reviews.
	const suggestions =
		shipIds.length > 0
			? await db
					.select({
						suggestion: shipSuggestions,
						reviewer: {
							id: users.id,
							username: users.username,
							avatarUrl: users.avatarUrl,
						},
					})
					.from(shipSuggestions)
					.innerJoin(users, eq(shipSuggestions.reviewerId, users.id))
					.where(inArray(shipSuggestions.shipId, shipIds))
					.orderBy(shipSuggestions.createdAt)
			: [];

	const pendingShip = projectShips.find((s) => s.status === 'PENDING') ?? null;

	return {
		project: projectInfo.project,
		user: projectInfo.user,
		projectShips,
		reviews,
		suggestions,
		pendingShip,
		notesPerHour: NOTES_PER_HOUR,
		currentUserId: locals.user!.id,
		currentUserRoles: locals.user!.roles,
	};
};

export const actions: Actions = {
	approve: async ({ request, locals }) => {
		const data = await request.formData();
		const shipId = Number(data.get('shipId'));
		const adjustedHours = Number(data.get('adjustedHours'));
		const notesPerHour = Number(data.get('notesPerHour') ?? NOTES_PER_HOUR);
		const userComment = (data.get('userComment') as string).trim();
		const internalComment = (data.get('internalComment') as string).trim();

		if (
			!Number.isFinite(notesPerHour) ||
			notesPerHour < MIN_NOTES_PER_HOUR ||
			notesPerHour > MAX_NOTES_PER_HOUR
		) {
			return fail(400, {
				error: `Notes per hour must be between ${MIN_NOTES_PER_HOUR} and ${MAX_NOTES_PER_HOUR}`,
			});
		}

		if (!userComment || !internalComment) {
			return fail(400, { error: 'Both user and internal comments are required' });
		}

		const [shipInfo] = await db
			.select({ ship: ships, project: projects, user: users })
			.from(ships)
			.innerJoin(projects, eq(ships.projectId, projects.id))
			.innerJoin(users, eq(projects.userId, users.id))
			.where(eq(ships.id, shipId));

		if (!shipInfo || shipInfo.ship.status !== 'PENDING') {
			return fail(400, { error: 'Ship not available for approval' });
		}

		const maxHours = shipInfo.ship.seconds / 3600;
		if (adjustedHours <= 0 || adjustedHours > maxHours + 0.1) {
			return fail(400, { error: `Hours must be between 0 and ${maxHours.toFixed(1)}` });
		}

		// A reviewer approval is a suggestion to HQ, not a review event yet.
		await Promise.all([
			db.update(ships).set({ status: 'REVIEWER_APPROVED' }).where(eq(ships.id, shipId)),
			db.insert(shipSuggestions).values({
				shipId,
				reviewerId: locals.user!.id,
				userComment,
				internalComment,
				adjustedHours,
				notesPerHour,
			}),
			recordAuditLog(db, {
				actorUserId: locals.user!.id,
				category: 'SHIP_REVIEW',
				entityType: 'ship',
				entityId: shipId,
				changeType: 'reviewer_approve',
				data: {
					adjustedHours,
					notesPerHour,
					notesPayout: Math.ceil(adjustedHours * notesPerHour),
					userComment,
					internalComment,
				},
			}),
		]);
	},
	reject: async ({ locals, request }) => {
		const data = await request.formData();
		const userComment = (data.get('userComment') as string).trim();
		const internalComment = (data.get('internalComment') as string).trim();
		const shipId = Number(data.get('shipId'));

		if (!userComment || !internalComment) {
			return fail(400, { error: 'Both user and internal comments are required' });
		}

		const [shipInfo] = await db
			.select({ ship: ships, project: projects, user: users })
			.from(ships)
			.innerJoin(projects, eq(ships.projectId, projects.id))
			.innerJoin(users, eq(projects.userId, users.id))
			.where(eq(ships.id, shipId));

		if (!shipInfo || shipInfo.ship.status !== 'PENDING') {
			return fail(400, { error: 'Ship not available for rejection' });
		}

		const slackResult = await sendReviewDM(
			shipInfo.user.slackId,
			shipInfo.project.title,
			shipInfo.project.id,
			'rejected',
			userComment,
		);

		await Promise.all([
			db
				.update(ships)
				.set({ status: 'REJECTED', feedback: userComment })
				.where(eq(ships.id, shipId)),
			db.insert(shipReviews).values({
				shipId,
				reviewerId: locals.user!.id,
				type: 'REJECTION',
				userComment,
				internalComment,
				slackMessageTs: slackResult.ts ?? null,
				slackChannelId: slackResult.channel ?? null,
			}),
			recordAuditLog(db, {
				actorUserId: locals.user!.id,
				category: 'SHIP_REVIEW',
				entityType: 'ship',
				entityId: shipId,
				changeType: 'reject',
				data: { userComment, internalComment },
			}),
		]);
	},
	comment: async ({ request, locals }) => {
		const data = await request.formData();
		const shipId = Number(data.get('shipId'));
		const comment = (data.get('comment') as string).trim();
		const isInternal = data.get('isInternal') === 'on';

		if (!comment) {
			return fail(400, { error: 'Comment is required' });
		}

		const [shipInfo] = await db
			.select({ ship: ships, project: projects, user: users })
			.from(ships)
			.innerJoin(projects, eq(ships.projectId, projects.id))
			.innerJoin(users, eq(projects.userId, users.id))
			.where(eq(ships.id, shipId));

		if (!shipInfo) {
			return fail(404, { error: 'Ship not found' });
		}

		let slackTs: string | undefined;
		let slackChannel: string | undefined;

		if (!isInternal) {
			const slackResult = await sendReviewDM(
				shipInfo.user.slackId,
				shipInfo.project.title,
				shipInfo.project.id,
				'comment',
				comment,
			);
			slackTs = slackResult.ts;
			slackChannel = slackResult.channel;
		}

		await Promise.all([
			db.insert(shipReviews).values({
				shipId,
				reviewerId: locals.user!.id,
				type: 'COMMENT',
				userComment: isInternal ? null : comment,
				internalComment: isInternal ? comment : null,
				isInternal,
				slackMessageTs: slackTs ?? null,
				slackChannelId: slackChannel ?? null,
			}),
			recordAuditLog(db, {
				actorUserId: locals.user!.id,
				category: 'SHIP_REVIEW',
				entityType: 'ship',
				entityId: shipId,
				changeType: 'comment',
				data: { comment, isInternal },
			}),
		]);
	},
	editReview: async ({ request, locals }) => {
		const data = await request.formData();
		const reviewId = Number(data.get('reviewId'));
		const userComment = (data.get('userComment') as string | null)?.trim() ?? null;
		const internalComment = (data.get('internalComment') as string | null)?.trim() ?? null;
		const adjustedHoursRaw = data.get('adjustedHours');
		const adjustedHours = adjustedHoursRaw ? Number(adjustedHoursRaw) : undefined;

		const [reviewInfo] = await db
			.select({
				review: shipReviews,
				ship: ships,
				project: projects,
				user: users,
			})
			.from(shipReviews)
			.innerJoin(ships, eq(shipReviews.shipId, ships.id))
			.innerJoin(projects, eq(ships.projectId, projects.id))
			.innerJoin(users, eq(projects.userId, users.id))
			.where(eq(shipReviews.id, reviewId));

		if (!reviewInfo) {
			return fail(404, { error: 'Review not found' });
		}

		if (reviewInfo.review.reviewerId !== locals.user!.id) {
			return fail(403, { error: 'Can only edit your own reviews' });
		}

		if (adjustedHours !== undefined && reviewInfo.review.type === 'HQ_APPROVAL') {
			return fail(400, {
				error:
					'Final approved hours cannot be edited after HQ approval. Undo and re-approve to change payout.',
			});
		}

		if (adjustedHours !== undefined) {
			const maxHours = reviewInfo.ship.seconds / 3600;
			if (!Number.isFinite(adjustedHours) || adjustedHours <= 0 || adjustedHours > maxHours + 0.1) {
				return fail(400, { error: `Hours must be between 0 and ${maxHours.toFixed(1)}` });
			}
		}

		await db
			.update(shipReviews)
			.set({
				...(userComment !== null ? { userComment } : {}),
				...(internalComment !== null ? { internalComment } : {}),
				...(adjustedHours !== undefined ? { adjustedHours } : {}),
				updatedAt: new Date(),
			})
			.where(eq(shipReviews.id, reviewId));

		if (reviewInfo.review.slackMessageTs && reviewInfo.review.slackChannelId && userComment) {
			const type =
				reviewInfo.review.type === 'APPROVAL' || reviewInfo.review.type === 'HQ_APPROVAL'
					? 'approved'
					: reviewInfo.review.type === 'REJECTION' || reviewInfo.review.type === 'HQ_REJECTION'
						? 'rejected'
						: 'comment';
			await editReviewDM(
				reviewInfo.review.slackChannelId,
				reviewInfo.review.slackMessageTs,
				reviewInfo.project.title,
				reviewInfo.project.id,
				type,
				userComment,
			);
		}

		await recordAuditLog(db, {
			actorUserId: locals.user!.id,
			category: 'SHIP_REVIEW',
			entityType: 'review',
			entityId: reviewId,
			changeType: 'edit_review',
			data: { userComment, internalComment, adjustedHours },
		});
	},
	syncAirtable: async ({ request, locals }) => {
		const data = await request.formData();
		const shipId = Number(data.get('shipId'));

		if (!Number.isFinite(shipId) || shipId <= 0) {
			return fail(400, { error: 'Invalid ship id' });
		}

		const [shipInfo] = await db
			.select({ ship: ships, project: projects, user: users })
			.from(ships)
			.innerJoin(projects, eq(ships.projectId, projects.id))
			.innerJoin(users, eq(projects.userId, users.id))
			.where(eq(ships.id, shipId));

		if (!shipInfo || shipInfo.ship.status !== 'APPROVED') {
			return fail(400, { error: 'Ship not found or not approved' });
		}

		const [approvalRow] = await db
			.select({
				review: shipReviews,
				reviewer: { username: users.username },
			})
			.from(shipReviews)
			.innerJoin(users, eq(shipReviews.reviewerId, users.id))
			.where(and(eq(shipReviews.shipId, shipId), eq(shipReviews.type, 'APPROVAL')))
			.orderBy(desc(shipReviews.createdAt))
			.limit(1);

		const [hqApprovalRow] = await db
			.select({
				review: shipReviews,
				reviewer: { username: users.username },
			})
			.from(shipReviews)
			.innerJoin(users, eq(shipReviews.reviewerId, users.id))
			.where(and(eq(shipReviews.shipId, shipId), eq(shipReviews.type, 'HQ_APPROVAL')))
			.orderBy(desc(shipReviews.createdAt))
			.limit(1);

		const approval = approvalRow?.review;
		const adjustedHours =
			approval?.adjustedHours ??
			hqApprovalRow?.review.adjustedHours ??
			shipInfo.ship.seconds / 3600;

		const totalShipTime = formatHours(shipInfo.ship.seconds);
		const adjustedTime = `${Math.floor(adjustedHours)}h ${Math.round((adjustedHours % 1) * 60)}m`;
		const shipDate = shipInfo.ship.submittedAt.toISOString().slice(0, 10);
		const reviewDate = (approval?.createdAt ?? hqApprovalRow?.review.createdAt ?? new Date())
			.toISOString()
			.slice(0, 10);
		const hackatimeProjectsList = shipInfo.project.hackatimeProjects.join(', ') || 'None';
		const reviewerName = approvalRow?.reviewer.username ?? 'Unknown';
		const hqReviewerName = hqApprovalRow?.reviewer.username ?? 'Unknown';

		const enrichedJustification = [
			`This user tracked ${totalShipTime} on Hackatime. This was adjusted to ${adjustedTime} after review.`,
			'',
			approval?.internalComment ?? hqApprovalRow?.review.internalComment ?? '',
			'',
			`Project was submitted by ${shipInfo.user.username} on ${shipDate}`,
			`The Hackatime projects submitted were: ${hackatimeProjectsList} and included time from 2026-03-07 to ${shipDate}`,
			`Project was reviewed by ${reviewerName} on ${reviewDate}.`,
			`Project was HQ approved by ${hqReviewerName} on ${reviewDate}.`,
		].join('\n');

		await createAirtableShipRecord({
			codeUrl: shipInfo.project.githubUrl,
			playableUrl: shipInfo.project.demoUrl,
			firstName: shipInfo.user.firstName,
			lastName: shipInfo.user.lastName,
			email: shipInfo.user.email,
			screenshot: shipInfo.project.coverArt,
			description: shipInfo.project.description,
			githubUsername: extractGithubUsername(shipInfo.project.githubUrl),
			addressLine1: decryptOrNull(shipInfo.user.addressLine1),
			addressLine2: decryptOrNull(shipInfo.user.addressLine2),
			city: decryptOrNull(shipInfo.user.city),
			state: decryptOrNull(shipInfo.user.state),
			country: decryptOrNull(shipInfo.user.country),
			zipCode: decryptOrNull(shipInfo.user.zipCode),
			birthday: decryptOrNull(shipInfo.user.birthday),
			overrideHoursSpent: adjustedHours,
			overrideHoursJustification: enrichedJustification,
		});

		await recordAuditLog(db, {
			actorUserId: locals.user!.id,
			category: 'SHIP_REVIEW',
			entityType: 'ship',
			entityId: shipId,
			changeType: 'sync_airtable',
			data: { adjustedHours, source: 'admin_ship_detail' },
		});
	},
	reverseApproval: async ({ request, locals }) => {
		const data = await request.formData();
		const shipId = Number(data.get('shipId'));

		const [shipInfo] = await db
			.select({ ship: ships, project: projects, user: users })
			.from(ships)
			.innerJoin(projects, eq(ships.projectId, projects.id))
			.innerJoin(users, eq(projects.userId, users.id))
			.where(eq(ships.id, shipId));

		if (!shipInfo || shipInfo.ship.status !== 'APPROVED') {
			return fail(400, { error: 'Ship not found or not approved' });
		}

		const [hqApproval] = await db
			.select()
			.from(shipReviews)
			.where(and(eq(shipReviews.shipId, shipId), eq(shipReviews.type, 'HQ_APPROVAL')))
			.orderBy(desc(shipReviews.createdAt))
			.limit(1);

		if (!hqApproval) {
			return fail(400, { error: 'No HQ approval review found for this ship' });
		}

		const adjustedHours = hqApproval.adjustedHours ?? 0;
		const notesPerHour = hqApproval.notesPerHour ?? NOTES_PER_HOUR;
		const notesPayout = Math.ceil(adjustedHours * notesPerHour);

		// Reverting to the pending-HQ state means the ship must once again carry a
		// live suggestion rather than a materialized reviewer approval. Pull the
		// reviewer's APPROVAL back out into a suggestion (falling back to the HQ
		// approval's data for legacy ships that never had a separate APPROVAL).
		const [reviewerApproval] = await db
			.select()
			.from(shipReviews)
			.where(and(eq(shipReviews.shipId, shipId), eq(shipReviews.type, 'APPROVAL')))
			.orderBy(desc(shipReviews.createdAt))
			.limit(1);

		const { newBalance } = await db.transaction(async (tx) => {
			await tx.update(ships).set({ status: 'REVIEWER_APPROVED' }).where(eq(ships.id, shipId));

			await tx.delete(shipReviews).where(eq(shipReviews.id, hqApproval.id));

			const restored = reviewerApproval ?? hqApproval;
			await tx.insert(shipSuggestions).values({
				shipId,
				reviewerId: restored.reviewerId,
				userComment: restored.userComment,
				internalComment: restored.internalComment,
				adjustedHours: restored.adjustedHours,
				notesPerHour: restored.notesPerHour,
				...(reviewerApproval
					? { createdAt: reviewerApproval.createdAt, updatedAt: reviewerApproval.updatedAt }
					: {}),
			});

			if (reviewerApproval) {
				await tx.delete(shipReviews).where(eq(shipReviews.id, reviewerApproval.id));
			}

			await tx
				.update(projects)
				.set({ committedSeconds: sql`${projects.committedSeconds} - ${shipInfo.ship.seconds}` })
				.where(eq(projects.id, shipInfo.project.id));

			const [updatedUser] = await tx
				.update(users)
				.set({ notesBalance: sql`${users.notesBalance} - ${notesPayout}` })
				.where(eq(users.id, shipInfo.user.id))
				.returning({ notesBalance: users.notesBalance });

			await tx
				.delete(notesLedger)
				.where(
					and(
						eq(notesLedger.userId, shipInfo.user.id),
						eq(notesLedger.reason, 'ship_approved'),
						eq(notesLedger.refId, shipId),
					),
				);

			await recordAuditLog(tx, {
				actorUserId: locals.user!.id,
				category: 'SHIP_REVIEW',
				entityType: 'ship',
				entityId: shipId,
				changeType: 'reverse_hq_approve',
				data: { adjustedHours, notesPayout, source: 'admin_ship_detail' },
			});

			return { newBalance: updatedUser.notesBalance };
		});

		if (hqApproval.slackMessageTs && hqApproval.slackChannelId) {
			await deleteMessage(hqApproval.slackChannelId, hqApproval.slackMessageTs);
		} else {
			const projectLink = `projects/${shipInfo.project.id}|${shipInfo.project.title}`;
			await findAndDeleteMessages(shipInfo.user.slackId, [
				(text) => text.includes(projectLink) && text.includes('has been approved'),
				(text) => text.includes(`recieved *${notesPayout}* notes`),
			]);
		}

		await sendMessage(
			shipInfo.user.slackId,
			`*${notesPayout}* notes have been deducted from your balance due to a review reversal.\nYour new balance is *${newBalance}* notes.`,
		);
	},
};
