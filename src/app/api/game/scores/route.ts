import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from '@/lib/firebase-admin';
import { GAME_SCORES_COLLECTION } from '../../constants';
import { withActivityLog } from '@/app/api/_lib/withActivityLog';
import { readLimitedJson } from '@/app/api/_lib/limitedJson';
import { getOptionalUser } from '@/lib/auth-utils';
import { isGuestPlayerId, isHighScoreGameKey } from '@/lib/gameScoreKeys';
import { clientIpFrom, isRateLimited } from '@/lib/rateLimit';

// Whose scores a request may touch:
// - With a valid ID token (an account or an anonymous Firebase guest), only
//   the token's own uid; any playerId in the request is ignored.
// - Without one, only a guest id of the shape getLocalPlayerId generates,
//   which can never be a Firebase uid.
// We can't prevent leaderboard cheating without a server-authoritative game
// loop, but capping the score blocks the obvious abuse (NaN, Infinity, huge
// values).
const MAX_SCORE = 1_000_000_000;
const MAX_BODY_BYTES = 1_024;
const PUT_PER_IP = { limit: 120, windowMs: 60 * 1000 };

type PlayerResolution = { ok: true; playerId: string } | { ok: false; response: NextResponse };

async function resolvePlayer(request: NextRequest, requested: unknown): Promise<PlayerResolution> {
  const user = await getOptionalUser(request);
  if (user) return { ok: true, playerId: user.uid };

  if (request.headers.has('authorization')) {
    return { ok: false, response: NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 }) };
  }
  if (typeof requested !== 'string' || requested.length === 0) {
    return { ok: false, response: NextResponse.json({ error: 'Missing or invalid playerId' }, { status: 400 }) };
  }
  if (!isGuestPlayerId(requested)) {
    return { ok: false, response: NextResponse.json({ error: 'Sign in to use this player id' }, { status: 403 }) };
  }
  return { ok: true, playerId: requested };
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

function isFirebaseAdminUnavailable(error: unknown): boolean {
  const message = getErrorMessage(error);
  return (
    message.includes('Firebase projectId is required') ||
    message.includes('Initialization attempted during build phase') ||
    message.includes('Could not load the default credentials')
  );
}

/**
 * GET /api/game/scores?playerId=xxx
 * Get all high scores for a player (the token's uid when signed in)
 */
export const GET = withActivityLog('next_api.game.scores.GET', async (request: NextRequest) => {
  try {
    const player = await resolvePlayer(request, request.nextUrl.searchParams.get('playerId'));
    if (!player.ok) return player.response;
    const { playerId } = player;

    const db = getFirestore();
    const scoresPath = `${GAME_SCORES_COLLECTION}/${playerId}/scores`;
    const snapshot = await db.collection(scoresPath).get();

    const scores: Record<string, number> = {};
    snapshot.docs.forEach(doc => {
      const data = doc.data();
      scores[doc.id] = data.highScore || 0;
    });

    return NextResponse.json({ scores });
  } catch (error) {
    if (isFirebaseAdminUnavailable(error)) {
      console.warn('Game score storage unavailable; returning empty scores:', error);
      return NextResponse.json({ scores: {}, unavailable: true });
    }

    console.error('Error fetching game scores:', error);
    return NextResponse.json(
      { error: 'Failed to fetch game scores' },
      { status: 500 }
    );
  }
});

/**
 * PUT /api/game/scores
 * Update a high score for a specific game
 * Body: { playerId: string, gameKey: string, score: number }
 * playerId is ignored when the request carries a valid ID token.
 */
export const PUT = withActivityLog('next_api.game.scores.PUT', async (request: NextRequest) => {
  let requestedScore = 0;

  try {
    if (isRateLimited(`game-scores-put:${clientIpFrom(request)}`, PUT_PER_IP)) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    }

    const parsed = await readLimitedJson(request, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;
    const { gameKey, score } = parsed.value;

    const player = await resolvePlayer(request, parsed.value.playerId);
    if (!player.ok) return player.response;
    const { playerId } = player;

    if (!isHighScoreGameKey(gameKey)) {
      return NextResponse.json(
        { error: 'Missing or invalid gameKey' },
        { status: 400 }
      );
    }

    if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > MAX_SCORE) {
      return NextResponse.json(
        { error: 'Invalid score value' },
        { status: 400 }
      );
    }
    requestedScore = score;

    const db = getFirestore();
    const scoreDocPath = `${GAME_SCORES_COLLECTION}/${playerId}/scores/${gameKey}`;
    const docRef = db.doc(scoreDocPath);
    const doc = await docRef.get();

    let currentHighScore = 0;
    if (doc.exists) {
      currentHighScore = doc.data()?.highScore || 0;
    }

    const isNewHighScore = score > currentHighScore;

    if (isNewHighScore) {
      await docRef.set({
        gameKey,
        highScore: score,
        lastUpdated: new Date().toISOString(),
      });
    }

    return NextResponse.json({
      highScore: isNewHighScore ? score : currentHighScore,
      isNewHighScore,
    });
  } catch (error) {
    if (isFirebaseAdminUnavailable(error)) {
      console.warn('Game score storage unavailable; keeping score local only:', error);
      return NextResponse.json({
        highScore: requestedScore,
        isNewHighScore: false,
        unavailable: true,
      });
    }

    console.error('Error updating game score:', error);
    return NextResponse.json(
      { error: 'Failed to update game score' },
      { status: 500 }
    );
  }
});
