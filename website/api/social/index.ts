import crypto from 'crypto';
import { getCloudUser, jsonResponse, verifyCloudToken } from '../_lib/cloudStore.js';
import { ensureSchema, getSql } from '../_lib/db.js';
import { checkRateLimit, rateLimitedResponse } from '../_lib/rateLimit.js';
import {
  areUsersFriends,
  claimUserNickname,
  deleteEncryptedChatMessage,
  editEncryptedChatMessage,
  getChatPairTheme,
  getEncryptedChatMessages,
  getFriendLastReadAt,
  getPairCheerStreak,
  getSocialHubForUser,
  getSocialProfile,
  markChatRead,
  normalizeNickServer,
  orderedPair,
  publishSocialProfile,
  recordPairInteractionDay,
  registerUserE2eePublicKey,
  saveChatPairTheme,
  saveEncryptedChatMessage,
  saveUserPushToken,
  searchUsersByNickPg,
  sendPushNotificationToUser,
  toggleChatMessageReaction,
  unregisterUserPushToken,
} from '../_lib/socialStore.js';

function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }
  return null;
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return jsonResponse({ ok: true }, 200);
    }

    const token = extractBearerToken(request);
    const verified = verifyCloudToken(token);
    if (!verified) {
      return jsonResponse({ ok: false, error: 'UNAUTHORIZED' }, 401);
    }

    const userId = verified.userId;

    try {
      await ensureSchema();
      const sql = getSql();

      const caller = await getCloudUser(userId);
      if (!caller) {
        return jsonResponse({ ok: false, error: 'SESSION_INVALID' }, 401);
      }

      if (request.method === 'GET') {
        const url = new URL(request.url);
        const action = String(url.searchParams.get('action') || 'hub').trim();

        const getRl = await checkRateLimit({
          key: action === 'search' ? `social_search:${userId}` : `social_get:${userId}`,
          limit: action === 'search' ? 30 : 180,
          windowSeconds: 60,
        });
        if (!getRl.allowed) {
          return rateLimitedResponse(getRl.retryAfterSeconds);
        }

        if (action === 'hub') {
          const localDate = url.searchParams.get('localDate');
          const hub = await getSocialHubForUser(userId, localDate);
          return jsonResponse({ ok: true, hub });
        }

        if (action === 'search') {
          const q = String(url.searchParams.get('q') || '').trim();
          const results = await searchUsersByNickPg(q, userId);
          return jsonResponse({ ok: true, results });
        }

        if (action === 'messages') {
          const friendId = String(url.searchParams.get('friendId') || '').trim();
          if (!friendId) {
            return jsonResponse({ ok: false, error: 'MISSING_FRIEND_ID' }, 400);
          }
          const isFriend = await areUsersFriends(userId, friendId);
          if (!isFriend) {
            return jsonResponse({ ok: false, error: 'NOT_FRIENDS' }, 403);
          }
          const [messages, chatTheme, friendLastReadAt] = await Promise.all([
            getEncryptedChatMessages(userId, friendId),
            getChatPairTheme(userId, friendId),
            getFriendLastReadAt(userId, friendId),
          ]);
          const shouldMarkRead = url.searchParams.get('markRead') !== '0';
          if (shouldMarkRead) {
            await markChatRead(userId, friendId);
          }
          return jsonResponse({ ok: true, messages, theme: chatTheme, friendLastReadAt });
        }

        return jsonResponse({ ok: false, error: 'UNKNOWN_SOCIAL_ACTION' }, 400);
      }

      if (request.method !== 'POST') {
        return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      }

      const body: any = await request.json();
      const action = String(body?.action || '').trim();

      const isStrictAction = action === 'report_user' || action === 'claim_nickname';
      const rl = await checkRateLimit({
        key: isStrictAction ? `social_strict:${userId}:${action}` : `social_post:${userId}`,
        limit: isStrictAction ? 12 : 90,
        windowSeconds: isStrictAction ? 600 : 60,
      });
      if (!rl.allowed) {
        return rateLimitedResponse(rl.retryAfterSeconds);
      }

      if (action === 'register_e2ee_key') {
        const ok = await registerUserE2eePublicKey(userId, String(body?.publicKey || ''));
        if (!ok) {
          return jsonResponse({ ok: false, error: 'INVALID_PUBLIC_KEY' }, 400);
        }
        return jsonResponse({ ok: true });
      }

      if (action === 'register_push_token') {
        const pushToken = String(body?.token || '').trim();
        const platform = body?.platform === 'android' ? 'android' : 'ios';
        if (!pushToken) {
          return jsonResponse({ ok: false, error: 'MISSING_PUSH_TOKEN' }, 400);
        }
        await saveUserPushToken(userId, pushToken, platform);
        return jsonResponse({ ok: true });
      }

      if (action === 'unregister_push_token') {
        const pushToken = typeof body?.token === 'string' ? body.token.trim() : undefined;
        await unregisterUserPushToken(userId, pushToken);
        return jsonResponse({ ok: true });
      }

      if (action === 'claim_nickname') {
        // Never allow client to bypass the 30-day cooldown once a nickname has been established
        const enforceCooldownServer = Boolean(caller.nickname);
        const res = await claimUserNickname({
          userId,
          requestedNickname: String(body?.nickname || ''),
          displayName: body?.displayName ? String(body.displayName).trim() : undefined,
          enforceCooldown: enforceCooldownServer,
        });
        if (!res.ok) {
          return jsonResponse(res, res.status || 400);
        }
        return jsonResponse(res, 200);
      }

      if (action === 'publish_profile') {
        const profile = await publishSocialProfile({
          userId,
          snap: body?.profile || {},
        });
        return jsonResponse({ ok: true, profile });
      }

      if (action === 'send_request') {
        const targetNick = normalizeNickServer(String(body?.targetNickname || ''));
        let targetUserId = String(body?.targetUserId || '').trim();

        if (!targetUserId && targetNick) {
          const rows: any[] = await sql`
            SELECT user_id FROM users WHERE LOWER(nickname) = LOWER(${targetNick}) LIMIT 1
          `;
          if (!rows[0]) {
            return jsonResponse({ ok: false, error: 'USER_NOT_FOUND' }, 404);
          }
          targetUserId = String(rows[0].user_id);
        }

        if (!targetUserId || targetUserId === userId) {
          return jsonResponse({ ok: false, error: 'INVALID_TARGET' }, 400);
        }

        const targetUser = await getCloudUser(targetUserId);
        if (!targetUser) {
          return jsonResponse({ ok: false, error: 'USER_NOT_FOUND' }, 404);
        }

        if (await areUsersFriends(userId, targetUserId)) {
          return jsonResponse({ ok: false, error: 'ALREADY_FRIENDS' }, 409);
        }

        const blockCheck: any[] = await sql`
          SELECT 1 FROM blocked_users
          WHERE (blocker_id = ${userId} AND blocked_id = ${targetUserId})
             OR (blocker_id = ${targetUserId} AND blocked_id = ${userId})
          LIMIT 1
        `;
        if (blockCheck.length > 0) {
          return jsonResponse({ ok: false, error: 'USER_BLOCKED' }, 403);
        }

        // Check reverse request for instant mutual friendship
        const reverseRows: any[] = await sql`
          SELECT id FROM friend_requests
          WHERE from_user_id = ${targetUserId} AND to_user_id = ${userId}
          LIMIT 1
        `;
        if (reverseRows.length > 0) {
          const [ua, ub] = orderedPair(userId, targetUserId);
          await sql`
            DELETE FROM friend_requests
            WHERE (from_user_id = ${targetUserId} AND to_user_id = ${userId})
               OR (from_user_id = ${userId} AND to_user_id = ${targetUserId})
          `;
          await sql`
            INSERT INTO friendships (user_a, user_b) VALUES (${ua}, ${ub}) ON CONFLICT DO NOTHING
          `;
          return jsonResponse({ ok: true, matched: true });
        }

        const existingReq: any[] = await sql`
          SELECT id FROM friend_requests
          WHERE from_user_id = ${userId} AND to_user_id = ${targetUserId}
          LIMIT 1
        `;
        if (existingReq.length > 0) {
          return jsonResponse({ ok: false, error: 'ALREADY_REQUESTED' }, 409);
        }

        const reqId = `fr_${crypto.randomBytes(8).toString('hex')}`;
        await sql`
          INSERT INTO friend_requests (id, from_user_id, to_user_id, created_at)
          VALUES (${reqId}, ${userId}, ${targetUserId}, NOW())
        `;
        return jsonResponse({ ok: true, requestId: reqId });
      }

      if (action === 'respond_request') {
        const targetUserId = String(body?.targetUserId || '').trim();
        const decision = String(body?.decision || '').trim();
        if (!targetUserId) {
          return jsonResponse({ ok: false, error: 'MISSING_TARGET' }, 400);
        }

        if (decision === 'cancel') {
          await sql`
            DELETE FROM friend_requests
            WHERE from_user_id = ${userId} AND to_user_id = ${targetUserId}
          `;
          return jsonResponse({ ok: true });
        }

        if (decision === 'accept') {
          const blockCheck: any[] = await sql`
            SELECT 1 FROM blocked_users
            WHERE (blocker_id = ${userId} AND blocked_id = ${targetUserId})
               OR (blocker_id = ${targetUserId} AND blocked_id = ${userId})
            LIMIT 1
          `;
          if (blockCheck.length > 0) {
            return jsonResponse({ ok: false, error: 'USER_BLOCKED' }, 403);
          }

          const deleted: any[] = await sql`
            DELETE FROM friend_requests
            WHERE from_user_id = ${targetUserId} AND to_user_id = ${userId}
            RETURNING id
          `;
          if (deleted.length === 0) {
            return jsonResponse({ ok: false, error: 'REQUEST_NOT_FOUND' }, 404);
          }

          const [ua, ub] = orderedPair(userId, targetUserId);
          await sql`
            INSERT INTO friendships (user_a, user_b) VALUES (${ua}, ${ub}) ON CONFLICT DO NOTHING
          `;
          return jsonResponse({ ok: true, accepted: true });
        }

        await sql`
          DELETE FROM friend_requests
          WHERE from_user_id = ${targetUserId} AND to_user_id = ${userId}
        `;
        return jsonResponse({ ok: true, accepted: false });
      }

      if (action === 'remove_friend') {
        const targetUserId = String(body?.targetUserId || '').trim();
        if (!targetUserId) {
          return jsonResponse({ ok: false, error: 'MISSING_TARGET' }, 400);
        }
        const [ua, ub] = orderedPair(userId, targetUserId);
        await sql`DELETE FROM friendships WHERE user_a = ${ua} AND user_b = ${ub}`;
        return jsonResponse({ ok: true });
      }

      if (action === 'block_user') {
        const targetUserId = String(body?.targetUserId || '').trim();
        if (!targetUserId || targetUserId === userId) {
          return jsonResponse({ ok: false, error: 'INVALID_TARGET' }, 400);
        }
        const [ua, ub] = orderedPair(userId, targetUserId);
        await Promise.all([
          sql`
            INSERT INTO blocked_users (blocker_id, blocked_id, created_at)
            VALUES (${userId}, ${targetUserId}, NOW())
            ON CONFLICT DO NOTHING
          `,
          sql`DELETE FROM friendships WHERE user_a = ${ua} AND user_b = ${ub}`,
          sql`
            DELETE FROM friend_requests
            WHERE (from_user_id = ${userId} AND to_user_id = ${targetUserId})
               OR (from_user_id = ${targetUserId} AND to_user_id = ${userId})
          `,
        ]);
        return jsonResponse({ ok: true, blockedUserId: targetUserId });
      }

      if (action === 'unblock_user') {
        const targetUserId = String(body?.targetUserId || '').trim();
        if (!targetUserId) {
          return jsonResponse({ ok: false, error: 'INVALID_TARGET' }, 400);
        }
        await sql`
          DELETE FROM blocked_users
          WHERE blocker_id = ${userId} AND blocked_id = ${targetUserId}
        `;
        return jsonResponse({ ok: true });
      }

      if (action === 'report_user') {
        const targetUserId = String(body?.targetUserId || '').trim();
        const reason = String(body?.reason || 'inappropriate').trim().slice(0, 80);
        const details = String(body?.details || '').trim().slice(0, 500);
        if (!targetUserId || targetUserId === userId) {
          return jsonResponse({ ok: false, error: 'INVALID_TARGET' }, 400);
        }
        const reportId = `rep_${crypto.randomBytes(8).toString('hex')}`;
        await sql`
          INSERT INTO abuse_reports (id, reporter_id, target_user_id, reason, details, created_at)
          VALUES (${reportId}, ${userId}, ${targetUserId}, ${reason}, ${details || null}, NOW())
        `;
        return jsonResponse({ ok: true, reportId });
      }

        if (action === 'send_cheer') {
        const targetUserId = String(body?.targetUserId || '').trim();
        const activityId = body?.activityId ? String(body.activityId) : null;
        const count = Math.max(1, Math.min(200, Math.round(Number(body?.count || 1) || 1)));
        const rawLocalDate = typeof body?.localDate === 'string' ? body.localDate.trim() : '';
        const cheerDayKey = /^\d{4}-\d{2}-\d{2}$/.test(rawLocalDate)
          ? rawLocalDate
          : new Date().toISOString().slice(0, 10);
        if (!targetUserId) {
          return jsonResponse({ ok: false, error: 'MISSING_TARGET' }, 400);
        }
        if (targetUserId !== userId && !(await areUsersFriends(userId, targetUserId))) {
          return jsonResponse({ ok: false, error: 'NOT_FRIENDS' }, 403);
        }

        if (activityId) {
          const rows: any[] = await sql`
            SELECT user_id, cheered_by, cheers_count FROM social_activities WHERE id = ${activityId} LIMIT 1
          `;
          if (rows[0]) {
            const recipientId = String(rows[0].user_id || '');
            if (!recipientId || (recipientId !== userId && !(await areUsersFriends(userId, recipientId)))) {
              return jsonResponse({ ok: false, error: 'NOT_FRIENDS' }, 403);
            }
            const set = new Set<string>(Array.isArray(rows[0].cheered_by) ? rows[0].cheered_by : []);
            set.add(userId);
            const next = Array.from(set);
            const updatedRows: any[] = await sql`
              UPDATE social_activities
              SET cheered_by = ${JSON.stringify(next)}::jsonb,
                  cheers_count = GREATEST(cheers_count, ${next.length - 1}) + ${count}
              WHERE id = ${activityId}
              RETURNING cheers_count
            `;
            const nextCount = Number(updatedRows[0]?.cheers_count || count);
            let cheerStreakDays = 0;
            let cheeredTodayWithMe = false;
            if (recipientId !== userId) {
              const burstId = `cb_${crypto.randomBytes(8).toString('hex')}`;
              await Promise.all([
                sql`
                  INSERT INTO cheer_bursts (id, from_user_id, to_user_id, activity_id, burst_count, day_key)
                  VALUES (${burstId}, ${userId}, ${recipientId}, ${activityId}, ${count}, ${cheerDayKey})
                `,
                recordPairInteractionDay(userId, recipientId, cheerDayKey),
              ]);
              const st = await getPairCheerStreak(userId, recipientId, cheerDayKey);
              cheerStreakDays = st.streakDays;
              cheeredTodayWithMe = st.cheeredToday;
            }
            return jsonResponse({ ok: true, cheersCount: nextCount, cheerStreakDays, cheeredTodayWithMe });
          }
        }

        const profRows: any[] = await sql`
          SELECT cheered_by, cheers_count FROM athlete_profiles WHERE user_id = ${targetUserId} LIMIT 1
        `;
        if (!profRows[0]) {
          return jsonResponse({ ok: false, error: 'USER_NOT_FOUND' }, 404);
        }
        const cheeredSet = new Set<string>(
          Array.isArray(profRows[0].cheered_by) ? profRows[0].cheered_by : []
        );
        cheeredSet.add(userId);
        const updatedProfRows: any[] = await sql`
          UPDATE athlete_profiles
          SET cheered_by = ${JSON.stringify(Array.from(cheeredSet))}::jsonb,
              cheers_count = cheers_count + ${count}
          WHERE user_id = ${targetUserId}
          RETURNING cheers_count
        `;
        const nextCheers = Number(updatedProfRows[0]?.cheers_count || count);
        let cheerStreakDays = 0;
        let cheeredTodayWithMe = false;
        if (targetUserId !== userId) {
          const burstId = `cb_${crypto.randomBytes(8).toString('hex')}`;
          await Promise.all([
            sql`
              INSERT INTO cheer_bursts (id, from_user_id, to_user_id, activity_id, burst_count, day_key)
              VALUES (${burstId}, ${userId}, ${targetUserId}, ${null}, ${count}, ${cheerDayKey})
            `,
            recordPairInteractionDay(userId, targetUserId, cheerDayKey),
          ]);
          const st = await getPairCheerStreak(userId, targetUserId, cheerDayKey);
          cheerStreakDays = st.streakDays;
          cheeredTodayWithMe = st.cheeredToday;
        }
        return jsonResponse({ ok: true, cheersCount: nextCheers, cheerStreakDays, cheeredTodayWithMe });
      }

      if (action === 'send_message') {
        const friendId = String(body?.friendId || '').trim();
        const ciphertext = String(body?.ciphertext || '').trim();
        const nonce = String(body?.nonce || '').trim();
        const senderPublicKey = String(body?.senderPublicKey || '').trim();
        const recipientPublicKey = String(body?.recipientPublicKey || '').trim();
        const alg = String(body?.alg || 'x25519-xsalsa20-poly1305').trim();
        const rawLocalDate = typeof body?.localDate === 'string' ? body.localDate.trim() : '';

        if (!friendId || !ciphertext || !nonce || !senderPublicKey || !recipientPublicKey) {
          return jsonResponse({ ok: false, error: 'INVALID_ENCRYPTED_PAYLOAD' }, 400);
        }
        if (ciphertext.length > 2_500_000) {
          return jsonResponse({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, 413);
        }

        if (!(await areUsersFriends(userId, friendId))) {
          return jsonResponse({ ok: false, error: 'NOT_FRIENDS' }, 403);
        }

        const message = await saveEncryptedChatMessage({
          senderId: userId,
          recipientId: friendId,
          ciphertext,
          nonce,
          senderPublicKey,
          recipientPublicKey,
          alg,
        });

        const silent = Boolean(body?.silent);
        if (!silent) {
          await recordPairInteractionDay(userId, friendId, rawLocalDate).catch(() => {});
          const sender = await getCloudUser(userId).catch(() => null);
          const senderTitle =
            sender?.displayName || (sender?.nickname ? `@${sender.nickname}` : 'Iron Routine');
          await sendPushNotificationToUser({
            recipientUserId: friendId,
            title: senderTitle,
            subtitle: sender?.nickname ? `@${sender.nickname}` : undefined,
            body: 'Nowa zaszyfrowana wiadomość 💬',
            data: {
              type: 'chat_message',
              friendId: userId,
              messageId: message.id,
            },
          });
        }

        return jsonResponse({ ok: true, message });
      }

      if (action === 'edit_message') {
        const friendId = String(body?.friendId || '').trim();
        const messageId = String(body?.messageId || '').trim();
        const ciphertext = String(body?.ciphertext || '').trim();
        const nonce = String(body?.nonce || '').trim();
        const senderPublicKey = String(body?.senderPublicKey || '').trim();
        const recipientPublicKey = String(body?.recipientPublicKey || '').trim();
        const alg = String(body?.alg || 'x25519-xsalsa20-poly1305').trim();

        if (!friendId || !messageId || !ciphertext || !nonce || !senderPublicKey || !recipientPublicKey) {
          return jsonResponse({ ok: false, error: 'INVALID_EDIT_PAYLOAD' }, 400);
        }
        if (ciphertext.length > 2_500_000) {
          return jsonResponse({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, 413);
        }
        if (!(await areUsersFriends(userId, friendId))) {
          return jsonResponse({ ok: false, error: 'NOT_FRIENDS' }, 403);
        }
        const message = await editEncryptedChatMessage({
          userId,
          friendId,
          messageId,
          ciphertext,
          nonce,
          senderPublicKey,
          recipientPublicKey,
          alg,
        });
        if (!message) {
          return jsonResponse({ ok: false, error: 'MESSAGE_NOT_FOUND_OR_FORBIDDEN' }, 403);
        }
        return jsonResponse({ ok: true, message });
      }

      if (action === 'react_message') {
        const friendId = String(body?.friendId || '').trim();
        const messageId = String(body?.messageId || '').trim();
        const emoji = String(body?.emoji || '').trim().slice(0, 8);
        const rawLocalDate = typeof body?.localDate === 'string' ? body.localDate.trim() : '';
        if (!friendId || !messageId || !emoji) {
          return jsonResponse({ ok: false, error: 'INVALID_REACTION' }, 400);
        }
        if (!(await areUsersFriends(userId, friendId))) {
          return jsonResponse({ ok: false, error: 'NOT_FRIENDS' }, 403);
        }
        const message = await toggleChatMessageReaction(userId, friendId, messageId, emoji);
        if (!message) {
          return jsonResponse({ ok: false, error: 'MESSAGE_NOT_FOUND' }, 404);
        }
        await recordPairInteractionDay(userId, friendId, rawLocalDate).catch(() => {});
        return jsonResponse({ ok: true, message });
      }

      if (action === 'delete_message') {
        const friendId = String(body?.friendId || '').trim();
        const messageId = String(body?.messageId || '').trim();
        if (!friendId || !messageId) {
          return jsonResponse({ ok: false, error: 'INVALID_DELETE_PARAMS' }, 400);
        }
        const deleted = await deleteEncryptedChatMessage(userId, friendId, messageId);
        if (!deleted) {
          return jsonResponse({ ok: false, error: 'MESSAGE_NOT_FOUND' }, 404);
        }
        return jsonResponse({ ok: true, messageId });
      }

      if (action === 'set_chat_theme') {
        const friendId = String(body?.friendId || '').trim();
        if (!friendId || !(await areUsersFriends(userId, friendId))) {
          return jsonResponse({ ok: false, error: 'NOT_FRIENDS' }, 403);
        }
        const customUri = body?.customUri ? String(body.customUri) : null;
        if (customUri && customUri.length > 500_000) {
          return jsonResponse({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, 413);
        }
        const saved = await saveChatPairTheme(userId, friendId, {
          themeId: String(body?.themeId || 'monochrome').slice(0, 32),
          wallpaperId: String(body?.wallpaperId || 'none').slice(0, 32),
          customUri,
          bubbleStyle: body?.bubbleStyle,
          dimOpacity: typeof body?.dimOpacity === 'number' ? body.dimOpacity : undefined,
          blurCustom: typeof body?.blurCustom === 'boolean' ? body.blurCustom : undefined,
        });
        return jsonResponse({ ok: true, theme: saved });
      }

      if (action === 'create_invite_token') {
        const kind = body?.kind === 'link' ? 'link' : 'qr';
        const code = crypto.randomBytes(9).toString('base64url').slice(0, 12);
        const maxUses = 5;
        const dbTtlSec = kind === 'qr' ? 35 : 24 * 60 * 60;
        const uiTtlSec = kind === 'qr' ? 30 : 24 * 60 * 60;
        const expiresAt = new Date(Date.now() + dbTtlSec * 1000).toISOString();

        // Purge expired tokens created earlier by this user so table stays compact
        await sql`
          DELETE FROM friend_invite_tokens
          WHERE inviter_user_id = ${userId} AND expires_at < NOW()
        `;
        await sql`
          INSERT INTO friend_invite_tokens (code, inviter_user_id, kind, max_uses, uses_count, expires_at, created_at)
          VALUES (${code}, ${userId}, ${kind}, ${maxUses}, 0, ${expiresAt}::timestamptz, NOW())
        `;
        const inviter = await getCloudUser(userId).catch(() => null);
        const nickPart = inviter?.nickname ? `&nick=${encodeURIComponent(inviter.nickname)}` : '';
        const url = `https://iron-routine-app.vercel.app/invite?c=${encodeURIComponent(code)}${nickPart}`;
        return jsonResponse({
          ok: true,
          code,
          kind,
          expiresAt,
          ttlSeconds: uiTtlSec,
          maxUses,
          usesCount: 0,
          url,
        });
      }

      if (action === 'redeem_invite_token') {
        const code = String(body?.code || '').trim();
        if (!code || code.length < 6) {
          return jsonResponse({ ok: false, error: 'INVITE_EXPIRED' }, 410);
        }

        const tokenRows: any[] = await sql`
          SELECT * FROM friend_invite_tokens WHERE code = ${code} LIMIT 1
        `;
        const tok = tokenRows[0];
        if (!tok) {
          return jsonResponse({ ok: false, error: 'INVITE_EXPIRED' }, 410);
        }
        const inviterId = String(tok.inviter_user_id);
        if (inviterId === userId) {
          return jsonResponse({ ok: false, error: 'SELF_INVITE' }, 400);
        }

        const blockCheck: any[] = await sql`
          SELECT 1 FROM blocked_users
          WHERE (blocker_id = ${userId} AND blocked_id = ${inviterId})
             OR (blocker_id = ${inviterId} AND blocked_id = ${userId})
          LIMIT 1
        `;
        if (blockCheck.length > 0) {
          return jsonResponse({ ok: false, error: 'USER_BLOCKED' }, 403);
        }

        if (await areUsersFriends(userId, inviterId)) {
          const friendProfile = await getSocialProfile(inviterId, userId);
          return jsonResponse({ ok: true, alreadyFriends: true, accepted: true, friend: friendProfile });
        }

        const updatedRows: any[] = await sql`
          UPDATE friend_invite_tokens
          SET uses_count = uses_count + 1
          WHERE code = ${code}
            AND uses_count < max_uses
            AND expires_at > NOW()
          RETURNING *
        `;
        if (updatedRows.length === 0) {
          return jsonResponse({ ok: false, error: 'INVITE_EXPIRED' }, 410);
        }

        const [ua, ub] = orderedPair(userId, inviterId);
        await Promise.all([
          sql`
            DELETE FROM friend_requests
            WHERE (from_user_id = ${userId} AND to_user_id = ${inviterId})
               OR (from_user_id = ${inviterId} AND to_user_id = ${userId})
          `,
          sql`
            INSERT INTO friendships (user_a, user_b) VALUES (${ua}, ${ub}) ON CONFLICT DO NOTHING
          `,
          recordPairInteractionDay(userId, inviterId),
        ]);

        const [friendProfile, myUser] = await Promise.all([
          getSocialProfile(inviterId, userId),
          getCloudUser(userId).catch(() => null),
        ]);

        if (myUser) {
          await sendPushNotificationToUser({
            recipientUserId: inviterId,
            title: myUser.displayName || 'Iron Routine',
            subtitle: myUser.nickname ? `@${myUser.nickname}` : undefined,
            body: 'Dołączył(a) do Twoich znajomych z zaproszenia! 🤝',
            data: { type: 'friend_accepted', friendId: userId },
          }).catch(() => {});
        }

        return jsonResponse({ ok: true, accepted: true, friend: friendProfile });
      }

      if (action === 'mark_read') {
        const friendId = String(body?.friendId || '').trim();
        if (friendId) {
          await markChatRead(userId, friendId);
        }
        return jsonResponse({ ok: true });
      }

      return jsonResponse({ ok: false, error: 'UNKNOWN_SOCIAL_ACTION' }, 400);
    } catch (error) {
      console.error('Social API error:', error);
      return jsonResponse({ ok: false, error: 'SOCIAL_SERVER_ERROR' }, 500);
    }
  },
};
