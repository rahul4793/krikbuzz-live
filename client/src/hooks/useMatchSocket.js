import { useEffect, useRef, useState } from 'react';

export function useMatchSocket({
  matchId,
  initialSeq = 0,
  onBall,
  onCommentaryUpdate,
  onSnapshot,
  onChat,
  onLeaderboard,
  onInningsSummary
}) {
  const [status, setStatus] = useState('connecting');
  const lastSeqRef = useRef(initialSeq);
  const callbacksRef = useRef({
    onBall,
    onCommentaryUpdate,
    onSnapshot,
    onChat,
    onLeaderboard,
    onInningsSummary
  });

  callbacksRef.current = {
    onBall,
    onCommentaryUpdate,
    onSnapshot,
    onChat,
    onLeaderboard,
    onInningsSummary
  };

  useEffect(() => {
    lastSeqRef.current = Math.max(lastSeqRef.current, initialSeq);
  }, [initialSeq]);

  useEffect(() => {
    let ws = null;
    let closedByUser = false;
    let retryTimer = null;
    let attempt = 0;

    function connect() {
      if (closedByUser) return;
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const apiUrl = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
      const wsBase = (import.meta.env.VITE_WS_URL || '').replace(/\/$/, '')
        || (apiUrl ? apiUrl.replace(/^http/, 'ws') : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`);
      const url = `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        attempt = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'ball') {
          if (msg.seq > lastSeqRef.current) {
            lastSeqRef.current = msg.seq;
          }
          callbacksRef.current.onBall?.(msg);
        } else if (msg.type === 'commentary_update') {
          callbacksRef.current.onCommentaryUpdate?.(msg);
        } else if (msg.type === 'snapshot') {
          callbacksRef.current.onSnapshot?.(msg.snapshot);
        } else if (msg.type === 'chat') {
          callbacksRef.current.onChat?.(msg.message);
        } else if (msg.type === 'leaderboard') {
          callbacksRef.current.onLeaderboard?.(msg.leaderboard);
        } else if (msg.type === 'innings_summary') {
          callbacksRef.current.onInningsSummary?.(msg);
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        setStatus(navigator.onLine ? 'reconnecting' : 'offline');
        const delay = Math.min(1000 * 2 ** attempt, 8000);
        attempt += 1;
        retryTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    }

    const handleOnline = () => {
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        attempt = 0;
        connect();
      }
    };

    const handleOffline = () => {
      setStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      closedByUser = true;
      clearTimeout(retryTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      ws?.close();
    };
  }, [matchId]);

  return { status };
}
