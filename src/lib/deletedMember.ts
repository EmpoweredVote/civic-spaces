/**
 * The name shown for the author of a post or reply whose account was deleted.
 *
 * When an account is deleted, ev-accounts erases the member's civic-spaces profile row
 * (ev-accounts CA_0464, `id_vault.erase_civic_spaces_member`) but keeps their posts and
 * replies. So "no profile row for this author" means "deleted member". The public RPCs
 * return the same words (`20261204000000_deleted_member_author.sql`), and the privacy
 * page promises them.
 *
 * It contains a space, so it can never be a real member's public name (names are
 * 5–24 of A–Z, a–z, 0–9, _ and -). The old label, 'Unknown', could.
 */
export const DELETED_MEMBER_NAME = 'Deleted member'
