/**
 * Synthetic flagged content for the moderation harness. Not shipped: nothing
 * imports this outside `src/dev/`, and `vite build` never sees that directory.
 *
 * 🔴 Every author id here is a made-up UUID. The queue renders
 * `author_id.slice(0, 8)` on screen, so a real one would be a production user id
 * in a committed file in a PUBLIC repo — and the bodies are invented for the
 * same reason a fixture never carries a real member's words.
 */
import type { AppealEvidence, ModQueueItem } from '../types/database'

/**
 * The one appeal in this fixture that is against a POST — the id its queue item
 * and MOCK_APPEAL_EVIDENCE below are BOTH keyed on, so they cannot drift apart.
 *
 * ⚠ Declared HERE and not beside the evidence map: a const used by the array
 *   below is in its temporal dead zone if it is declared after it, and the
 *   module throws at import.
 */
export const MOCK_POST_APPEAL_ID = 'ffffffff-6666-4666-8666-ffffffffffff'

export const MOCK_MOD_QUEUE: ModQueueItem[] = [
  {
    content_id: '11111111-1111-4111-8111-111111111111',
    item_type: 'flag',
    community_id: null,
    community_name: null,
    appeal_id: null,
    appellant_name: null,
    appeal_statement: null,
    reason_label: null,
    content_type: 'post',
    title: 'Everyone on the zoning board is a crook',
    body:
      'Same four names every single meeting and not one of them lives in the district. ' +
      'Somebody should do something about it before the vote on Tuesday.',
    author_id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
    post_created_at: '2026-12-21T17:04:00.000Z',
    flag_count: 4,
    flag_categories: ['harassment', 'other'],
    first_flagged_at: '2026-12-21T19:40:00.000Z',
    priority: 'high',
  },
  {
    content_id: '22222222-2222-4222-8222-222222222222',
    item_type: 'flag',
    community_id: '33333333-cccc-4ccc-8ccc-333333333333',
    community_name: 'Neighbourhood Association',
    appeal_id: null,
    appellant_name: null,
    appeal_statement: null,
    reason_label: null,
    content_type: 'reply',
    title: null,
    body: 'buy followers cheap — link in my profile, 24h delivery, no questions',
    author_id: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb',
    post_created_at: '2026-12-23T08:12:00.000Z',
    flag_count: 1,
    flag_categories: ['spam'],
    first_flagged_at: '2026-12-23T08:31:00.000Z',
    priority: 'normal',
  },
  {
    content_id: '33333333-3333-4333-8333-333333333333',
    item_type: 'flag',
    community_id: null,
    community_name: null,
    appeal_id: null,
    appellant_name: null,
    appeal_statement: null,
    reason_label: null,
    content_type: 'post',
    title: 'The bond measure already passed, they just have not told us',
    body:
      'A friend who works at the county says the result was decided weeks ago. ' +
      'No source, but it explains why the hearing was moved.',
    author_id: 'cccccccc-3333-4333-8333-cccccccccccc',
    post_created_at: '2026-12-24T22:55:00.000Z',
    flag_count: 2,
    flag_categories: ['misinformation'],
    first_flagged_at: '2026-12-25T11:02:00.000Z',
    priority: 'normal',
  },
  // 🔴 AN APPEAL, SO THE SECOND ITEM TYPE IS LOOKED AT RATHER THAN ASSUMED.
  //    §8.4 puts it in THIS queue beside a flag; a fixture set of flags only
  //    would have let the appeal arm ship unseen on a fresh clone, which is the
  //    whole reason the mod harness exists.
  //    ⚠ It carries NO body: the post was removed, and a moderator deciding an
  //      appeal reads the REASON and the appellant's case, then restores the post
  //      if they uphold it. Re-serving the removed words here would undo the
  //      removal for every moderator who opens the queue.
  {
    item_type: 'appeal',
    content_id: 'dddddddd-4444-4444-8444-dddddddddddd',
    content_type: 'user',
    title: null,
    body: '',
    author_id: 'dddddddd-4444-4444-8444-dddddddddddd',
    post_created_at: '2026-12-29T18:20:00.000Z',
    flag_count: 0,
    flag_categories: [],
    first_flagged_at: '2026-12-29T19:00:00.000Z',
    priority: 'normal',
    community_id: '33333333-cccc-4ccc-8ccc-333333333333',
    community_name: 'Neighbourhood Association',
    appeal_id: 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee',
    appellant_name: 'Tomas Reyes 6',
    appeal_statement:
      'I was quoting the message that was sent to me, not sending it. The screenshot is in the thread.',
    reason_label: 'Harassment',
  },
  // 🔴 THE SECOND APPEAL, AND IT IS AGAINST A POST. The item above is a MEMBER
  //    removal, where there is nothing to read and the evidence control must not
  //    render at all — so a fixture holding only that one can prove the control
  //    appears and never that it stays away. Both halves, or the harness is
  //    asserting half a rule.
  {
    item_type: 'appeal',
    content_id: 'aaaaaaaa-7777-4777-8777-aaaaaaaaaaaa',
    content_type: 'post',
    title: null,
    body: '',
    author_id: 'bbbbbbbb-8888-4888-8888-bbbbbbbbbbbb',
    post_created_at: '2026-12-28T11:05:00.000Z',
    flag_count: 0,
    flag_categories: [],
    first_flagged_at: '2026-12-29T20:30:00.000Z',
    priority: 'normal',
    community_id: '33333333-cccc-4ccc-8ccc-333333333333',
    community_name: 'Neighbourhood Association',
    appeal_id: MOCK_POST_APPEAL_ID,
    appellant_name: 'Priya Nandakumar 4',
    appeal_statement:
      'The post was a count of parking spaces. Calling it spam reads as a way to ' +
      'lose the numbers.',
    reason_label: 'Spam',
  },
]

/**
 * The id of the one appeal in this fixture that is against a POST, and the
 * evidence behind it.
 *
 * 🔴 A MAP KEYED BY APPEAL ID, not a single constant. A fixture that answers
 * whatever it is asked cannot show the harness a wrong answer — the deferred
 * minor from plan 3, where useModerationAction answers for any id at all.
 *
 * ⚠ The body is invented, like every other body in this file, and it is written
 *   to read as a borderline call rather than an obvious one: evidence a
 *   moderator has to think about is the only kind that tests whether they were
 *   given any.
 */
export const MOCK_APPEAL_EVIDENCE: Record<string, AppealEvidence> = {
  [MOCK_POST_APPEAL_ID]: {
    postId: 'aaaaaaaa-7777-4777-8777-aaaaaaaaaaaa',
    title: 'The parking survey results nobody asked for',
    body:
      'Three of us counted spaces on the same four streets for a fortnight and the ' +
      'committee minutes say the count was never done. I have the sheets. If that is ' +
      'spam then so is every other post here with a number in it.',
    createdAt: '2026-12-28T11:05:00.000Z',
  },
}
