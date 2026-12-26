import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  ClipboardList,
  LogIn,
  LogOut,
  MessageSquare,
  Sparkles,
  Trophy
} from 'lucide-react';
import {
  apiRequest,
  getStoredAuth,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
  setStoredAuth
} from './utils/api.js';
import { useMatchSocket } from './hooks/useMatchSocket.js';
import { ScoreboardHeader } from './components/ScoreboardHeader.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { PredictionPanel } from './components/PredictionPanel.jsx';
import { FanChat } from './components/FanChat.jsx';
import { AskMatch } from './components/AskMatch.jsx';
import { ScorecardTab } from './components/ScorecardTab.jsx';
import { AuthModal } from './components/AuthModal.jsx';

const MATCH_ID = 'demo';

export default function App() {
  const [{ token, user }, setAuth] = useState(() => getStoredAuth());
  const [snapshot, setSnapshot] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [userPredictions, setUserPredictions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [offlineMode, setOfflineMode] = useState(false);
  const [mobileTab, setMobileTab] = useState('feed');
  const [leftTab, setLeftTab] = useState('feed');
  const [rightTab, setRightTab] = useState('predict');
  const [showAuth, setShowAuth] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [wicketAlerts, setWicketAlerts] = useState(false);
  const wicketAlertsRef = useRef(wicketAlerts);
  wicketAlertsRef.current = wicketAlerts;

  const refreshPredictions = useCallback(async (activeToken) => {
    if (!activeToken) {
      setUserPredictions([]);
      return;
    }
    try {
      const res = await apiRequest(`/api/matches/${MATCH_ID}/predictions`, { token: activeToken });
      setUserPredictions(res.predictions || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadInitial() {
      setLoading(true);
      try {
        const [snap, ballsRes, lbRes, chatRes] = await Promise.all([
          apiRequest(`/api/matches/${MATCH_ID}`),
          apiRequest(`/api/matches/${MATCH_ID}/balls?since=0`),
          apiRequest(`/api/matches/${MATCH_ID}/leaderboard`),
          apiRequest(`/api/matches/${MATCH_ID}/chat`)
        ]);
        if (cancelled) return;
        setSnapshot(snap);
        setBalls(ballsRes.balls || []);
        setLeaderboard(lbRes.leaderboard || []);
        setChatMessages(chatRes.messages || []);
        setOfflineMode(false);
        saveOfflineSnapshot(MATCH_ID, {
          snapshot: snap,
          balls: ballsRes.balls || [],
          leaderboard: lbRes.leaderboard || []
        });
      } catch {
        const cached = loadOfflineSnapshot(MATCH_ID);
        if (!cancelled && cached) {
          setSnapshot(cached.snapshot);
          setBalls(cached.balls || []);
          setLeaderboard(cached.leaderboard || []);
          setOfflineMode(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    refreshPredictions(token);
  }, [token, refreshPredictions]);

  useEffect(() => {
    if (snapshot && balls.length > 0) {
      saveOfflineSnapshot(MATCH_ID, { snapshot, balls: balls.slice(-60), leaderboard });
    }
  }, [snapshot, balls, leaderboard]);

  const handleBall = useCallback((ball) => {
    setBalls((prev) => {
      if (prev.some((b) => b.seq === ball.seq)) return prev;
      return [...prev, ball];
    });

    if (ball.isWicket && wicketAlertsRef.current && 'Notification' in window && Notification.permission === 'granted') {
      new Notification('WICKET! Krikbuzz Live', {
        body: `${ball.dismissedBatsman || ball.batsman} is out (${ball.wicketType || 'out'})! ${ball.totalRuns}/${ball.totalWickets}`,
        icon: '/icon.svg'
      });
    }
  }, []);

  const handleCommentaryUpdate = useCallback((evt) => {
    setBalls((prev) =>
      prev.map((b) => (b.seq === evt.seq ? { ...b, commentary: evt.commentary } : b))
    );
  }, []);

  const handleSnapshot = useCallback((nextSnap) => {
    setSnapshot((prev) => {
      if (prev && nextSnap && prev.latestSeq > nextSnap.latestSeq && nextSnap.latestSeq === 0) {
        setBalls([]);
      }
      return nextSnap;
    });
    setOfflineMode(false);
  }, []);

  const handleChat = useCallback((msg) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev.slice(-99), msg];
    });
  }, []);

  const handleInningsSummary = useCallback((evt) => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      const key = evt.innings === 1 ? 'innings1Summary' : 'innings2Summary';
      return {
        ...prev,
        match: {
          ...prev.match,
          [key]: evt.highlights,
          resultText: evt.resultText ?? prev.match.resultText
        }
      };
    });
  }, []);

  const initialSeq = snapshot?.latestSeq || 0;
  const { status: wsStatus } = useMatchSocket({
    matchId: MATCH_ID,
    initialSeq,
    onBall: handleBall,
    onCommentaryUpdate: handleCommentaryUpdate,
    onSnapshot: handleSnapshot,
    onChat: handleChat,
    onLeaderboard: setLeaderboard,
    onInningsSummary: handleInningsSummary
  });

  async function toggleWicketAlerts() {
    if (!('Notification' in window)) return;
    if (wicketAlerts) {
      setWicketAlerts(false);
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setWicketAlerts(true);
    }
  }

  async function handleSimulate(action) {
    if (!token) return;
    setSimBusy(true);
    try {
      await apiRequest(`/api/matches/${MATCH_ID}/simulate`, {
        method: 'POST',
        token,
        body: { action }
      });
    } catch {
      // ignore
    } finally {
      setSimBusy(false);
    }
  }

  function handleAuthSuccess(nextToken, nextUser) {
    setStoredAuth(nextToken, nextUser);
    setAuth({ token: nextToken, user: nextUser });
  }

  function handleLogout() {
    setStoredAuth(null, null);
    setAuth({ token: null, user: null });
    setUserPredictions([]);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            K
          </div>
          <div>
            <h1 className="brand-title">Krikbuzz Live</h1>
            <div className="brand-sub">Real-time Match Centre</div>
          </div>
        </div>

        <div className="topbar-actions">
          <div className={`status-chip ${wsStatus}`} role="status">
            <span className="status-dot" />
            <span>
              {wsStatus === 'live'
                ? 'Live'
                : wsStatus === 'reconnecting'
                ? 'Catching up'
                : wsStatus === 'offline'
                ? 'Offline'
                : 'Connecting'}
            </span>
          </div>

          {'Notification' in window ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={toggleWicketAlerts}
              aria-label={wicketAlerts ? 'Disable wicket alerts' : 'Enable wicket alerts'}
              title={wicketAlerts ? 'Wicket alerts ON' : 'Enable wicket push alerts'}
            >
              {wicketAlerts ? <Bell size={15} /> : <BellOff size={15} />}
            </button>
          ) : null}

          {user ? (
            <button type="button" className="btn btn-sm" onClick={handleLogout} title="Sign out">
              <LogOut size={14} />
              <span className="hide-mobile">{user.name}</span>
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowAuth(true)}>
              <LogIn size={14} /> Sign In
            </button>
          )}
        </div>
      </header>

      {offlineMode ? (
        <div className="offline-banner" role="alert">
          You are offline — showing the last cached scorecard. Live updates will resume automatically when back online.
        </div>
      ) : null}

      <ScoreboardHeader
        snapshot={snapshot}
        user={user}
        onSimulate={handleSimulate}
        simBusy={simBusy}
      />

      <main className="main-grid">
        <div>
          <div className="desktop-tabs" role="tablist" aria-label="Match views">
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'feed'}
              className={`tab-pill ${leftTab === 'feed' ? 'active' : ''}`}
              onClick={() => setLeftTab('feed')}
            >
              Live Feed
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'scorecard'}
              className={`tab-pill ${leftTab === 'scorecard' ? 'active' : ''}`}
              onClick={() => setLeftTab('scorecard')}
            >
              Scorecard
            </button>
          </div>

          <div className={mobileTab === 'feed' ? '' : 'hide-mobile'}>
            {leftTab === 'feed' || mobileTab === 'feed' ? (
              <div className={leftTab === 'scorecard' ? 'hide-desktop-only' : ''}>
                {leftTab === 'feed' ? (
                  <BallFeed
                    balls={balls}
                    innings1Summary={snapshot?.match?.innings1Summary}
                    innings2Summary={snapshot?.match?.innings2Summary}
                    loading={loading}
                  />
                ) : (
                  <ScorecardTab snapshot={snapshot} />
                )}
              </div>
            ) : null}
          </div>

          {mobileTab === 'scorecard' && leftTab !== 'scorecard' ? (
            <div className="mobile-only-scorecard">
              <ScorecardTab snapshot={snapshot} />
            </div>
          ) : null}
        </div>

        <div>
          <div className="desktop-tabs" role="tablist" aria-label="Interactive panels">
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'predict'}
              className={`tab-pill ${rightTab === 'predict' ? 'active' : ''}`}
              onClick={() => setRightTab('predict')}
            >
              Predict & Board
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'chat'}
              className={`tab-pill ${rightTab === 'chat' ? 'active' : ''}`}
              onClick={() => setRightTab('chat')}
            >
              Fan Chat
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'ask'}
              className={`tab-pill ${rightTab === 'ask' ? 'active' : ''}`}
              onClick={() => setRightTab('ask')}
            >
              Ask AI
            </button>
          </div>

          {(mobileTab === 'predict' || (mobileTab !== 'chat' && mobileTab !== 'ask' && rightTab === 'predict')) ? (
            <div className={mobileTab === 'predict' ? '' : 'hide-mobile'}>
              <PredictionPanel
                matchId={MATCH_ID}
                snapshot={snapshot}
                token={token}
                userPredictions={userPredictions}
                leaderboard={leaderboard}
                onPredicted={() => refreshPredictions(token)}
                onRequireAuth={() => setShowAuth(true)}
              />
            </div>
          ) : null}

          {(mobileTab === 'chat' || (mobileTab !== 'predict' && mobileTab !== 'ask' && rightTab === 'chat')) ? (
            <div className={mobileTab === 'chat' ? '' : 'hide-mobile'}>
              <FanChat
                matchId={MATCH_ID}
                messages={chatMessages}
                token={token}
                onRequireAuth={() => setShowAuth(true)}
              />
            </div>
          ) : null}

          {(mobileTab === 'ask' || (mobileTab !== 'predict' && mobileTab !== 'chat' && rightTab === 'ask')) ? (
            <div className={mobileTab === 'ask' ? '' : 'hide-mobile'}>
              <AskMatch matchId={MATCH_ID} />
            </div>
          ) : null}
        </div>
      </main>

      <nav className="mobile-tabs" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'feed' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('feed');
            setLeftTab('feed');
          }}
        >
          <Activity size={18} />
          <span>Feed</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'predict' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('predict');
            setRightTab('predict');
          }}
        >
          <Trophy size={18} />
          <span>Predict</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'chat' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('chat');
            setRightTab('chat');
          }}
        >
          <MessageSquare size={18} />
          <span>Chat</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'ask' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('ask');
            setRightTab('ask');
          }}
        >
          <Sparkles size={18} />
          <span>Ask AI</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'scorecard' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('scorecard');
            setLeftTab('scorecard');
          }}
        >
          <ClipboardList size={18} />
          <span>Card</span>
        </button>
      </nav>

      {showAuth ? (
        <AuthModal onClose={() => setShowAuth(false)} onSuccess={handleAuthSuccess} />
      ) : null}
    </div>
  );
}
