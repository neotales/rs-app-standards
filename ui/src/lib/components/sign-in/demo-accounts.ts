/**
 * Predefined fictional accounts for the local sign-in demo.
 *
 * These are invented names for a sample page: they carry no contact
 * details, no credentials, and no connection to any real person or
 * account. Picking one changes nothing outside the sign-in page — no
 * storage is written, no request is made, and the local profile,
 * workspace files, and route permissions are untouched. Each account
 * is pictured with an existing illustrated party portrait from the
 * shared avatar catalog (`party-*` entries only, all present in the
 * current 28-portrait catalog), resolved through `avatarById` so an
 * unknown portrait id can never render.
 */
import { avatarById, type AvatarPortrait } from '#lib/account/avatars.js';

/** One fictional account offered by the sign-in demo. */
export interface DemoAccount {
	/** Stable id used as the radio value on the sign-in page. */
	id: string;
	/** Invented display name for this fictional account. */
	name: string;
	/** Short line naming the fictional desk this account belongs to. */
	detail: string;
	/** Illustrated party portrait from the shared avatar catalog. */
	portrait: AvatarPortrait;
	/** Whether the simulated sign-in for this account can complete. */
	available: boolean;
}

interface DemoAccountDef {
	id: string;
	name: string;
	detail: string;
	portraitId: string;
	available: boolean;
}

const ACCOUNT_DEFS: readonly DemoAccountDef[] = [
	{
		id: 'mara-venn',
		name: 'Mara Venn',
		detail: 'Harbour desk · fictional account',
		portraitId: 'party-sky-pirate',
		available: true
	},
	{
		id: 'tomas-rell',
		name: 'Tomas Rell',
		detail: 'Workshop desk · fictional account',
		portraitId: 'party-warrior',
		available: true
	},
	{
		id: 'inca-pell',
		name: 'Inca Pell',
		detail: 'Reading desk · fictional account',
		portraitId: 'party-bard',
		available: true
	},
	{
		id: 'joss-merri',
		name: 'Joss Merri',
		detail: 'Archive desk · unavailable in this demo',
		portraitId: 'party-goblin',
		available: false
	}
];

/**
 * The fictional accounts offered on the sign-in page, in page order.
 * Entries whose portrait id is not in the shared catalog are dropped
 * rather than rendered without artwork.
 */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = ACCOUNT_DEFS.flatMap((def) => {
	const portrait = avatarById(def.portraitId);
	return portrait === undefined
		? []
		: [
				{
					id: def.id,
					name: def.name,
					detail: def.detail,
					portrait,
					available: def.available
				}
			];
});

/** Look up a fictional account by its page id, or undefined if unknown. */
export function demoAccountById(id: string): DemoAccount | undefined {
	return DEMO_ACCOUNTS.find((account) => account.id === id);
}
