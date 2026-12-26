import React, { useState } from 'react';
import { Mic, MicOff, Sparkles, Volume2 } from 'lucide-react';
import { apiRequest } from '../utils/api.js';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the current run rate?',
  'What is the target?'
];

export function AskMatch({ matchId }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);

  async function submitQuestion(qText) {
    const q = qText.trim();
    if (!q) return;
    setAsking(true);
    setError(null);
    try {
      const res = await apiRequest(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: { question: q }
      });
      setAnswer(res.answer);
    } catch (err) {
      setError(err.message);
    } finally {
      setAsking(false);
    }
  }

  function handleVoice() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError('Voice recognition is not supported in this browser.');
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setListening(true);
    setError(null);

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setQuestion(transcript);
      setListening(false);
      if (transcript) submitQuestion(transcript);
    };
    recognition.onerror = () => {
      setListening(false);
      setError('Could not capture voice. Please try typing your question.');
    };
    recognition.onend = () => {
      setListening(false);
    };
    recognition.start();
  }

  function speakAnswer() {
    if (!answer || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(answer);
    utter.lang = 'en-IN';
    window.speechSynthesis.speak(utter);
  }

  return (
    <section className="panel" aria-label="Ask the Match AI">
      <div className="panel-header">
        <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Sparkles size={16} /> Ask the Match
        </h2>
        <span className="brand-sub">Grounded in live match data</span>
      </div>

      <div className="chips-row">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            className="chip-btn"
            onClick={() => {
              setQuestion(q);
              submitQuestion(q);
            }}
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="input-row"
      >
        <input
          type="text"
          className="text-input"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about scores, batters, bowlers..."
          aria-label="Ask a question about the match"
        />
        <button
          type="button"
          className="btn"
          onClick={handleVoice}
          aria-label={listening ? 'Listening' : 'Voice Ask the Match'}
          title="Voice Ask the Match"
        >
          {listening ? <MicOff size={15} /> : <Mic size={15} />}
        </button>
        <button type="submit" className="btn btn-primary" disabled={asking}>
          {asking ? '...' : 'Ask'}
        </button>
      </form>

      {error ? (
        <div className="alert-inline alert-error" role="alert">
          {error}
        </div>
      ) : null}

      {answer ? (
        <div className="answer-box" aria-live="polite">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <span>{answer}</span>
            {'speechSynthesis' in window ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={speakAnswer}
                aria-label="Read answer aloud"
                title="Read answer aloud"
              >
                <Volume2 size={14} />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
