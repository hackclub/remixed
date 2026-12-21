import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

import {
	S3_ENDPOINT,
	S3_ACCESS_KEY_ID,
	S3_SECRET_ACCESS_KEY,
	S3_BUCKET,
	S3_PUBLIC_URL,
} from '$app/env/private';

function getClient(): S3Client {
	if (!S3_ENDPOINT || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
		throw new Error('S3 environment variables are not configured');
	}
	return new S3Client({
		region: 'auto',
		endpoint: S3_ENDPOINT,
		credentials: {
			accessKeyId: S3_ACCESS_KEY_ID,
			secretAccessKey: S3_SECRET_ACCESS_KEY,
		},
	});
}

export async function uploadToS3(
	key: string,
	body: Uint8Array,
	contentType: string,
): Promise<void> {
	const client = getClient();

	await client.send(
		new PutObjectCommand({
			Bucket: S3_BUCKET,
			Key: key,
			Body: body,
			ContentType: contentType,
		}),
	);
}

export function getPublicUrl(key: string): string {
	return `${S3_PUBLIC_URL}/${key}`;
}
