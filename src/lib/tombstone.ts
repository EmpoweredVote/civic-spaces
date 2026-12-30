/**
 * What a post's two removal columns mean on screen — Phase 20-02, plan 3 task 3.
 *
 * Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.4
 *
 * 🔴 THERE ARE THREE STATES, NOT TWO, AND THE THIRD IS THE ONE PRODUCTION IS
 * ALREADY FULL OF. `is_deleted` alone cannot tell an author withdrawing their own
 * words from an authority taking them down: `useDeletePost` sets exactly the bit
 * `mod_action`'s remove branch sets. A removal written by `community_remove_post`
 * sets `removed_by` and `reason_key` as well — and **nothing backfills the rows
 * that came before**, by decision (§8.4: "Posts already removed stay invisible.
 * They carry no reason and no actor, so a tombstone for them would render an
 * accusation with a blank subject").
 *
 * Measured on production 2026-12-30: 4 posts, 2 of them soft-deleted, 0 with a
 * remover. So on the day this ships, every soft-deleted post in the database is
 * the middle state and must render exactly what it rendered yesterday.
 * `check:write-access` 114 pins all three.
 *
 * ⛔ DO NOT ADD A FOURTH STATE FOR A REPLY. `community_remove_post` takes a post;
 * `replies` has no `removed_by` column at all, and `mod_action`'s reply branch
 * sets only `is_deleted`. A reply tombstone would be this same blank-subject bug
 * one table over. `ReplyCard` keeps its single deleted branch.
 */

import type { Post } from '../types/database'

/** Exactly what `PostCard` rendered for a soft-deleted post before tombstones existed. */
export const WITHDRAWN_SENTENCE = '[Post deleted]'

export type TombstoneState =
  /** Ordinary post. */
  | 'visible'
  /**
   * The author took it down — or an authority did, before 2026-12-30, leaving no
   * actor and no reason. One state for both because the data cannot tell them
   * apart, and inventing a distinction would be inventing an accusation.
   */
  | 'withdrawn'
  /** An authority took it down, and we know who and why. */
  | 'removed'

export function tombstoneState(post: Pick<Post, 'is_deleted' | 'removed_by'>): TombstoneState {
  if (!post.is_deleted) return 'visible'
  return post.removed_by ? 'removed' : 'withdrawn'
}

/**
 * The marker a member reads in place of a removed post.
 *
 * 🔑 BOTH HALVES WHERE THERE ARE TWO. The promise on the invitation card is
 * "Every removal is shown to members, with the reason", and
 * `posts_removal_is_whole` makes the database agree: `removed_by` and
 * `reason_key` are written together or not at all.
 *
 * 🔴 BUT THE DISPLAY HALVES CAN STILL GO MISSING, AND NEITHER MAY RENDER BLANK.
 * `remover_name` comes from a LEFT JOIN on `connected_profiles`, so it is NULL
 * for a moderator whose account was deleted — a row that exists today, not a
 * hypothetical — and `reason_label` is NULL if a reason row is ever hard-deleted
 * against §8.7's rule. Each half degrades to something TRUE rather than to
 * "Removed by  — ", which is the blank-subject accusation this whole module is
 * written against.
 */
export function tombstoneLine(
  removerName: string | null | undefined,
  reasonLabel: string | null | undefined,
): string {
  const who = removerName?.trim() || 'a moderator'
  const why = reasonLabel?.trim()
  return why ? `Removed by ${who} — ${why}` : `Removed by ${who}`
}
