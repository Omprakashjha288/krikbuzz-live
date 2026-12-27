'use strict';

const WebSocket = require('ws');
const { constants } = require('@krikbuzz/shared');
const { createLiveFeedServer } = require('../../services/live-feed-service/src/app');

function collectMessages(ws, count, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const received = [];
    const timer = setTimeout(() => resolve(received), timeoutMs);
    ws.on('message', (data) => {
      received.push(JSON.parse(data.toString()));
      if (received.length >= count) {
        clearTimeout(timer);
        resolve(received);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('Live Feed WebSocket Replay & Ordering', () => {
  let liveFeed;
  let port;
  let persistedBalls;

  beforeEach(async () => {
    persistedBalls = [1, 2, 3, 4, 5].map((seq) => ({
      matchId: 'match-ws-1',
      sequenceNumber: seq,
      overNotation: `0.${seq}`,
      label: String(seq % 4),
    }));

    const ballStore = {
      async getHighWaterSequence() {
        return persistedBalls[persistedBalls.length - 1].sequenceNumber;
      },
      async getMissedBalls(_matchId, sinceSeq, highWater) {
        return persistedBalls.filter((b) => b.sequenceNumber > sinceSeq && b.sequenceNumber <= highWater);
      },
    };

    liveFeed = createLiveFeedServer({
      ballStore,
      mongoHealth: () => ({ status: 'up' }),
    });

    await new Promise((resolve) => {
      liveFeed.server.listen(0, () => {
        port = liveFeed.server.address().port;
        resolve();
      });
    });
  });

  afterEach(async () => {
    await liveFeed.close();
  });

  test('replays all missed events strictly in sequence order on reconnect', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=match-ws-1&since=2`);
    const msgs = await collectMessages(ws, 4, 2000); // connected + seq 3,4,5
    ws.close();

    expect(msgs[0].type).toBe('connected');
    expect(msgs[0].payload.highWaterSeq).toBe(5);

    const ballMsgs = msgs.filter((m) => m.type === constants.EVENT_TYPES.BALL_CREATED);
    expect(ballMsgs.map((m) => m.payload.sequenceNumber)).toEqual([3, 4, 5]);
    expect(ballMsgs.every((m) => m.replayed === true)).toBe(true);
  });

  test('broadcasts live balls, prevents duplicates, and detects sequence gaps', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=match-ws-1&since=5`);
    await collectMessages(ws, 1, 1000); // connected

    const pending = collectMessages(ws, 4, 1500);
    // Normal ball 6
    await liveFeed.publishBroadcast({
      type: constants.EVENT_TYPES.BALL_CREATED,
      payload: { matchId: 'match-ws-1', sequenceNumber: 6, label: '4' },
    });
    // Duplicate ball 6 (must be dropped)
    await liveFeed.publishBroadcast({
      type: constants.EVENT_TYPES.BALL_CREATED,
      payload: { matchId: 'match-ws-1', sequenceNumber: 6, label: '4' },
    });
    // Gap jump to ball 8 (must emit sequence.gap + ball 8)
    await liveFeed.publishBroadcast({
      type: constants.EVENT_TYPES.BALL_CREATED,
      payload: { matchId: 'match-ws-1', sequenceNumber: 8, label: '6' },
    });

    const msgs = await pending;
    ws.close();

    const ballSeqs = msgs
      .filter((m) => m.type === constants.EVENT_TYPES.BALL_CREATED)
      .map((m) => m.payload.sequenceNumber);
    expect(ballSeqs).toEqual([6, 8]); // No duplicate 6

    const gapEvt = msgs.find((m) => m.type === 'sequence.gap');
    expect(gapEvt).toBeTruthy();
    expect(gapEvt.payload.expectedSeq).toBe(7);
    expect(gapEvt.payload.receivedSeq).toBe(8);
  });
});

