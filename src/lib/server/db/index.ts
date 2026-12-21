import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from './schema';
import { POSTGRES_DATABASE_URL } from '$app/env/private';

let database: PostgresJsDatabase<typeof schema> | undefined;

function getDb() {
	if (!POSTGRES_DATABASE_URL) {
		throw new Error('POSTGRES_DATABASE_URL is required');
	}

	if (!database) {
		const client = postgres(POSTGRES_DATABASE_URL);
		database = drizzle(client, { schema });
	}

	return database;
}

export const db = new Proxy({} as ReturnType<typeof getDb>, {
	get(_target, property, receiver) {
		return Reflect.get(getDb(), property, receiver);
	},
});
