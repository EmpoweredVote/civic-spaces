/**
 * Synthetic flagged content for the moderation harness. Not shipped: nothing
 * imports this outside `src/dev/`, and `vite build` never sees that directory.
 *
 * 🔴 Every author id here is a made-up UUID. The queue renders
 * `author_id.slice(0, 8)` on screen, so a real one would be a production user id
 * in a committed file in a PUBLIC repo — and the bodies are invented for the
 * same reason a fixture never carries a real member's words.
 */
import type { ModQueueItem } from '../types/database'

export const MOCK_MOD_QUEUE: ModQueueItem[] = [
  {
    content_id: '11111111-1111-4111-8111-111111111111',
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
]
