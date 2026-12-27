import { useEffect, useRef, useState } from 'react';
import { WS_BASE_URL } from '../services/api';

/**
 * Native WebSocket hook with automatic reconnection, missed-event replay
 * via `?matchId=<id>&since=<seq>`, and duplicate sequence prevention.
 */
export function useLiveMatchSocket(matchId, initialSequence = 0, handlers = {}) {
  const [connectionState, setConnectionState] = useState('disconnected'); // disconnected | connecting | connected | reconnecting
  const [lastSequence, setLastSequence] = useState(initialSequence);
  const lastSeqRef = useRef(initialSequence);
  const seenSeqsRef = useRef(new Set());
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (initialSequence > lastSeqRef.current) {
      lastSeqRef.current = initialSequence;
      setLastSequence(initialSequence);
    }
  }, [initialSequence]);

  useEffect(() => {
    if (!matchId) return undefined;

    let ws = null;
    let reconnectTimer = null;
    let closedByUser = false;
    let attempt = 0;

    function connect(isReconnect = false) {
      if (closedByUser) return;
      setConnectionState(isReconnect ? 'reconnecting' : 'connecting');

      const since = lastSeqRef.current || 0;
      const url = `${WS_BASE_URL}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        attempt = 0;
        setConnectionState('connected');
      };

      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'ball.created') {
          const seq = Number(msg.payload?.sequenceNumber);
          if (Number.isFinite(seq)) {
            if (seenSeqsRef.current.has(seq)) return; // Duplicate prevented client-side too
            seenSeqsRef.current.add(seq);
            if (seq > lastSeqRef.current) {
              lastSeqRef.current = seq;
              setLastSequence(seq);
            }
          }
          handlersRef.current.onBall?.(msg.payload, Boolean(msg.replayed));
        } else if (msg.type === 'score.updated') {
          handlersRef.current.onScore?.(msg.payload);
        } else if (msg.type === 'commentary.generated') {
          handlersRef.current.onCommentary?.(msg.payload);
        } else if (msg.type === 'chat.created') {
          handlersRef.current.onChat?.(msg.payload);
        } else if (msg.type === 'chat.moderated') {
          handlersRef.current.onChatModerated?.(msg.payload);
        } else if (msg.type === 'prediction.scored') {
          handlersRef.current.onPredictionScored?.(msg.payload);
        } else if (msg.type === 'sequence.gap') {
          handlersRef.current.onSequenceGap?.(msg.payload);
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        attempt += 1;
        const delayMs = Math.min(1000 * Math.pow(2, attempt - 1), 15000);
        setConnectionState('reconnecting');
        reconnectTimer = setTimeout(() => connect(true), delayMs);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect(false);

    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [matchId]);

  return { connectionState, lastSequence };
}

