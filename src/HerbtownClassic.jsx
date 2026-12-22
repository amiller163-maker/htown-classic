import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Trophy, ChevronLeft, ChevronRight, RotateCcw, Check, Flag, Crown, Grid3x3, X, Lock, Unlock } from 'lucide-react';
import { subscribe, write } from './store';
import { TRIPS, DEFAULT_TRIP_ID, NICKNAMES } from './trips';

// ============= CONFIG =============
// Rolph the Golfin' Dolphin variants — randomly picked among qualifying flavors
const ROLPH_VARIANTS = [
  {
    image: '/rolph.png',
    imageStyle: 'circle', // square/circular
    title: "ROLPH THE GOLFIN' DOLPHIN",
    flavorShort: "a personal signing with Ol' Greg & Rolph",
    flavor: "bring your copy · must read a chapter to the group AND to Herby's unborn twins",
  },
  {
    image: '/larson_sad.png',
    imageStyle: 'circle', // square/circular
    title: "STILL LOOKING FOR LARSON'S BALL",
    flavorShort: "Larson's lost ball on hole 18",
    flavor: "hasn't been seen since 2003 · keep looking, we believe in you",
  },
];
const pickRolphVariant = (seed) => {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = ((h << 5) - h) + seed.charCodeAt(i);
    h |= 0;
  }
  return ROLPH_VARIANTS[Math.abs(h) % ROLPH_VARIANTS.length];
};

// ============= ACTIVE TRIP =============
// The app shows one trip at a time. These module-level values are swapped by
// activateTrip() before each render, so every component reads the active trip.
let TRIP = TRIPS.find((t) => t.id === DEFAULT_TRIP_ID) || TRIPS[0];
let PLAYERS = TRIP.players;
let ROUNDS = TRIP.rounds;
let RULES = TRIP.rules;
let SNAKE_VALUE = 3;
let MATCH_POINT_VALUE = 4;
let CTP_VALUE = 3; // every hole on a par-3 course (Cliffhangers)
let CTP_PAR3_VALUE = 5; // par 3s in standard rounds
let PREDICTION_VALUE = 20;

function activateTrip(trip) {
  TRIP = trip;
  PLAYERS = trip.players;
  ROUNDS = trip.rounds;
  RULES = trip.rules;
  SNAKE_VALUE = RULES.snakeValue ?? 3;
  MATCH_POINT_VALUE = RULES.matchPointValue ?? 4;
  CTP_VALUE = RULES.cliffCtpValue ?? RULES.ctpValue ?? 3;
  CTP_PAR3_VALUE = RULES.ctpValue ?? 5;
  PREDICTION_VALUE = RULES.predictionValue ?? 20;
}
activateTrip(TRIP);

// { Frosty: 0, Herby: 0, ... } for the active trip's players
const zeroMap = () => Object.fromEntries(PLAYERS.map((p) => [p, 0]));

// Players in team order for a 2v2 round (team A, then team B); everyone else in trip order
const teamOrder = (round) => (round?.teams?.length === 2 ? [...round.teams[0], ...round.teams[1]] : PLAYERS);
// Index where team B starts (where the "vs" goes), or null when there are no fixed teams
const teamSplit = (round) => (round?.teams?.length === 2 ? round.teams[0].length : null);
function VsDivider() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '2px 4px' }}>
      <div style={{ flex: 1, height: '1px', background: 'rgba(212, 165, 116, 0.3)' }} />
      <span style={{ fontSize: '10px', letterSpacing: '1.5px', fontWeight: 700, color: '#d4a574' }}>VS</span>
      <div style={{ flex: 1, height: '1px', background: 'rgba(212, 165, 116, 0.3)' }} />
    </div>
  );
}

// Name shown on standings / ledger (e.g. Marshall → "Limp Dick")
// Display name: the trip's name for him, mixed up with his nicknames. Each player switches on his own
// schedule (about every 7 minutes), and every phone lands on the same name because it's clock-based.
const NICK_MS = 7 * 60 * 1000;
let nicknamesOff = false; // set briefly to get stable, nickname-free text
const lbName = (p) => {
  const base = TRIP.leaderboardNames?.[p] || p;
  const nicks = nicknamesOff ? null : NICKNAMES[p];
  if (!nicks || !nicks.length) return base;
  const pool = [base, ...nicks];
  const str = `${p}-${Math.floor(Date.now() / NICK_MS)}`;
  let h = 7;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; // scramble so it doesn't just cycle
  return pool[Math.abs(h) % pool.length];
};

// Trip extras (Marsh over/under picks, swing timer) — set by the main component each render
let EXTRAS = { ou: {}, swings: {}, ghin: {}, pledge: {}, locks: {}, gators: {}, photos: {}, calcutta: {}, quotes: {}, expenses: {}, awards: {}, sideBets: {}, brag: {}, ctpFeet: {}, patch: () => {} };

// ============= MARSH OVER/UNDER =============
// Every hole, the other players can take the over or under on the pledge making double bogey
// (gross). Over = triple or worse, under = bogey or better, double bogey exactly = push.
// Or take PICK UP at 2:1 — he gives up and picks up his ball (counts as an over too).
// Each pick is a bet against the pledge himself. The pickup flag lives at ou/<round>/<hole>/_pickup.
const ouConfig = () => TRIP.marshOU || null;
const ouBettors = () => (ouConfig() ? PLAYERS.filter((p) => p !== ouConfig().player) : []);
// 'pickup' | 'over' | 'under' | 'push' | null (not settled yet)
function ouOutcome(round, h, roundScores) {
  const cfg = ouConfig();
  if (!cfg) return null;
  if (EXTRAS.ou?.[round.id]?.[h]?._pickup) return 'pickup';
  const gross = parseInt(roundScores?.[h]?.[cfg.player], 10);
  if (isNaN(gross)) return null;
  const line = (round.pars[h] || 4) + cfg.overPar;
  return gross > line ? 'over' : gross < line ? 'under' : 'push';
}
// What a single pick pays (+ won from the pledge, - paid to him, 0 push)
function ouPickResult(pick, outcome, value) {
  if (!pick || !outcome) return null;
  if (pick === 'pickup') return outcome === 'pickup' ? 2 * value : -value;
  if (outcome === 'pickup') return pick === 'over' ? value : -value;
  if (outcome === 'push') return 0;
  return pick === outcome ? value : -value;
}
function computeOUDebts(round, scores) {
  const cfg = ouConfig();
  if (!cfg) return [];
  const picks = EXTRAS.ou?.[round.id] || {};
  const debts = [];
  Object.keys(picks).forEach((h) => {
    const outcome = ouOutcome(round, Number(h), scores[round.id]);
    Object.entries(picks[h] || {}).forEach(([bettor, pick]) => {
      if (!PLAYERS.includes(bettor) || bettor === cfg.player) return;
      const r = ouPickResult(pick, outcome, cfg.value);
      if (r > 0) debts.push({ from: cfg.player, to: bettor, amount: r });
      else if (r < 0) debts.push({ from: bettor, to: cfg.player, amount: -r });
    });
  });
  return debts;
}

// Josh Larson prize tiers based on hot-streak length (pars or better in a row)
const LARSON_TIERS = [
  {
    minStreak: 4,
    emoji: '🎟️',
    title: 'JOSH LARSON VIP CONCERT TICKETS',
    streakLabel: 'is en fucking fuego',
    flavorShort: 'Josh Larson VIP concert tickets',
    flavor: "front row, backstage pass, bonus backstage blowie from Will's sure thing",
  },
  {
    minStreak: 3,
    emoji: '⛳',
    title: "A ROUND AT LARSON'S FAVORITE COLLEGE COURSE",
    streakLabel: 'is on fire',
    flavorShort: "a round at Larson's favorite college course",
    flavor: 'tee time Saturday 6:47 AM, get to meet his son, the club golfer',
  },
  {
    minStreak: 2,
    emoji: '🇺🇸',
    title: 'A BEAUTIFUL SLIGHTLY USED AMERICAN FLAG TEE',
    streakLabel: 'is cooking',
    flavorShort: 'a slightly used American flag tee',
    flavor: 'never got a drive past 180, found on hole 18 of Arcadia Bluffs',
  },
];
const getLarsonTier = (streakLen) => LARSON_TIERS.find((t) => streakLen >= t.minStreak) || null;
const PLAYER_QUOTES = {
  Herby: [
    "Bro, my NY 4 iron goes 220 though.",
    "Bro, I'm still like 70 30 maybe I need a powerpoint.",
    "Carlos fucking said good shot too early.",
    "Nikki calls it my sleep app.",
    "Bro there is no fish on the menu here for me.",
    "I wear my meta glasses to fuck Nikki to make it more enjoyable.",
    "Is that a tsunami coming?",
    "Bro get me to the fucking fireplace.",
    "I think you can see Lambeau Field from here.",
    "Grief told me Streamsong is essentially unplayable because of the gators.",
    "Would you guys be open to me paying double when bitcoin hits 130k?",
    "Give that putt 10 seconds next time.",
    "Carlos stepped in my fucking line.",
  ],
  Frosty: [
    "Where the fuck are the fat girls?",
    "That 3 putt came quicker than me with Olivia.",
    "I need Eddie and Lauren <3 here to motivate me.",
    "Did I tell you about the worms in my balls?",
    "Josh Larson touched me.",
    "Caddy is like a lax bro, I want to fuck him.",
    "I need Gilston to take me to the ATM after this.",
    "If I am getting fucked it better be by Mapples.",
    "I'd rather go down on JCO again than take this snake.",
  ],
  Carlos: [
    "That should have been a fucking gimme.",
    "Would you like to spin that $2.50?",
    "Anyone want a nootropic?",
    "I suck more dick than Molly Zung.",
    "Pretty sure that was a stadium lie.",
    "Fucking Fielding fucked me so hard.",
    "Guys I am gonna need more strokes.",
    "Well you know down south they call them salt water....",
    "Get me my calf sleeve and blue light glasses because I am getting fucked here.",
  ],
  Marshall: [
    "My ass is so chapped.",
    "Gosh, might as well call me Lance.",
    "Ruff ruff ruff!",
    "Give me a condom, I need to jump in that pond.",
    "My hog could not get any smaller.",
    "I'm the new Deebs.",
    "My buddy Nick sucked my pipe once.",
    "Man, I really needed this trip.",
    "Wish I was invited to Herby's bachelor party.",
    "You think I can get a rub and tug around here?",
    "I'm going to go wait in the clubhouse.",
    "My back is why I can't hit the ball more than 150 yards.",
    "You guys just don't get it.",
  ],
};


// Tee color mapping for visual indicator
const TEE_COLORS = {
  'Black/Blue': { bg: '#1a1a1a', border: '#4a6fa5', text: '#f4ead5' },
  'Blue/White': { bg: '#2a4373', border: '#d4d4d4', text: '#f4ead5' },
  'Blue': { bg: '#2a4373', border: '#2a4373', text: '#f4ead5' },
  'White': { bg: '#e8e8e8', border: '#b0b0b0', text: '#1a1a1a' },
  'Black': { bg: '#1a1a1a', border: '#1a1a1a', text: '#f4ead5' },
  'Back': { bg: '#5a3a1a', border: '#5a3a1a', text: '#f4ead5' },
  'Front': { bg: '#c9a876', border: '#9a7a4a', text: '#1a1a1a' },
  'Silver': { bg: '#a8adb3', border: '#d4d8dc', text: '#1a1a1a' },
  'Gold': { bg: '#c9a227', border: '#e0c060', text: '#1a1a1a' },
  'Green': { bg: '#2f6b3a', border: '#2f6b3a', text: '#f4ead5' },
  'Black/Silver': { bg: '#1a1a1a', border: '#a8adb3', text: '#f4ead5' },
  'Silver/Gold': { bg: '#a8adb3', border: '#c9a227', text: '#1a1a1a' },
  'N/A': { bg: 'transparent', border: 'rgba(212, 165, 116, 0.3)', text: '#d4a574' },
};

// Resolve combo tees to actual tee used on a specific hole based on forwardTeeHoles list
// holeIdx is 0-based, forwardTeeHoles uses 1-based hole numbers
const resolveTeeForHole = (teeString, holeIdx, round) => {
  if (!teeString) return null;
  if (!teeString.includes('/')) return teeString; // not a combo
  const [back, forward] = teeString.split('/');
  const holeNumber = holeIdx + 1;
  // Per-combo hole lists (e.g. Streamsong 'Black/Silver' vs 'Silver/Gold'), else the round-wide list
  const forwardHoles = round?.comboForwardHoles?.[teeString] ?? round?.forwardTeeHoles;
  if (!forwardHoles) return teeString; // split unknown — show the combo, no yardage
  return forwardHoles.includes(holeNumber) ? forward : back;
};

// ============= HELPERS =============
const getHandicapStrokesPerHole = (totalStrokes, handicapIndex) => {
  const strokesPerHole = new Array(handicapIndex.length).fill(0);
  const whole = Math.floor(totalStrokes);
  const hasHalf = (totalStrokes - whole) >= 0.5;

  for (let i = 0; i < whole; i++) {
    const rank = (i % handicapIndex.length) + 1;
    const holeIdx = handicapIndex.findIndex((hi) => hi === rank);
    if (holeIdx !== -1) strokesPerHole[holeIdx] += 1;
  }
  if (hasHalf) {
    const rank = (whole % handicapIndex.length) + 1;
    const nextIdx = handicapIndex.findIndex((hi) => hi === rank);
    if (nextIdx !== -1) strokesPerHole[nextIdx] += 0.5;
  }
  return strokesPerHole;
};

const capAtTripleBogey = (gross, par) => {
  if (!gross || !par) return gross;
  return Math.min(gross, par + 3);
};

const generateTeams = (roundId) => {
  let hash = 0;
  for (let i = 0; i < roundId.length; i++) hash = (hash * 31 + roundId.charCodeAt(i)) >>> 0;
  const segments = [];
  for (let seg = 0; seg < 3; seg++) {
    segments.push(PLAYERS[(hash + seg * 7) % 3]);
  }
  return segments;
};

// ============= STYLES =============
const styles = {
  wrapper: {
    minHeight: '100vh',
    background: 'radial-gradient(120% 60% at 50% 0%, #143a24 0%, #0b2214 45%, #08180e 100%)',
    color: '#f4ead5',
    fontFamily: '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif', fontVariantNumeric: 'tabular-nums',
  },
};

// ============= MAIN APP =============
export default function HerbtownClassic() {
  const [tripId, setTripId] = useState(() => {
    const saved = typeof localStorage !== 'undefined' && localStorage.getItem('herbtown-trip');
    return TRIPS.some((t) => t.id === saved && t.status !== 'upcoming') ? saved : DEFAULT_TRIP_ID;
  });
  const trip = TRIPS.find((t) => t.id === tripId) || TRIPS[0];
  activateTrip(trip); // module-level PLAYERS / ROUNDS / RULES for every component below
  useEffect(() => { document.title = trip.title; }, [trip.id]);

  const [loading, setLoading] = useState(true);
  const [roundIdx, setRoundIdx] = useState(0);
  const [scores, setScores] = useState({});
  const [snakes, setSnakes] = useState({});
  const [ctp, setCtp] = useState({});
  const [sideBets, setSideBets] = useState({});
  const [locks, setLocks] = useState({});
  const [predictions, setPredictions] = useState({});
  const [pledge, setPledge] = useState({});
  const [ou, setOu] = useState({});
  const [ghin, setGhin] = useState({});
  const [swings, setSwings] = useState({});
  const [gators, setGators] = useState({});
  const [photos, setPhotos] = useState({});
  const [calcutta, setCalcutta] = useState({});
  const [quotes, setQuotes] = useState({});
  const [expenses, setExpenses] = useState({});
  const [awards, setAwards] = useState({});
  const [brag, setBrag] = useState({});
  const [ctpFeet, setCtpFeet] = useState({});
  const [, setNickTick] = useState(0);
  useEffect(() => { const i = setInterval(() => setNickTick((n) => n + 1), 60 * 1000); return () => clearInterval(i); }, []);
  const [view, setView] = useState('home');

  // Database path for this trip (Big Cedar lives at the root, newer trips under trips/<id>)
  const dbPath = (key) => (trip.dbPrefix ? `${trip.dbPrefix}/${key}` : key);

  const switchTrip = (id) => {
    if (id === tripId) return;
    localStorage.setItem('herbtown-trip', id);
    setLoading(true);
    setScores({}); setSnakes({}); setCtp({}); setSideBets({}); setLocks({}); setPredictions({}); setPledge({}); setOu({}); setSwings({}); setGhin({}); setGators({}); setPhotos({}); setCalcutta({}); setQuotes({}); setExpenses({}); setAwards({}); setBrag({}); setCtpFeet({});
    setRoundIdx(0);
    setView('home');
    setTripId(id);
  };

  useEffect(() => {
    const onErr = (err) => { console.error('Database error:', err); setLoading(false); };
    const unsubs = [
      subscribe(dbPath('scores'), (v) => { setScores(v || {}); setLoading(false); }, onErr),
      subscribe(dbPath('snakes'), (v) => setSnakes(v || {})),
      subscribe(dbPath('ctp'), (v) => setCtp(v || {})),
      subscribe(dbPath('sideBets'), (v) => setSideBets(v || {})),
      subscribe(dbPath('locks'), (v) => setLocks(v || {})),
      subscribe(dbPath('predictions'), (v) => setPredictions(v || {})),
      subscribe(dbPath('pledge'), (v) => setPledge(v || {})),
      subscribe(dbPath('ou'), (v) => setOu(v || {})),
      subscribe(dbPath('swings'), (v) => setSwings(v || {})),
      subscribe(dbPath('ghin'), (v) => setGhin(v || {})),
      subscribe(dbPath('gators'), (v) => setGators(v || {})),
      subscribe(dbPath('photos'), (v) => setPhotos(v || {})),
      subscribe(dbPath('calcutta'), (v) => setCalcutta(v || {})),
      subscribe(dbPath('quotes'), (v) => setQuotes(v || {})),
      subscribe(dbPath('expenses'), (v) => setExpenses(v || {})),
      subscribe(dbPath('awards'), (v) => setAwards(v || {})),
      subscribe(dbPath('brag'), (v) => setBrag(v || {})),
      subscribe(dbPath('ctpFeet'), (v) => setCtpFeet(v || {})),
    ];
    return () => unsubs.forEach((u) => u());
  }, [tripId]);

  // Whole-collection saves (used for resets and locks)
  const saveWhole = (key, setter) => async (value) => {
    setter(value);
    try { await write(dbPath(key), value); } catch (e) { console.error(`save ${key}:`, e); }
  };
  const saveScores = saveWhole('scores', setScores);
  const saveSnakes = saveWhole('snakes', setSnakes);
  const saveCtp = saveWhole('ctp', setCtp);
  const saveSideBets = saveWhole('sideBets', setSideBets);
  const saveLocks = saveWhole('locks', setLocks);
  const savePredictions = saveWhole('predictions', setPredictions);
  const savePledge = saveWhole('pledge', setPledge);

  // Write one value deep inside a collection (e.g. scores/<round>/<hole>/<player>) so two
  // phones entering scores at once never overwrite each other's holes.
  const setters = { scores: setScores, snakes: setSnakes, ctp: setCtp, sideBets: setSideBets, predictions: setPredictions, pledge: setPledge, ou: setOu, swings: setSwings, ghin: setGhin, gators: setGators, photos: setPhotos, calcutta: setCalcutta, quotes: setQuotes, expenses: setExpenses, awards: setAwards, brag: setBrag, ctpFeet: setCtpFeet };
  const patch = async (key, parts, value) => {
    const setIn = (obj, [head, ...rest]) => {
      const base = Array.isArray(obj) ? Object.assign({}, obj) : { ...(obj || {}) };
      if (rest.length === 0) {
        if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) delete base[head];
        else base[head] = value;
      } else {
        base[head] = setIn(base[head], rest);
      }
      return base;
    };
    setters[key]((prev) => setIn(prev, parts.map(String)));
    try { await write(dbPath([key, ...parts].join('/')), value); } catch (e) { console.error(`patch ${key}:`, e); }
  };

  // Clears everything that happens on the course. Quotes, Calcutta bids, expenses and
  // notification sign-ups stay, since those go in before the trip.
  const RESET_KEYS = ['scores', 'snakes', 'ctp', 'ctpFeet', 'sideBets', 'locks', 'predictions', 'pledge', 'ou', 'swings', 'ghin', 'gators', 'photos', 'awards', 'brag'];
  const resetAll = async () => {
    if (trip.status === 'past') { alert(`${trip.name} is locked history and can't be reset.`); return; }
    const pw = prompt(`Enter password to reset ALL scores for ${trip.name}:`);
    if (pw == null) return;
    if (pw !== '1869') {
      alert('Wrong password. Reset cancelled.');
      return;
    }
    if (!confirm(`Password accepted. Start ${trip.name} fresh?\n\nCLEARS: scores, locks, snakes, closest to the pin, bets, predictions, pledge grades and votes, shot clock, 4 irons, gators, photos and awards.\n\nKEEPS: quotes, Calcutta, expenses and notifications.\n\nThis cannot be undone.`)) return;
    const results = await Promise.allSettled(RESET_KEYS.map((k) => write(dbPath(k), null)));
    const failed = RESET_KEYS.filter((_, n) => results[n].status === 'rejected');
    alert(failed.length ? `Could not clear: ${failed.join(', ')}. Check your signal and try again.` : `${trip.name} is fresh and ready.`);
  };

  EXTRAS = { ou, swings, ghin, pledge, locks, gators, photos, calcutta, quotes, expenses, awards, sideBets, brag, ctpFeet, patch };

  if (loading) {
    return (
      <div style={styles.wrapper}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', flexDirection: 'column', gap: '16px' }}>
          <Flag size={48} style={{ color: '#d4a574' }} />
          <div style={{ fontSize: '12px', letterSpacing: '1.2px', opacity: 0.7 }}>LOADING THE CLASSIC...</div>
        </div>
      </div>
    );
  }

  const currentRound = ROUNDS[roundIdx];

  return (
    <div style={styles.wrapper}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&display=swap');
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        body { margin: 0; }
        body { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
        button { font-family: inherit; cursor: pointer; transition: background 0.15s ease, border-color 0.15s ease, transform 0.1s ease, opacity 0.15s ease; }
        button:active:not(:disabled) { transform: scale(0.97); }
        input, textarea, select { font-family: inherit; border-radius: 10px; }
        .tnum, body { font-variant-numeric: tabular-nums; }
        input[type="number"] { -moz-appearance: textfield; }
        input::-webkit-outer-spin-button, input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        .fade-in { animation: fadeIn 0.4s ease; }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        .pulse-dot { animation: pulse 2s ease-in-out infinite; }
        @keyframes celeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes celePop { from { transform: scale(0.3); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        .safe-top { padding-top: calc(env(safe-area-inset-top, 20px) + 24px); }
        .safe-bottom { padding-bottom: max(env(safe-area-inset-bottom), 0px); }
      `}</style>

      {view === 'home' && (
        <HomeView
          setRoundIdx={setRoundIdx}
          setView={setView}
          scores={scores}
          snakes={snakes}
          ctp={ctp}
          sideBets={sideBets}
          locks={locks}
          predictions={predictions}
          resetAll={resetAll}
          trip={trip}
          switchTrip={switchTrip}
          pledge={pledge}
          savePledge={savePledge}
        />
      )}
      {view === 'round' && currentRound && (
        <RoundView
          key={currentRound.id}
          round={currentRound}
          roundIdx={roundIdx}
          scores={scores}
          snakes={snakes}
          ctp={ctp}
          sideBets={sideBets}
          locks={locks}
          predictions={predictions}
          saveScores={saveScores}
          saveSnakes={saveSnakes}
          saveCtp={saveCtp}
          saveSideBets={saveSideBets}
          saveLocks={saveLocks}
          savePredictions={savePredictions}
          patch={patch}
          setView={setView}
          setRoundIdx={setRoundIdx}
        />
      )}
      {view === 'summary' && (
        <SummaryView
          scores={scores}
          snakes={snakes}
          ctp={ctp}
          sideBets={sideBets}
          locks={locks}
          predictions={predictions}
          setView={setView}
        />
      )}
      {view === 'pastTrips' && <PastTripsView setView={setView} switchTrip={switchTrip} />}
      {view === 'futureTrips' && <FutureTripsView setView={setView} />}
      {view === 'hof' && <HallOfFameView setView={setView} trip={trip} />}
      {view === 'bets' && <BetsView scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} locks={locks} predictions={predictions} />}
      {view === 'pledge' && TRIP.pledge && <PledgeView pledge={pledge} savePledge={savePledge} />}
      {['home', 'round', 'summary', 'bets', 'pledge', 'hof'].includes(view) && (
        <TabBar view={view} setView={setView} goScore={() => { setRoundIdx(activeRoundIdx(scores)); setView('round'); }} />
      )}
      <WhoAreYouModal key={trip.id} />
      <CelebrationLayer />
      <LiveToasts scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} ready={!loading} />
    </div>
  );
}

// ============= LOGO =============
function HerbtownLogo() {
  if (!TRIP.logo) return null;
  return (
    <img
      src={TRIP.logo}
      alt={TRIP.title}
      style={{
        width: '100%',
        maxWidth: '360px',
        display: 'block',
        margin: '0 auto',
        filter: 'drop-shadow(0 6px 16px rgba(0, 0, 0, 0.35))',
        ...(TRIP.logoRound ? { borderRadius: '50%', maxWidth: '300px' } : {}),
      }}
    />
  );
}

// ============= HOME VIEW =============
// Shown at the top when browsing an archived trip
function ArchiveBanner({ switchTrip }) {
  if (TRIP.status !== 'past') return null;
  const current = TRIPS.find((t) => t.status === 'current');
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
      padding: '8px 12px', marginBottom: '14px',
      background: 'rgba(192, 144, 208, 0.1)', border: '1px solid rgba(192, 144, 208, 0.45)', borderRadius: '14px',
    }}>
      <span style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#c090d0', fontWeight: 700 }}>PAST TRIP ARCHIVE</span>
      {current && (
        <button
          onClick={() => switchTrip(current.id)}
          style={{ padding: '5px 10px', background: '#d4a574', border: 'none', color: '#0a1f0f', borderRadius: '14px', fontSize: '9px', letterSpacing: '0.6px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}
        >
          <ChevronLeft size={11} /> BACK TO {current.name.toUpperCase()}
        </button>
      )}
    </div>
  );
}

function HomeView({ setRoundIdx, setView, scores, snakes, ctp, sideBets, locks, predictions, resetAll, trip, switchTrip, pledge, savePledge }) {
  const tripComplete = ROUNDS.every((r) => !!locks?.[r.id]);

  return (
    <div className="fade-in safe-top" style={{ paddingLeft: '18px', paddingRight: '18px', paddingBottom: '100px', maxWidth: '500px', margin: '0 auto' }}>
      <ArchiveBanner switchTrip={switchTrip} />
      {/* Header - Logo */}
      <div style={{ textAlign: 'center', marginBottom: '20px', paddingTop: '8px' }}>
        <HerbtownLogo />
        {trip.id !== 'bigcedar_2026' && (
          <div style={{ marginTop: trip.logo ? '12px' : '6px' }}>
            {!trip.logo && <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '26px', color: '#f4ead5' }}>{trip.name}</div>}
            <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574' }}>
              {trip.annual.toUpperCase()} · {trip.dates.toUpperCase()}
            </div>
          </div>
        )}
        <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '10px', opacity: 0.6 }}>
          {tripComplete ? (
            <>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#d4a574', display: 'inline-block' }}></span>
              LOCKED · ARCHIVED
            </>
          ) : (
            <>
              <span className="pulse-dot" style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#6b9e4e', display: 'inline-block' }}></span>
              LIVE · SYNCED
            </>
          )}
        </div>
        <MuteButton />
      </div>

      <MeBanner scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} locks={locks} predictions={predictions} />

      <GetTheAppCard />

      {/* TRIP COMPLETE WRAP-UP — shows when all rounds locked */}
      {tripComplete && (
        <div style={{
          marginBottom: '24px',
          padding: '20px 16px',
          background: 'linear-gradient(180deg, rgba(212, 165, 116, 0.18) 0%, rgba(192, 144, 208, 0.10) 100%)',
          border: '2px solid #d4a574',
          borderRadius: '10px',
          textAlign: 'center',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.3)',
        }}>
          <div style={{ fontSize: '10px', letterSpacing: '1.5px', color: '#d4a574', marginBottom: '8px', fontWeight: 700 }}>
            THAT'S A WRAP
          </div>
          <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '34px', color: '#f4ead5', lineHeight: 1.1, marginBottom: '6px' }}>
            Until Next Year
          </div>
          <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '14px', color: '#f4ead5', marginBottom: '16px', fontStyle: 'italic', opacity: 0.9 }}>
            {trip.wrap?.signoff || 'See you next time, gents.'}
          </div>
          <div style={{ fontSize: '10px', opacity: 0.7, lineHeight: 1.5, marginBottom: '14px' }}>
            {trip.wrap?.line}<br/>
            All scores locked & archived for posterity
          </div>

          {/* Next year preview (Big Cedar wrap-up) */}
          {trip.id === 'bigcedar_2026' && <div style={{
            marginTop: '8px',
            padding: '14px 10px',
            background: 'rgba(0, 0, 0, 0.25)',
            border: '1px solid rgba(212, 165, 116, 0.4)',
            borderRadius: '8px',
          }}>
            <div style={{ fontSize: '9px', letterSpacing: '1.2px', color: '#c090d0', marginBottom: '8px', fontWeight: 700 }}>
              ⚡ COMING NEXT YEAR ⚡
            </div>
            <img
              src="/herbtown_2027_logo.png"
              alt="The 4th Annual Herbtown Classic — Cabot Cape Breton 2027"
              style={{
                width: '100%',
                maxWidth: '280px',
                display: 'block',
                margin: '0 auto',
                filter: 'drop-shadow(0 4px 12px rgba(0, 0, 0, 0.5))',
              }}
            />
            <div style={{ fontSize: '11px', opacity: 0.85, marginTop: '8px', fontStyle: 'italic', color: '#d4a574' }}>
              Cabot Cape Breton · June 3-6, 2027
            </div>
          </div>}

          <div style={{ fontSize: '9px', opacity: 0.55, marginTop: '14px', letterSpacing: '0.4px' }}>
            All rounds remain viewable below ↓
          </div>
        </div>
      )}

      {/* Live Tracker (only mid-trip) */}
      {!tripComplete && <NextTeeCard scores={scores} setRoundIdx={setRoundIdx} setView={setView} />}

      {!tripComplete && <LiveTracker scores={scores} setRoundIdx={setRoundIdx} setView={setView} />}

      {trip.status !== 'past' && <FeedCard scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} />}

      {trip.status !== 'past' && <LatestAwards scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} />}

      {!tripComplete && trip.status !== 'past' && <QuoteBox />}

      {/* Current round awards (only shows if there's an active round) */}
      {!tripComplete && (() => {
        // Find the active/most-recent round with activity, same logic as LiveTracker
        for (let i = 0; i < ROUNDS.length; i++) {
          const r = ROUNDS[i];
          const rs = scores[r.id] || {};
          if (Object.keys(rs).length === 0) continue;
          const completed = getRoundProgress(r, scores);
          if (completed < r.holes) {
            return <AwardsBanner round={r} scores={scores} snakes={snakes} ctp={ctp} />;
          }
        }
        return null;
      })()}

      {/* Pledge watch */}
      <GhinReminder scores={scores} setRoundIdx={setRoundIdx} setView={setView} />

      {trip.pledge && <PledgeMeter compact onClick={() => { setView('pledge'); window.scrollTo(0, 0); }} />}

      <BragHomeCard />

      {/* Trip Standings */}
      <TripStandings scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} locks={locks} predictions={predictions} />



      {/* Rounds — split into upcoming and past (locked) */}
      {(() => {
        const upcoming = [];
        const past = [];
        ROUNDS.forEach((r, i) => {
          const isLocked = !!locks?.[r.id];
          if (isLocked) past.push({ r, i });
          else upcoming.push({ r, i });
        });

        const renderRoundButton = ({ r, i }) => {
          const progress = getRoundProgress(r, scores);
          const isLocked = !!locks?.[r.id];
          return (
            <button
              key={r.id}
              onClick={() => { setRoundIdx(i); setView('round'); }}
              style={{
                width: '100%',
                marginBottom: '8px',
                padding: isLocked ? '12px 14px' : '14px 16px',
                background: isLocked ? 'rgba(244, 234, 213, 0.03)' : (progress === r.holes ? 'rgba(107, 158, 78, 0.12)' : 'rgba(244, 234, 213, 0.05)'),
                border: `1px solid ${isLocked ? 'rgba(212, 165, 116, 0.25)' : (progress === r.holes ? '#6b9e4e' : 'rgba(212, 165, 116, 0.3)')}`,
                borderRadius: '14px',
                color: '#f4ead5',
                textAlign: 'left',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                opacity: isLocked ? 0.75 : 1,
              }}
            >
              <div>
                <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#d4a574', opacity: 0.85 }}>
                  {r.day}
                </div>
                <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: isLocked ? '15px' : '17px', marginTop: '2px' }}>
                  {r.name}
                </div>
                {!isLocked && (
                  <div style={{ display: 'flex', gap: '4px', marginTop: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {teamOrder(r).map((p, i) => (
                      <React.Fragment key={p}>{i === teamSplit(r) && <span style={{ fontSize: '9px', fontWeight: 700, opacity: 0.5, padding: '0 2px' }}>vs</span>}<span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '9px', opacity: 0.75 }}>
                        <span style={{ opacity: 0.7 }}>{lbName(p)}:</span>
                        <TeeBadge tee={r.tees[p]} />
                      </span></React.Fragment>
                    ))}
                  </div>
                )}
                <div style={{ fontSize: '10px', opacity: 0.5, marginTop: isLocked ? '2px' : '5px' }}>
                  {progress}/{r.holes} holes{isLocked ? ' · COMPLETE' : ''}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {isLocked && <Lock size={13} style={{ color: '#d4a574', opacity: 0.7 }} />}
                {!isLocked && progress === r.holes && <Check size={16} style={{ color: '#6b9e4e' }} />}
                <ChevronRight size={18} style={{ opacity: 0.5 }} />
              </div>
            </button>
          );
        };

        return (
          <>
            {upcoming.length > 0 && (
              <div style={{ marginBottom: '20px' }}>
                <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ height: '1px', flex: 1, background: 'linear-gradient(90deg, transparent, #d4a574)' }}></div>
                  THE ROUNDS
                  <div style={{ height: '1px', flex: 1, background: 'linear-gradient(90deg, #d4a574, transparent)' }}></div>
                </div>
                {upcoming.map(renderRoundButton)}
              </div>
            )}

            {past.length > 0 && (
              <div style={{ marginBottom: '20px' }}>
                <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: 'rgba(212, 165, 116, 0.6)', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ height: '1px', flex: 1, background: 'linear-gradient(90deg, transparent, rgba(212, 165, 116, 0.4))' }}></div>
                  PAST ROUNDS
                  <div style={{ height: '1px', flex: 1, background: 'linear-gradient(90deg, rgba(212, 165, 116, 0.4), transparent)' }}></div>
                </div>
                {past.map(renderRoundButton)}
              </div>
            )}
          </>
        );
      })()}

      {/* Footer actions */}
      <button
        onClick={() => setView('hof')}
        style={{ width: '100%', marginTop: '16px', padding: '14px', background: 'linear-gradient(90deg, rgba(212, 165, 116, 0.2), rgba(201, 162, 39, 0.12))', border: '1px solid rgba(212, 165, 116, 0.6)', borderRadius: '14px', color: '#e0c060', fontSize: '11px', letterSpacing: '1.2px', fontWeight: 700 }}
      >🏛 HERBTOWN HALL OF FAME</button>
      <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
        <button
          onClick={() => setView('summary')}
          style={{
            flex: 1,
            padding: '14px',
            background: 'rgba(212, 165, 116, 0.15)',
            border: '1px solid #d4a574',
            borderRadius: '14px',
            color: '#d4a574',
            fontSize: '11px',
            letterSpacing: '1.2px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            fontWeight: 600,
          }}
        >
          <Trophy size={14} /> THE LEDGER
        </button>
        <button
          onClick={() => setView('pastTrips')}
          style={{
            flex: 1,
            padding: '14px',
            background: 'rgba(192, 144, 208, 0.12)',
            border: '1px solid rgba(192, 144, 208, 0.5)',
            borderRadius: '14px',
            color: '#c090d0',
            fontSize: '11px',
            letterSpacing: '1.2px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            fontWeight: 600,
          }}
        >
          PAST
        </button>
        <button
          onClick={() => setView('futureTrips')}
          style={{
            flex: 1,
            padding: '14px',
            background: 'rgba(107, 158, 78, 0.12)',
            border: '1px solid rgba(107, 158, 78, 0.55)',
            borderRadius: '14px',
            color: '#8fc06e',
            fontSize: '11px',
            letterSpacing: '1.2px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            fontWeight: 600,
          }}
        >
          FUTURE
        </button>
        <button
          onClick={resetAll}
          title="Reset all (password required)"
          style={{
            padding: '14px 16px',
            background: 'transparent',
            border: '1px solid rgba(244, 234, 213, 0.15)',
            borderRadius: '14px',
            color: 'rgba(244, 234, 213, 0.35)',
          }}
        >
          <RotateCcw size={14} />
        </button>
      </div>
    </div>
  );
}

// ============= PLEDGE TRACKER =============
// The pledge is graded hole by hole; the home screen shows his report card and the
// brothers vote pass / blackball after every round; the rounds decide the final verdict.
// ============= PLEDGE: HOLE-BY-HOLE REVIEW =============
// pledge/holes/<roundId>/<holeIdx>/<criterionId> = 'pass' | 'fail'
// The shot clock and the "picked up" button fill in their items automatically
// until someone sets them by hand.
// Swing item: if the shot clock was used on the hole it decides (any swing over the limit = fail).
function swingClockMark(round, holeIdx) {
  if (!TRIP.swingTimer) return null;
  const times = Object.values(EXTRAS.swings?.[round.id] || {}).filter((t) => t.hole === holeIdx + 1);
  if (times.length === 0) return null;
  return times.some((t) => t.secs > TRIP.swingTimer.limit) ? 'fail' : 'pass';
}
function pledgeAuto(round, holeIdx, critId) {
  if (critId === 'swing') return swingClockMark(round, holeIdx);
  if (critId === 'pickup' && EXTRAS.ou?.[round.id]?.[holeIdx]?._pickup) return 'pass';
  return null;
}
function pledgeMark(round, holeIdx, critId) {
  // the shot clock overrides any manual swing vote
  if (critId === 'swing') { const clock = swingClockMark(round, holeIdx); if (clock) return clock; }
  return EXTRAS.pledge?.holes?.[round.id]?.[holeIdx]?.[critId] || pledgeAuto(round, holeIdx, critId);
}
// Tally every graded hole: { pass, fail, byCrit: {id:{pass,fail}}, byRound: {roundId:{pass,fail}}, holes }
function pledgeTally() {
  const crit = TRIP.pledgeCriteria || [];
  const t = { pass: 0, fail: 0, holes: 0, byCrit: {}, byRound: {}, worst: null };
  crit.forEach((c) => { t.byCrit[c.id] = { pass: 0, fail: 0 }; });
  ROUNDS.forEach((round) => {
    for (let h = 0; h < (round.holes || 18); h++) {
      let p = 0, f = 0;
      crit.forEach((c) => {
        const m = pledgeMark(round, h, c.id);
        if (m === 'pass') { p++; t.byCrit[c.id].pass++; }
        if (m === 'fail') { f++; t.byCrit[c.id].fail++; }
      });
      if (p + f === 0) continue;
      t.holes++;
      t.pass += p; t.fail += f;
      const br = (t.byRound[round.id] = t.byRound[round.id] || { pass: 0, fail: 0 });
      br.pass += p; br.fail += f;
      if (!t.worst || f > t.worst.fails) t.worst = { round, hole: h + 1, fails: f };
    }
  });
  return t;
}
const pledgeGrade = (pass, fail) => {
  if (pass + fail === 0) return { letter: '—', pct: null, color: 'rgba(244,234,213,0.4)' };
  const pct = Math.round((pass / (pass + fail)) * 100);
  const letter = pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : pct >= 60 ? 'D' : 'F';
  const color = pct >= 80 ? '#6b9e4e' : pct >= 70 ? '#d4a574' : '#c44b4b';
  return { letter, pct, color };
};

function PledgeHoleCard({ round, holeIdx }) {
  const [open, setOpen] = useState(false);
  const crit = TRIP.pledgeCriteria;
  const player = TRIP.pledge;
  const locked = !!EXTRAS.locks?.[round.id];
  const set = EXTRAS.pledge?.holes?.[round.id]?.[holeIdx] || {};
  const toggle = (id, v) => {
    if (locked) return;
    const cur = pledgeMark(round, holeIdx, id);
    // tapping the active choice clears it (falls back to any automatic mark)
    EXTRAS.patch('pledge', ['holes', round.id, holeIdx, id], cur === v && set[id] ? null : v);
  };
  const marks = crit.map((c) => pledgeMark(round, holeIdx, c.id));
  const p = marks.filter((m) => m === 'pass').length;
  const f = marks.filter((m) => m === 'fail').length;
  const swingsHere = TRIP.swingTimer
    ? Object.values(EXTRAS.swings?.[round.id] || {}).filter((t) => t.hole === holeIdx + 1).map((t) => t.secs)
    : [];

  return (
    <div style={{ marginTop: '10px', padding: '10px 12px', background: 'rgba(192, 144, 208, 0.07)', border: '1px solid rgba(192, 144, 208, 0.45)', borderRadius: '14px' }}>
      <button
        onClick={() => setOpen(!open)}
        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'transparent', border: 'none', padding: 0, color: 'inherit', marginBottom: open ? '6px' : 0 }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <PlayerAvatar player={player} size={20} />
          <span style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#c090d0', fontWeight: 700 }}>PLEDGE REVIEW · HOLE {holeIdx + 1}</span>
        </span>
        <span style={{ fontSize: '11px', fontWeight: 700, color: f > 0 ? '#c44b4b' : p > 0 ? '#6b9e4e' : 'rgba(244,234,213,0.4)' }}>
          {p + f === 0 ? 'not graded' : `${p}/${p + f}`}
          {f > 0 && !open && <span style={{ fontWeight: 400, opacity: 0.8 }}> · {crit.filter((c, i) => marks[i] === 'fail').map((c) => c.icon).join(' ')}</span>}
          <span style={{ opacity: 0.6, marginLeft: '6px' }}>{open ? '▲' : '▼'}</span>
        </span>
      </button>
      {open && crit.map((c, i) => {
        const m = marks[i];
        const auto = !set[c.id] && m;
        const byClock = c.id === 'swing' && !!swingClockMark(round, holeIdx);
        return (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 0', borderTop: i ? '1px solid rgba(192, 144, 208, 0.15)' : 'none' }}>
            <span style={{ width: '18px', textAlign: 'center' }}>{c.icon}</span>
            <span style={{ flex: 1, fontSize: '12px', color: m === 'fail' ? '#e07a5f' : '#f4ead5' }}>
              {c.label}
              {c.id === 'swing' && swingsHere.length > 0 && (
                <span style={{ fontSize: '10px', opacity: 0.7 }}> · {swingsHere.map((x) => x + 's').join(', ')}</span>
              )}
              {auto && !byClock && <span style={{ fontSize: '9px', opacity: 0.5 }}> · auto</span>}
            </span>
            {byClock ? (
              <span style={{ fontSize: '10px', fontWeight: 700, padding: '6px 8px', borderRadius: '10px', background: m === 'pass' ? 'rgba(107,158,78,0.25)' : 'rgba(196,75,75,0.3)', color: m === 'pass' ? '#8fc06e' : '#e07a5f' }}>
                ⏱ {m === 'pass' ? '✓' : '✗'} SHOT CLOCK
              </span>
            ) : ['pass', 'fail'].map((v) => {
              const on = m === v;
              const col = v === 'pass' ? '#6b9e4e' : '#c44b4b';
              return (
                <button
                  key={v}
                  onClick={() => toggle(c.id, v)}
                  disabled={locked}
                  style={{
                    width: '34px', height: '28px', borderRadius: '10px', fontSize: '13px', fontWeight: 700,
                    background: on ? col : 'transparent', border: '1px solid ' + col + '99',
                    color: on ? '#0a1f0f' : col, opacity: locked && !on ? 0.35 : 1,
                  }}
                >{v === 'pass' ? '✓' : '✗'}</button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// ---- Round votes: pledge/votes/<roundId>/<voter> = 'pass' | 'blackball'
// Every brother (not the pledge) votes once the round is finished. Majority decides the round;
// once every round has a verdict, the rounds decide the pledge.
const pledgeVoters = () => PLAYERS.filter((p) => p !== TRIP.pledge);
function roundVerdict(roundId) {
  const votes = EXTRAS.pledge?.votes?.[roundId] || {};
  const voters = pledgeVoters();
  const need = Math.floor(voters.length / 2) + 1;
  const pass = voters.filter((v) => votes[v] === 'pass').length;
  const ball = voters.filter((v) => votes[v] === 'blackball').length;
  const verdict = pass >= need ? 'pass' : ball >= need ? 'blackball' : null;
  return { votes, pass, ball, verdict, cast: pass + ball, need };
}
function pledgeStatus() {
  const results = ROUNDS.map((r) => roundVerdict(r.id).verdict);
  const passed = results.filter((v) => v === 'pass').length;
  const balled = results.filter((v) => v === 'blackball').length;
  const done = results.every(Boolean);
  const need = Math.floor(ROUNDS.length / 2) + 1; // e.g. 4 of 6 rounds
  // Clinched either way as soon as it's mathematically decided
  const status = passed >= need ? 'passed' : balled >= need ? 'failed' : !done ? 'pending' : passed > balled ? 'passed' : balled > passed ? 'failed' : 'hung';
  return { passed, balled, done, status, decided: passed + balled, need };
}
const roundFinished = (round, scores) => !!EXTRAS.locks?.[round.id] || getRoundProgress(round, scores) === (round.holes || 18);

function PledgeVoteCard({ round, scores }) {
  if (!TRIP.pledge) return null;
  const player = TRIP.pledge;
  const finished = roundFinished(round, scores);
  const { votes, pass, ball, verdict, cast } = roundVerdict(round.id);
  const voters = pledgeVoters();
  const vote = (voter, v) => {
    if (!finished) return;
    if (votes[voter] === v) { EXTRAS.patch('pledge', ['votes', round.id, voter], null); return; }
    const word = v === 'pass' ? 'PASS' : 'BLACKBALL';
    if (!confirm(voter + ': vote ' + word + ' on ' + player + ' for ' + round.name + '?')) return;
    const wasBalled = verdict === 'blackball';
    const wasFailed = pledgeStatus().status === 'failed';
    EXTRAS.patch('pledge', ['votes', round.id, voter], v);
    // "Sorry Marsh, it's just these 3": the photo comes out when he gets blackballed
    const sf = TRIP.pledgeFail;
    if (!sf || v !== 'blackball' || wasBalled) return;
    const after = { ...votes, [voter]: v };
    const balls = voters.filter((q) => after[q] === 'blackball').length;
    if (balls < Math.floor(voters.length / 2) + 1) return;
    const roundsBalled = ROUNDS.filter((r) => (r.id === round.id ? true : roundVerdict(r.id).verdict === 'blackball')).length;
    const out = !wasFailed && roundsBalled >= Math.floor(ROUNDS.length / 2) + 1;
    lastLocalCelebration = Date.now() + 3000;
    SFX.play('trombone');
    celebrate({ photo: sf.photo, title: out ? 'BLACKBALLED' : sf.title, sub: out ? `${sf.sub} For good.` : sf.sub, color: '#c44b4b', spotlight: true, ms: 5000 });
    pushNotify(`${round.id}-blackball`, `⚫ ${lbName(player)} got blackballed${out ? ' for good' : ''}`, `${sf.title}. ${sf.sub} · ${round.name}`);
  };
  const border = verdict === 'pass' ? '#6b9e4e' : verdict === 'blackball' ? '#c44b4b' : 'rgba(192, 144, 208, 0.6)';

  return (
    <div style={{ marginTop: '12px', padding: '12px', border: '1px solid ' + border, background: 'rgba(192, 144, 208, 0.07)', borderRadius: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
        <PlayerAvatar player={player} size={28} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#c090d0', fontWeight: 700 }}>PLEDGE VOTE · {round.name.toUpperCase()}</div>
          <div style={{ fontSize: '12px', opacity: 0.8 }}>
            {!finished ? 'Opens after the last hole' : verdict === 'pass' ? '✓ He survives this round' : verdict === 'blackball' ? '⚫ Blackballed this round' : cast + ' of ' + voters.length + ' votes in'}
          </div>
        </div>
        {finished && <div style={{ fontSize: '11px', fontWeight: 700 }}><span style={{ color: '#6b9e4e' }}>{pass}</span> – <span style={{ color: '#c44b4b' }}>{ball}</span></div>}
      </div>
      {voters.map((v) => (
        <div key={v} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 0', borderTop: '1px solid rgba(192, 144, 208, 0.15)', opacity: finished ? 1 : 0.4 }}>
          <PlayerAvatar player={v} size={22} />
          <span style={{ flex: 1, fontSize: '13px' }}>{v}</span>
          {['pass', 'blackball'].map((choice) => {
            const on = votes[v] === choice;
            const col = choice === 'pass' ? '#6b9e4e' : '#c44b4b';
            return (
              <button
                key={choice}
                onClick={() => vote(v, choice)}
                disabled={!finished}
                style={{
                  padding: '6px 10px', borderRadius: '10px', fontSize: '10px', letterSpacing: '0.4px', fontWeight: 700,
                  background: on ? col : 'transparent', border: '1px solid ' + col + '99', color: on ? '#0a1f0f' : col,
                }}
              >{choice === 'pass' ? 'PASS' : 'BLACKBALL'}</button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function PledgeTracker({ player, pledge, savePledge }) {
  const tally = pledgeTally();
  const overall = pledgeGrade(tally.pass, tally.fail);
  const st = pledgeStatus();
  const verdict = st.status;

  const verdictStyle = {
    pending: { color: '#c090d0', label: 'PLEDGING' },
    passed: { color: '#6b9e4e', label: 'BROTHER · PASSED' },
    failed: { color: '#c44b4b', label: 'BLACKBALLED' },
    hung: { color: '#d4a574', label: 'HUNG JURY' },
  }[verdict];

  return (
    <div style={{
      marginBottom: '16px',
      padding: '14px',
      background: 'rgba(192, 144, 208, 0.07)',
      border: `1px solid ${verdictStyle.color}`,
      borderRadius: '14px',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <PlayerAvatar player={player} size={30} showBorder />
          <div>
            <div style={{ fontSize: '9px', letterSpacing: '1.2px', color: '#c090d0', fontWeight: 700 }}>PLEDGE WATCH</div>
            <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '16px' }}>{player}</div>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: verdictStyle.color, fontWeight: 700 }}>{verdictStyle.label}</div>
          <div style={{ fontSize: '9px', opacity: 0.6, marginTop: '2px' }}>{tally.holes} hole{tally.holes === 1 ? '' : 's'} graded</div>
        </div>
      </div>

      {tally.holes === 0 ? (
        <div style={{ fontSize: '11px', opacity: 0.6, fontStyle: 'italic', textAlign: 'center', padding: '4px 0 8px' }}>
          Grade him on every hole: pace, picking up, shot clock, etiquette, attitude. Report card builds here.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '6px 0 10px' }}>
            <div style={{ fontFamily: '"Fraunces", Georgia, serif', fontSize: '52px', lineHeight: 1, color: overall.color, width: '56px', textAlign: 'center' }}>{overall.letter}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '12px' }}>{overall.pct}% of checks passed</div>
              <div style={{ fontSize: '10px', opacity: 0.6, marginTop: '2px' }}>
                {tally.pass} ✓ · {tally.fail} ✗
                {tally.worst && tally.worst.fails > 0 && <> · worst: {tally.worst.round.name} #{tally.worst.hole} ({tally.worst.fails}✗)</>}
              </div>
            </div>
          </div>
          {(TRIP.pledgeCriteria || []).map((c) => {
            const b = tally.byCrit[c.id];
            const g = pledgeGrade(b.pass, b.fail);
            const total = b.pass + b.fail;
            return (
              <div key={c.id} style={{ display: 'grid', gridTemplateColumns: '18px 1fr 70px 34px', gap: '6px', alignItems: 'center', padding: '3px 0' }}>
                <span style={{ textAlign: 'center', fontSize: '12px' }}>{c.icon}</span>
                <span style={{ fontSize: '11px', opacity: 0.85 }}>{c.label}</span>
                <div style={{ height: '6px', borderRadius: '3px', background: 'rgba(244,234,213,0.1)', overflow: 'hidden' }}>
                  {total > 0 && <div style={{ width: g.pct + '%', height: '100%', background: g.color }} />}
                </div>
                <span style={{ fontSize: '11px', fontWeight: 700, color: g.color, textAlign: 'right' }}>{total ? g.pct + '%' : '—'}</span>
              </div>
            );
          })}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '10px' }}>
            {ROUNDS.filter((rd) => tally.byRound[rd.id]).map((rd) => {
              const b = tally.byRound[rd.id];
              const g = pledgeGrade(b.pass, b.fail);
              return (
                <div key={rd.id} style={{ padding: '4px 8px', borderRadius: '10px', background: 'rgba(0,0,0,0.25)', fontSize: '10px' }}>
                  {rd.name} <span style={{ opacity: 0.55 }}>{rd.day.split(' ')[0].slice(0, 3)}</span> <b style={{ color: g.color }}>{g.letter}</b>
                </div>
              );
            })}
          </div>
        </>
      )}

      <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid rgba(192, 144, 208, 0.25)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
          <span style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#c090d0', fontWeight: 700 }}>ROUND VOTES</span>
          <span style={{ fontSize: '11px' }}>
            <b style={{ color: '#6b9e4e' }}>{st.passed} pass</b> · <b style={{ color: '#c44b4b' }}>{st.balled} blackball</b>
            <span style={{ opacity: 0.5 }}> · {ROUNDS.length - st.decided} to go</span>
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${ROUNDS.length}, 1fr)`, gap: '4px' }}>
          {ROUNDS.map((rd) => {
            const v = roundVerdict(rd.id).verdict;
            return (
              <div key={rd.id} title={rd.name} style={{
                textAlign: 'center', padding: '6px 0', borderRadius: '10px', fontSize: '12px', fontWeight: 700,
                background: v === 'pass' ? 'rgba(107, 158, 78, 0.3)' : v === 'blackball' ? 'rgba(196, 75, 75, 0.35)' : 'rgba(0,0,0,0.25)',
                color: v === 'pass' ? '#8fc06e' : v === 'blackball' ? '#e07a5f' : 'rgba(244,234,213,0.35)',
              }}>
                {v === 'pass' ? '✓' : v === 'blackball' ? '⚫' : '·'}
                <div style={{ fontSize: '8px', fontWeight: 400, opacity: 0.7 }}>{rd.day.split(' ')[0].slice(0, 3)}</div>
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', marginBottom: '4px' }}>
            <span style={{ opacity: 0.75 }}>Road to Herbtown</span>
            <span style={{ fontWeight: 700, color: st.passed >= st.need ? '#6b9e4e' : '#f4ead5' }}>{Math.min(st.passed, st.need)} / {st.need} rounds passed</span>
          </div>
          <div style={{ height: '8px', borderRadius: '4px', background: 'rgba(244,234,213,0.1)', overflow: 'hidden', display: 'flex' }}>
            <div style={{ width: (Math.min(st.passed, st.need) / st.need) * 100 + '%', background: '#6b9e4e' }} />
          </div>
          <div style={{ fontSize: '9px', opacity: 0.55, textAlign: 'center', marginTop: '6px', fontStyle: 'italic' }}>
            {verdict === 'passed' ? "He's in. Welcome to Herbtown."
              : verdict === 'failed' ? 'Blackballed in ' + st.balled + ' rounds. Thanks for coming.'
              : verdict === 'hung' ? 'Split down the middle. Brothers decide over drinks.'
              : 'Frosty, Herby & Carlos vote after every round · ' + st.need + ' passes gets him in, ' + st.need + ' blackballs sends him home'}
          </div>
        </div>
      </div>
    </div>
  );
}

function getRoundProgress(round, scores) {
  const roundScores = scores[round.id] || {};
  let completed = 0;
  for (let h = 0; h < round.holes; h++) {
    const holeScores = roundScores[h] || {};
    if (PLAYERS.every((p) => holeScores[p] != null && holeScores[p] !== '')) {
      completed++;
    }
  }
  return completed;
}

// ============= LIVE TRACKER =============
function LiveTracker({ scores, setRoundIdx, setView }) {
  // Find the "current" round: first round with any scores that isn't fully complete,
  // or the most recently-touched incomplete round.
  let activeRoundIdx = -1;
  let activeRound = null;
  let currentHole = 0;

  for (let i = 0; i < ROUNDS.length; i++) {
    const r = ROUNDS[i];
    const rs = scores[r.id] || {};
    const hasAnyScore = Object.keys(rs).length > 0;
    const completed = getRoundProgress(r, scores);
    if (hasAnyScore && completed < r.holes) {
      activeRoundIdx = i;
      activeRound = r;
      // Find first hole without all 3 scores
      for (let h = 0; h < r.holes; h++) {
        const hs = rs[h] || {};
        if (!PLAYERS.every((p) => hs[p] != null && hs[p] !== '')) {
          currentHole = h;
          break;
        }
      }
      break;
    }
  }

  // If no in-progress round, nothing to show
  if (!activeRound) return null;

  const roundScores = scores[activeRound.id] || {};

  // Running total scores per player (through most recent completed hole)
  const running = {};
  const holesCompleted = {};
  PLAYERS.forEach((p) => {
    running[p] = 0;
    holesCompleted[p] = 0;
    for (let h = 0; h < activeRound.holes; h++) {
      const s = roundScores[h]?.[p];
      if (s != null && s !== '') {
        const n = parseInt(s, 10);
        if (!isNaN(n)) {
          running[p] += n;
          holesCompleted[p] += 1;
        }
      }
    }
  });

  // Par through the number of holes they've played
  const parThrough = (p) => {
    let par = 0;
    for (let h = 0; h < holesCompleted[p]; h++) {
      par += activeRound.pars[h] || 0;
    }
    return par;
  };

  return (
    <div
      onClick={() => { setRoundIdx(activeRoundIdx); setView('round'); }}
      style={{
        marginBottom: '14px',
        padding: '14px',
        background: 'rgba(107, 158, 78, 0.08)',
        border: '1px solid #6b9e4e',
        borderRadius: '14px',
        cursor: 'pointer',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="pulse-dot" style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#6b9e4e', display: 'inline-block' }}></span>
          <div>
            <div style={{ fontSize: '9px', letterSpacing: '1.2px', color: '#6b9e4e', fontWeight: 700 }}>LIVE NOW</div>
            <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '15px', color: '#f4ead5' }}>{activeRound.name}</div>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '9px', letterSpacing: '0.8px', opacity: 0.6 }}>HOLE</div>
          <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '26px', color: '#d4a574', lineHeight: 1 }}>
            {currentHole + 1}
          </div>
        </div>
      </div>

      {/* Per-player running line */}
      <div style={{ display: 'grid', gridTemplateColumns: teamSplit(activeRound) != null ? `repeat(${teamSplit(activeRound)}, 1fr) 14px repeat(${PLAYERS.length - teamSplit(activeRound)}, 1fr)` : `repeat(${PLAYERS.length}, 1fr)`, gap: '8px', fontSize: '10px' }}>
        {teamOrder(activeRound).map((p, colIdx) => {
          const score = running[p];
          const par = parThrough(p);
          const toPar = score - par;
          const toParLabel = holesCompleted[p] === 0 ? '—' : (toPar === 0 ? 'E' : (toPar > 0 ? `+${toPar}` : `${toPar}`));
          const toParColor = toPar < 0 ? '#6b9e4e' : (toPar > 0 ? '#c44b4b' : '#d4a574');
          return (
            <React.Fragment key={p}>
            {colIdx === teamSplit(activeRound) && <div style={{ alignSelf: 'center', textAlign: 'center', fontSize: '9px', fontWeight: 700, opacity: 0.5 }}>vs</div>}
            <div key={p} style={{ padding: '6px', background: 'rgba(0,0,0,0.25)', borderRadius: '14px', textAlign: 'center' }}>
              <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '11px', color: '#d4a574', marginBottom: '2px' }}>{lbName(p)}</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: toParColor, lineHeight: 1 }}>{toParLabel}</div>
              <div style={{ fontSize: '9px', opacity: 0.55, marginTop: '2px' }}>
                {holesCompleted[p] === 0 ? 'not yet' : `thru ${holesCompleted[p]}`}
              </div>
            </div>
          </React.Fragment>
          );
        })}
      </div>

      <div style={{ marginTop: '8px', fontSize: '9px', opacity: 0.55, textAlign: 'center', letterSpacing: '0.4px' }}>
        TAP TO VIEW ROUND
      </div>
    </div>
  );
}

// ============= TRIP STANDINGS =============
function TripStandings({ scores, snakes, ctp, sideBets, locks, predictions }) {
  const { totals, tripComplete } = computeTripTotals(scores, snakes, ctp, sideBets, locks, predictions);
  const maxTotal = Math.max(...PLAYERS.map((p) => totals[p].total));

  return (
    <div style={{
      background: 'rgba(244, 234, 213, 0.04)',
      border: '1px solid rgba(212, 165, 116, 0.3)',
      padding: '16px 14px',
      marginBottom: '20px',
      borderRadius: '14px',
    }}>
      <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '12px', textAlign: 'center' }}>
        THE STANDINGS
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '0.9fr 0.5fr 0.5fr 0.4fr 0.4fr 0.45fr 0.7fr', gap: '4px', fontSize: '9px', opacity: 0.55, letterSpacing: '0.4px', marginBottom: '6px', padding: '0 2px' }}>
        <div>PLAYER</div>
        <div style={{ textAlign: 'center' }}>{RULES.strokeFormat === 'nassau' ? 'NASSAU' : 'STROKE'}</div>
        <div style={{ textAlign: 'center' }}>MATCH</div>
        <div style={{ textAlign: 'center' }}>🐍</div>
        <div style={{ textAlign: 'center' }}>⛳</div>
        <div style={{ textAlign: 'center' }}>⚡</div>
        <div style={{ textAlign: 'right' }}>TOTAL</div>
      </div>
      {PLAYERS.map((p, idx) => {
        const t = totals[p];
        const leader = t.total === maxTotal && maxTotal !== 0;
        return (
          <div key={p} style={{
            display: 'grid',
            gridTemplateColumns: '0.9fr 0.5fr 0.5fr 0.4fr 0.4fr 0.45fr 0.7fr',
            gap: '4px',
            padding: '9px 2px',
            borderBottom: idx < PLAYERS.length - 1 ? '1px solid rgba(212, 165, 116, 0.15)' : 'none',
            alignItems: 'center',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {leader && <Crown size={11} style={{ color: '#d4a574', flexShrink: 0 }} />}
              <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '14px' }}>{lbName(p)}</span>
            </div>
            <div style={{ textAlign: 'center', fontSize: '11px', color: t.stroke >= 0 ? '#6b9e4e' : '#c44b4b' }}>
              {t.stroke >= 0 ? '+' : ''}{t.stroke}
            </div>
            <div style={{ textAlign: 'center', fontSize: '11px', color: (tripComplete ? t.match : t.matchPoints) >= 0 ? '#6b9e4e' : '#c44b4b' }}>
              {tripComplete
                ? `${t.match >= 0 ? '+' : ''}${t.match}`
                : `${t.matchPoints >= 0 ? '+' : ''}${t.matchPoints}p`}
            </div>
            <div style={{ textAlign: 'center', fontSize: '11px', color: t.snake >= 0 ? '#6b9e4e' : '#c44b4b' }}>
              {t.snake >= 0 ? '+' : ''}{t.snake}
            </div>
            <div style={{ textAlign: 'center', fontSize: '11px', color: t.ctp >= 0 ? '#6b9e4e' : '#c44b4b' }}>
              {t.ctp >= 0 ? '+' : ''}{t.ctp}
            </div>
            <div style={{ textAlign: 'center', fontSize: '11px', color: t.side >= 0 ? '#6b9e4e' : '#c44b4b' }}>
              {t.side >= 0 ? '+' : ''}{t.side}
            </div>
            <div style={{ textAlign: 'right', fontSize: '14px', fontWeight: 700, color: t.total >= 0 ? '#6b9e4e' : '#c44b4b' }}>
              {t.total >= 0 ? '+' : ''}${t.total}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function computeTripTotals(scores, snakes, ctp, sideBets, locks, predictions) {
  const tripComplete = ROUNDS.every((r) => !!locks?.[r.id]);
  const totals = {};
  PLAYERS.forEach((p) => { totals[p] = { stroke: 0, match: 0, snake: 0, ctp: 0, side: 0, prediction: 0, total: 0, matchPoints: 0, calcutta: 0 }; });

  // Pairwise debts: debts[from][to] = amount from owes to (positive)
  const debts = {};
  PLAYERS.forEach((p) => {
    debts[p] = {};
    PLAYERS.forEach((q) => { if (p !== q) debts[p][q] = 0; });
  });

  ROUNDS.forEach((round) => {
    const r = computeRoundResults(round, scores, snakes, ctp);
    PLAYERS.forEach((p) => {
      totals[p].stroke += r.strokePayouts[p] || 0;
      // Match $ only counted in totals once entire trip is complete (locked)
      if (tripComplete) totals[p].match += r.matchPayouts[p] || 0;
      totals[p].snake += r.snakePayouts[p] || 0;
      totals[p].ctp += r.ctpPayouts?.[p] || 0;
      totals[p].matchPoints += r.matchPoints[p] || 0;
    });

    const addDebts = (list) => list.forEach(({ from, to, amount }) => { debts[from][to] += amount; });
    addDebts(r.strokeDebts);
    // Match play money only flows into settlements once the entire trip is locked
    if (tripComplete) addDebts(r.matchDetails);
    addDebts(r.snakeDebts);
    addDebts(r.ctpDebts);

    // Predictions: settles when round is fully scored. Closest gross wins, $20 from each loser.
    const pred = computeRoundPrediction(round, scores, predictions);
    if (pred.settled) {
      PLAYERS.forEach((p) => {
        totals[p].prediction += pred.payouts[p] || 0;
      });
      // Pairwise: each loser pays $20 split among winners
      const losers = PLAYERS.filter((p) => !pred.winners.includes(p));
      const winners = pred.winners;
      losers.forEach((loser) => {
        winners.forEach((winner) => {
          debts[loser][winner] += PREDICTION_VALUE / winners.length;
        });
      });
    }
  });

  // Side bets: iterate every hole, apply winner-takes-amount to pairwise
  Object.keys(sideBets || {}).forEach((roundId) => {
    const roundBets = sideBets[roundId] || {};
    Object.keys(roundBets).forEach((holeIdx) => {
      const bets = roundBets[holeIdx] || [];
      bets.forEach((bet) => {
        if (!bet.winner) return;
        if (!PLAYERS.includes(bet.winner)) return;
        if (isCostBet(bet)) return; // trip costs settle through the expenses, not golf money
        const betType = bet.type || '1v1';
        if (betType === 'everyone') {
          const players = (bet.players || PLAYERS).filter((p) => PLAYERS.includes(p));
          const losers = players.filter((p) => p !== bet.winner);
          losers.forEach((loser) => {
            debts[loser][bet.winner] += bet.amount;
            totals[loser].side -= bet.amount;
          });
          totals[bet.winner].side += bet.amount * losers.length;
        } else {
          const loser = bet.winner === bet.player1 ? bet.player2 : bet.player1;
          if (!PLAYERS.includes(loser)) return;
          debts[loser][bet.winner] += bet.amount;
          totals[bet.winner].side += bet.amount;
          totals[loser].side -= bet.amount;
        }
      });
    });
  });

  // Marsh over/under picks + gator over/under (side action)
  ROUNDS.forEach((round) => {
    [...computeOUDebts(round, scores), ...computeGatorDebts(round, scores)].forEach(({ from, to, amount }) => {
      debts[from][to] += amount;
      totals[from].side -= amount;
      totals[to].side += amount;
    });
  });

  // Calcutta: ranked on everything else, paid out once the whole trip is locked
  if (tripComplete && calcuttaCfg() && Object.keys(EXTRAS.calcutta?.lots || {}).length) {
    const pre = Object.fromEntries(PLAYERS.map((p) => [p, totals[p].stroke + totals[p].match + totals[p].snake + totals[p].ctp + totals[p].side + totals[p].prediction]));
    const res = calcuttaResult(pre);
    calcuttaDebts(res.net).forEach(({ from, to, amount }) => { debts[from][to] += amount; });
    PLAYERS.forEach((p) => { totals[p].calcutta = res.net[p]; totals[p].side += res.net[p]; });
  }

  PLAYERS.forEach((p) => {
    totals[p].total = totals[p].stroke + totals[p].match + totals[p].snake + totals[p].ctp + totals[p].side + totals[p].prediction;
    totals[p].stroke = Math.round(totals[p].stroke);
    totals[p].match = Math.round(totals[p].match);
    totals[p].snake = Math.round(totals[p].snake);
    totals[p].ctp = Math.round(totals[p].ctp);
    totals[p].side = Math.round(totals[p].side);
    totals[p].prediction = Math.round(totals[p].prediction);
    totals[p].total = Math.round(totals[p].total);
  });

  // Simplify: if both A→B and B→A, net them
  const netDebts = {};
  PLAYERS.forEach((p) => {
    netDebts[p] = {};
    PLAYERS.forEach((q) => { if (p !== q) netDebts[p][q] = 0; });
  });
  for (let i = 0; i < PLAYERS.length; i++) {
    for (let j = i + 1; j < PLAYERS.length; j++) {
      const a = PLAYERS[i], b = PLAYERS[j];
      const aToB = debts[a][b] || 0;
      const bToA = debts[b][a] || 0;
      const net = aToB - bToA;
      if (net > 0) netDebts[a][b] = net;
      else if (net < 0) netDebts[b][a] = -net;
    }
  }

  return { totals, debts, netDebts, tripComplete };
}

// ============= ROUND VIEW =============
function RoundView({ round, roundIdx, scores, snakes, ctp, sideBets, locks, predictions, saveScores, saveSnakes, saveCtp, saveSideBets, saveLocks, savePredictions, patch, setView, setRoundIdx }) {
  const [currentHole, setCurrentHole] = useState(0);
  const [showSideBetModal, setShowSideBetModal] = useState(false);
  const [showScorecard, setShowScorecard] = useState(false);
  const [showPredictionModal, setShowPredictionModal] = useState(false);
  const roundScores = scores[round.id] || {};
  const roundSnakes = snakes[round.id] || {};
  const roundCtp = ctp[round.id] || {};
  const roundSideBets = sideBets[round.id] || {};
  const roundPredictions = predictions?.[round.id] || {};
  const isLocked = !!locks?.[round.id];

  // On standard rounds (not Cliffhangers) prompt for predictions when first arriving on hole 1
  // and predictions haven't been entered yet
  const allPredicted = PLAYERS.every((p) => roundPredictions[p] != null);
  useEffect(() => {
    if (
      round.type === 'standard' &&
      !isLocked &&
      !allPredicted &&
      currentHole === 0 &&
      Object.keys(roundScores).length === 0
    ) {
      // Show modal automatically after a short delay so the round page renders first
      const t = setTimeout(() => setShowPredictionModal(true), 400);
      return () => clearTimeout(t);
    }
  }, [round.id, currentHole, allPredicted, isLocked]);

  const submitPredictions = (preds) => {
    if (isLocked) return;
    patch('predictions', [round.id], preds);
  };

  // Round is complete when all holes have all 3 player scores
  const roundComplete = (() => {
    for (let h = 0; h < round.holes; h++) {
      const hs = roundScores[h] || {};
      if (!PLAYERS.every((p) => hs[p] != null && hs[p] !== '')) return false;
    }
    return true;
  })();

  const toggleLock = async () => {
    if (isLocked) {
      if (!confirm('Unlock this round? Scores will become editable again.')) return;
      const newLocks = { ...locks };
      delete newLocks[round.id];
      await saveLocks(newLocks);
    } else {
      if (!confirm('Lock in this round? No more edits will be allowed (can be unlocked if needed).')) return;
      await saveLocks({ ...locks, [round.id]: true });
      announce('done', null, 0, round);
    }
  };

  useEffect(() => {
    for (let h = 0; h < round.holes; h++) {
      const hs = roundScores[h] || {};
      if (!PLAYERS.every((p) => hs[p] != null && hs[p] !== '')) {
        setCurrentHole(h);
        return;
      }
    }
    setCurrentHole(round.holes - 1);
  }, [round.id]);

  // Pop-ups wait until everyone's score is in and the tapping has stopped, then the hole gets one.
  const latest = useRef({});
  latest.current = { scores, snakes };
  const told = useRef({}); // roundId-hole -> { ids: moments already shown, timer }
  const queueHole = (holeIdx, wait = 2500) => {
    const key = `${round.id}-${holeIdx}`;
    const tripId = TRIP.id;
    const now = () => holeMoments(round, holeIdx, latest.current.scores[round.id]?.[holeIdx], latest.current.snakes[round.id]?.[holeIdx]);
    const t = (told.current[key] = told.current[key] || { ids: new Set(), timer: null });
    if (!t.timer) now().forEach((m) => t.ids.add(m.id)); // already on the card before this edit
    clearTimeout(t.timer);
    lastLocalCelebration = Date.now() + wait; // this phone gets the full-screen moment, not the toast
    t.timer = setTimeout(() => {
      t.timer = null;
      if (TRIP.id !== tripId) return;
      const fresh = now().filter((m) => !t.ids.has(m.id));
      fresh.forEach((m) => t.ids.add(m.id));
      showHoleMoments(round, holeIdx, fresh);
    }, wait);
  };
  queueHoleMoments = queueHole;

  const setHoleScore = (holeIdx, player, value) => {
    if (isLocked) return;
    queueHole(holeIdx);
    patch('scores', [round.id, holeIdx, player], value);
  };

  const toggleSnake = (holeIdx, player) => {
    if (isLocked) return;
    // Normalize current value to array (handles legacy string entries)
    const current = snakes[round.id]?.[holeIdx];
    let arr = Array.isArray(current) ? [...current] : (current ? [current] : []);
    queueHole(holeIdx);
    arr = arr.includes(player) ? arr.filter((p) => p !== player) : [...arr, player];
    patch('snakes', [round.id, holeIdx], arr);
  };

  const setCtpWinner = (holeIdx, player) => {
    if (isLocked) return;
    patch('ctp', [round.id, holeIdx], ctp[round.id]?.[holeIdx] === player ? null : player);
  };

  const clearHole = (holeIdx) => {
    if (isLocked) return;
    if (!confirm(`Clear all scores for hole ${holeIdx + 1}? (Snakes, CTP, and side bets on this hole will also be cleared.)`)) return;
    ['scores', 'snakes', 'ctp', 'sideBets', 'ou'].forEach((key) => patch(key, [round.id, holeIdx], null));
  };

  const addSideBet = (holeIdx, bet) => {
    if (isLocked) return;
    // bet = { player1, player2, amount, winner: null }
    const betWithId = { ...bet, id: Date.now().toString() };
    const existing = sideBets[round.id]?.[holeIdx] || [];
    patch('sideBets', [round.id, holeIdx], [...existing, betWithId]);
  };

  const setSideBetWinner = (holeIdx, betId, winner) => {
    if (isLocked) return;
    const existing = sideBets[round.id]?.[holeIdx];
    if (!existing) return;
    patch('sideBets', [round.id, holeIdx], existing.map((b) =>
      b.id === betId ? { ...b, winner: b.winner === winner ? null : winner } : b
    ));
  };

  const removeSideBet = (holeIdx, betId) => {
    if (isLocked) return;
    const existing = sideBets[round.id]?.[holeIdx];
    if (!existing) return;
    patch('sideBets', [round.id, holeIdx], existing.filter((b) => b.id !== betId));
  };

  const results = computeRoundResults(round, scores, snakes, ctp);
  const teams = round.type === 'standard' && RULES.matchFormat === '2v1' ? generateTeams(round.id) : null;

  return (
    <div className="fade-in safe-top" style={{ paddingLeft: '14px', paddingRight: '14px', paddingBottom: '120px', maxWidth: '500px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <button
          onClick={() => setView('home')}
          style={{
            padding: '7px 10px',
            background: 'transparent',
            border: '1px solid rgba(212, 165, 116, 0.3)',
            color: '#d4a574',
            borderRadius: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '10px',
            letterSpacing: '0.8px',
          }}
        >
          <ChevronLeft size={13} /> BACK
        </button>
        <AwakeToggle />
        <div style={{ flex: 1 }}></div>
        <button
          onClick={() => roundIdx > 0 && setRoundIdx(roundIdx - 1)}
          disabled={roundIdx === 0}
          style={{ padding: '6px', background: 'transparent', border: 'none', color: '#d4a574', opacity: roundIdx === 0 ? 0.2 : 1 }}
        >
          <ChevronLeft size={16} />
        </button>
        <span style={{ fontSize: '10px', letterSpacing: '0.8px', opacity: 0.6 }}>{roundIdx + 1}/{ROUNDS.length}</span>
        <button
          onClick={() => roundIdx < ROUNDS.length - 1 && setRoundIdx(roundIdx + 1)}
          disabled={roundIdx === ROUNDS.length - 1}
          style={{ padding: '6px', background: 'transparent', border: 'none', color: '#d4a574', opacity: roundIdx === ROUNDS.length - 1 ? 0.2 : 1 }}
        >
          <ChevronRight size={16} />
        </button>
      </div>

      {/* Title */}
      <div style={{ marginBottom: '16px', textAlign: 'center' }}>
        <div style={{ fontSize: '9px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '2px' }}>{round.day.toUpperCase()}</div>
        <h2 style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '28px', margin: 0, color: '#f4ead5' }}>
          {round.name}
        </h2>
        {round.type === 'standard' && RULES.matchFormat === '2v2' && round.teams && (
          <div style={{ fontSize: '11px', marginTop: '6px', letterSpacing: '0.4px' }}>
            <span style={{ color: '#d4a574' }}>{round.teams[0].map(lbName).join(' + ')}</span>
            <span style={{ opacity: 0.5 }}> vs </span>
            <span style={{ color: '#d4a574' }}>{round.teams[1].map(lbName).join(' + ')}</span>
          </div>
        )}
        {round.type === 'standard' && RULES.matchFormat === '2v1' && teams && (
          <div style={{ fontSize: '10px', marginTop: '6px', opacity: 0.55, letterSpacing: '0.4px' }}>
            Solo rotation: {teams[0]} → {teams[1]} → {teams[2]}
          </div>
        )}
        {round.type === 'cliffhangers' && (
          <div style={{ fontSize: '10px', marginTop: '6px', opacity: 0.55, letterSpacing: '0.4px' }}>
            No handicaps · CTP per hole · Snakes · Overall strokes
          </div>
        )}
      </div>

      {/* Lock banner */}
      {isLocked && (
        <div style={{
          padding: '12px',
          marginBottom: '10px',
          background: 'rgba(212, 165, 116, 0.15)',
          border: '2px solid #d4a574',
          borderRadius: '14px',
          textAlign: 'center',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
        }}>
          <Lock size={18} style={{ color: '#d4a574' }} />
          <div>
            <div style={{ fontSize: '11px', letterSpacing: '1.2px', color: '#d4a574', fontWeight: 700 }}>ROUND LOCKED</div>
            <div style={{ fontSize: '9px', opacity: 0.7, letterSpacing: '0.4px', marginTop: '2px' }}>No more edits allowed</div>
          </div>
        </div>
      )}

      {/* View Full Scorecard button */}
      <button
        onClick={() => setShowScorecard(true)}
        style={{
          width: '100%',
          padding: '10px',
          marginBottom: '10px',
          background: 'rgba(212, 165, 116, 0.12)',
          border: '1px solid rgba(212, 165, 116, 0.5)',
          color: '#d4a574',
          borderRadius: '14px',
          fontSize: '10px',
          letterSpacing: '0.8px',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
        }}
      >
        <Grid3x3 size={13} /> VIEW FULL SCORECARD
      </button>

      <HoleStrip round={round} currentHole={currentHole} setCurrentHole={setCurrentHole} roundScores={roundScores} />

      {currentHole === round.holes && round.has19thHole ? (
        <Hole19thCard
          round={round}
          holeIdx={currentHole}
          roundSideBets={roundSideBets}
          setShowSideBetModal={setShowSideBetModal}
          setSideBetWinner={setSideBetWinner}
          removeSideBet={removeSideBet}
        />
      ) : (
        <div
          onTouchStart={(e) => { if (e.target.closest('[data-noswipe]')) return; const t = e.touches[0]; e.currentTarget.dataset.sx = t.clientX; e.currentTarget.dataset.sy = t.clientY; }}
          onTouchEnd={(e) => {
            const el = e.currentTarget;
            if (!el.dataset.sx) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - Number(el.dataset.sx), dy = t.clientY - Number(el.dataset.sy);
            delete el.dataset.sx;
            if (Math.abs(dx) < 70 || Math.abs(dy) > 45) return;
            const lastIdx = round.has19thHole ? round.holes : round.holes - 1;
            if (dx < 0 && currentHole < lastIdx) setCurrentHole(currentHole + 1);
            if (dx > 0 && currentHole > 0) setCurrentHole(currentHole - 1);
          }}
        >
        <HoleCard
          round={round}
          holeIdx={currentHole}
          roundScores={roundScores}
          roundSnakes={roundSnakes}
          roundCtp={roundCtp}
          roundSideBets={roundSideBets}
          setHoleScore={setHoleScore}
          toggleSnake={toggleSnake}
          setCtpWinner={setCtpWinner}
          clearHole={clearHole}
          setShowSideBetModal={setShowSideBetModal}
          setSideBetWinner={setSideBetWinner}
          removeSideBet={removeSideBet}
          teams={teams}
        />
        </div>
      )}

      {showSideBetModal && (
        <SideBetModal
          holeIdx={currentHole}
          round={round}
          roundScores={scores[round.id]}
          onAdd={(bet) => { addSideBet(currentHole, bet); setShowSideBetModal(false); }}
          onClose={() => setShowSideBetModal(false)}
        />
      )}

      {showPredictionModal && (
        <PredictionModal
          round={round}
          existing={roundPredictions}
          onSubmit={(preds) => { submitPredictions(preds); setShowPredictionModal(false); }}
          onClose={() => setShowPredictionModal(false)}
        />
      )}

      {showScorecard && (
        <ScorecardModal
          round={round}
          roundScores={roundScores}
          roundSnakes={roundSnakes}
          roundCtp={roundCtp}
          results={results}
          onJumpToHole={(h) => { setCurrentHole(h); setShowScorecard(false); }}
          onClose={() => setShowScorecard(false)}
        />
      )}

      {/* Nav */}
      <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
        <button
          onClick={() => currentHole > 0 && setCurrentHole(currentHole - 1)}
          disabled={currentHole === 0}
          style={{
            flex: 1, padding: '14px',
            background: 'transparent',
            border: '1px solid rgba(212, 165, 116, 0.3)',
            color: '#d4a574', borderRadius: '14px',
            opacity: currentHole === 0 ? 0.3 : 1,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
            fontSize: '11px', letterSpacing: '0.8px',
          }}
        >
          <ChevronLeft size={14} /> PREV
        </button>
        {(() => {
          // Determine final navigable hole index (18 or 19 if has19thHole)
          const lastIdx = round.has19thHole ? round.holes : round.holes - 1;
          // On hole 18 + round complete + has 19th hole + not yet on 19th → "GO TO 19TH"
          if (currentHole === round.holes - 1 && roundComplete && round.has19thHole && !isLocked) {
            return (
              <button
                onClick={() => setCurrentHole(round.holes)}
                style={{
                  flex: 1, padding: '14px',
                  background: '#c090d0',
                  border: '2px solid #c090d0',
                  color: '#0a1f0f', borderRadius: '14px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  fontSize: '11px', letterSpacing: '0.8px', fontWeight: 700,
                }}
              >
                19TH HOLE <ChevronRight size={14} />
              </button>
            );
          }
          // On final hole + round complete + not locked → "COMPLETE ROUND"
          if (currentHole === lastIdx && roundComplete && !isLocked) {
            return (
              <button
                onClick={toggleLock}
                style={{
                  flex: 1, padding: '14px',
                  background: '#6b9e4e',
                  border: '2px solid #6b9e4e',
                  color: '#0a1f0f', borderRadius: '14px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  fontSize: '11px', letterSpacing: '0.8px', fontWeight: 700,
                }}
              >
                <Lock size={14} /> COMPLETE ROUND
              </button>
            );
          }
          // Default: NEXT HOLE
          return (
            <button
              onClick={() => currentHole < lastIdx && setCurrentHole(currentHole + 1)}
              disabled={currentHole === lastIdx}
              style={{
                flex: 1, padding: '14px',
                background: '#d4a574',
                border: '1px solid #d4a574',
                color: '#0a1f0f', borderRadius: '14px',
                opacity: currentHole === lastIdx ? 0.3 : 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                fontSize: '11px', letterSpacing: '0.8px', fontWeight: 700,
              }}
            >
              NEXT HOLE <ChevronRight size={14} />
            </button>
          );
        })()}
      </div>

      {TRIP.swingTimer && <SwingTimer round={round} currentHole={currentHole} />}

      {gatorCfg() && <GatorCard round={round} scores={scores} />}
      {bragCfg() && <BragCard round={{ ...round, _hole: currentHole + 1 }} />}

      {ghinEnabled() && <GhinCard round={round} scores={scores} />}

      {TRIP.pledge && <PledgeVoteCard round={round} scores={scores} />}

      <RoundSummary
        round={round}
        results={results}
        roundSideBets={roundSideBets}
        scores={scores}
        predictions={predictions}
        onEditPredictions={() => setShowPredictionModal(true)}
        isLocked={isLocked}
      />

      <RecapButton round={round} scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} />

      {/* Awards moved here — below score entry to keep inputs stable */}
      <AwardsBanner round={round} scores={scores} snakes={snakes} ctp={ctp} />

      {/* Lock In Round button (only if round is complete) */}
      {(roundComplete || isLocked) && (
        <button
          onClick={toggleLock}
          style={{
            width: '100%',
            marginTop: '14px',
            padding: '14px',
            background: isLocked ? 'rgba(244, 234, 213, 0.08)' : 'rgba(212, 165, 116, 0.18)',
            border: `2px solid ${isLocked ? 'rgba(212, 165, 116, 0.5)' : '#d4a574'}`,
            color: '#d4a574',
            borderRadius: '14px',
            fontSize: '11px',
            letterSpacing: '1.2px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
          }}
        >
          {isLocked ? <><Unlock size={15} /> UNLOCK ROUND</> : <><Lock size={15} /> LOCK IN ROUND</>}
        </button>
      )}
    </div>
  );
}

function HoleStrip({ round, currentHole, setCurrentHole, roundScores }) {
  return (
    <div style={{
      display: 'flex',
      overflowX: 'auto',
      gap: '4px',
      padding: '2px 0 10px',
      marginBottom: '6px',
      scrollbarWidth: 'none',
    }}>
      {Array.from({ length: round.holes }).map((_, i) => {
        const hs = roundScores[i] || {};
        const complete = PLAYERS.every((p) => hs[p] != null && hs[p] !== '');
        const active = i === currentHole;
        return (
          <button
            key={i}
            onClick={() => setCurrentHole(i)}
            style={{
              minWidth: '32px',
              height: '32px',
              background: active ? '#d4a574' : complete ? 'rgba(107, 158, 78, 0.2)' : 'transparent',
              border: `1px solid ${active ? '#d4a574' : complete ? '#6b9e4e' : 'rgba(212, 165, 116, 0.2)'}`,
              color: active ? '#0a1f0f' : '#f4ead5',
              borderRadius: '14px',
              fontSize: '12px',
              fontWeight: active ? 700 : 400,
              flexShrink: 0,
            }}
          >
            {i + 1}
          </button>
        );
      })}
      {round.has19thHole && (
        <button
          onClick={() => setCurrentHole(round.holes)}
          title="19th Hole — for Frank"
          style={{
            minWidth: '36px',
            height: '32px',
            background: currentHole === round.holes ? '#c090d0' : 'transparent',
            border: `1px solid ${currentHole === round.holes ? '#c090d0' : 'rgba(192, 144, 208, 0.5)'}`,
            color: currentHole === round.holes ? '#0a1f0f' : '#c090d0',
            borderRadius: '14px',
            fontSize: '12px',
            fontWeight: 700,
            flexShrink: 0,
            marginLeft: '4px',
          }}
        >
          19th
        </button>
      )}
    </div>
  );
}

function TeeBadge({ tee, size = 'sm' }) {
  if (!tee || tee === 'N/A') return null;
  const colors = TEE_COLORS[tee] || TEE_COLORS['N/A'];
  const styles = size === 'sm'
    ? { fontSize: '8px', padding: '2px 5px', letterSpacing: '0.5px' }
    : { fontSize: '9px', padding: '3px 6px', letterSpacing: '0.5px' };
  return (
    <span style={{
      ...styles,
      background: colors.bg,
      border: `1px solid ${colors.border}`,
      color: colors.text,
      borderRadius: '14px',
      fontWeight: 700,
      whiteSpace: 'nowrap',
      display: 'inline-block',
    }}>
      {tee}
    </span>
  );
}

// Circular player headshot sticker
const PLAYER_PHOTOS = ['frosty', 'herby', 'carlos', 'marshall'];
// Optional overrides for photos that aren't sticker cut-outs: { name: { src, circle: true } }
const PLAYER_PHOTO_FILES = {};
function PlayerAvatar({ player, size = 24, showBorder = false }) {
  if (!player || !PLAYERS.includes(player)) return null;
  if (!PLAYER_PHOTOS.includes(player.toLowerCase())) {
    // No headshot yet — monogram sticker
    return (
      <span style={{
        width: `${size}px`, height: `${size}px`, borderRadius: '50%', flexShrink: 0,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: '#c090d0', color: '#0a1f0f', border: showBorder ? '2px solid #d4a574' : 'none',
        fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: `${Math.round(size * 0.5)}px`,
        verticalAlign: 'middle', boxShadow: '0 1px 3px rgba(0,0,0,0.5)',
      }}>{player[0]}</span>
    );
  }
  const file = PLAYER_PHOTO_FILES[player.toLowerCase()];
  const src = file?.src || `/${player.toLowerCase()}.png`;
  if (file?.circle) {
    return (
      <img
        src={src}
        alt={player}
        style={{
          width: `${size}px`, height: `${size}px`, objectFit: 'cover', borderRadius: '50%', flexShrink: 0,
          display: 'inline-block', verticalAlign: 'middle',
          border: showBorder ? '2px solid #d4a574' : '1px solid rgba(212, 165, 116, 0.5)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.5)',
        }}
      />
    );
  }
  return (
    <img
      src={src}
      alt={player}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        objectFit: 'contain',
        border: showBorder ? '2px solid #d4a574' : 'none',
        borderRadius: showBorder ? '50%' : '0',
        flexShrink: 0,
        display: 'inline-block',
        verticalAlign: 'middle',
        filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.5))',
      }}
    />
  );
}

// Shame display: sticker + speech bubble for snake holders
function ShameSticker({ player, avatarSize = 90, seed = '' }) {
  const quotes = quotesFor(player);
  // Stable pseudo-random pick: seed combines player name + seed (e.g., round id or hour)
  // so it doesn't flicker on every render but varies by context
  let hash = 0;
  const str = `${player}-${seed}`;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  const idx = Math.abs(hash) % (quotes.length || 1);
  const quote = quotes[idx] || null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', maxWidth: '160px' }}>
      {/* Speech bubble above avatar */}
      {quote && (
        <div style={{ position: 'relative', marginBottom: '4px' }}>
          <div style={{
            background: '#f4ead5',
            color: '#0a1f0f',
            padding: '8px 10px',
            borderRadius: '12px',
            fontSize: '11px',
            fontStyle: 'italic',
            fontFamily: '"Fraunces", Georgia, serif',
            lineHeight: 1.3,
            textAlign: 'center',
            boxShadow: '0 2px 6px rgba(0,0,0,0.3)',
            position: 'relative',
            maxWidth: '160px',
          }}>
            "{quote}"
            {/* Speech bubble tail */}
            <div style={{
              position: 'absolute',
              bottom: '-6px',
              left: '50%',
              transform: 'translateX(-50%)',
              width: 0,
              height: 0,
              borderLeft: '7px solid transparent',
              borderRight: '7px solid transparent',
              borderTop: '8px solid #f4ead5',
            }} />
          </div>
        </div>
      )}
      <PlayerAvatar player={player} size={avatarSize} />
      <span style={{
        fontFamily: 'inherit', letterSpacing: '-0.1px',
        color: '#c44b4b',
        fontWeight: 700,
        fontSize: '14px',
      }}>{lbName(player)}</span>
    </div>
  );
}

// ============= AWARDS BANNER =============
// Shows the Josh Larson VIP Pass and Rolph the Golfin' Dolphin holders for a given round
function AwardsBanner({ round, scores, snakes, ctp, compact = false }) {
  const awards = computeRoundAwards(round, scores, snakes, ctp);
  if (!awards.larson && !awards.rolph && !awards.dinner) return null;

  const pad = compact ? '10px' : '12px';

  return (
    <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexDirection: 'column' }}>
      {/* LARSON VIP PASS (hot streak) */}
      {awards.larson && (
        <div style={{
          padding: pad,
          background: 'rgba(107, 158, 78, 0.1)',
          border: '1.5px solid #6b9e4e',
          borderRadius: '10px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
        }}>
          <img
            src="/larson.png"
            alt="Josh Larson"
            style={{ width: '56px', height: '56px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0, boxShadow: '0 2px 6px rgba(0,0,0,0.4)' }}
          />
          <div style={{ flex: 1 }}>
            {(() => {
              const tier = getLarsonTier(awards.larson.streakLen);
              if (!tier) return null;
              return (
                <>
                  <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#6b9e4e', fontWeight: 700, marginBottom: '3px' }}>
                    {tier.emoji} HOT STREAK · {awards.larson.streakLen} IN A ROW
                  </div>
                  <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '14px', color: '#f4ead5', marginBottom: '3px' }}>
                    {lbName(awards.larson.player)} {tier.streakLabel}
                  </div>
                  <div style={{ fontSize: '10px', opacity: 0.8, fontStyle: 'italic', lineHeight: 1.3 }}>
                    currently holding {tier.flavorShort}
                  </div>
                  <div style={{ fontSize: '8px', opacity: 0.5, fontStyle: 'italic', marginTop: '2px' }}>
                    {tier.flavor}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* ROLPH (bad run) — variants picked randomly */}
      {awards.rolph && (() => {
        const variant = pickRolphVariant(`${round.id}-${awards.rolph.player}-${awards.rolph.lastHole}`);
        const imgStyle = variant.imageStyle === 'circle'
          ? { width: '56px', height: '56px', borderRadius: '50%', objectFit: 'cover' }
          : { width: '72px', height: '56px', objectFit: 'cover', borderRadius: '14px' };
        return (
          <div style={{
            padding: pad,
            background: 'rgba(196, 75, 75, 0.08)',
            border: '1.5px solid rgba(196, 75, 75, 0.6)',
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}>
            <img
              src={variant.image}
              alt={variant.title}
              style={{ ...imgStyle, flexShrink: 0, boxShadow: '0 2px 6px rgba(0,0,0,0.4)' }}
            />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#c44b4b', fontWeight: 700, marginBottom: '3px' }}>
                🐬 COLD STREAK
              </div>
              <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '14px', color: '#f4ead5', marginBottom: '3px' }}>
                {lbName(awards.rolph.player)} is {awards.rolph.severity === 'severe' ? 'shitting the bed' : 'struggling'}
              </div>
              <div style={{ fontSize: '10px', opacity: 0.8, fontStyle: 'italic', lineHeight: 1.3 }}>
                currently holding {variant.flavorShort}
              </div>
              <div style={{ fontSize: '8px', opacity: 0.5, fontStyle: 'italic', marginTop: '2px' }}>
                {awards.rolph.reason} · {variant.flavor}
              </div>
            </div>
          </div>
        );
      })()}

      {/* FREE DINNER (Eagle or Ace) — persists through round */}
      {awards.dinner && (
        <div style={{
          padding: pad,
          background: 'rgba(212, 165, 116, 0.15)',
          border: '2px solid #d4a574',
          borderRadius: '10px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
        }}>
          <div style={{
            width: '56px',
            height: '56px',
            flexShrink: 0,
            borderRadius: '50%',
            background: 'radial-gradient(circle, #d4a574 0%, #a17a4a 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '28px',
            boxShadow: '0 2px 8px rgba(212, 165, 116, 0.5)',
          }}>
            {awards.dinner.kind === 'ace' ? '🏆' : '🦅'}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#d4a574', fontWeight: 700, marginBottom: '3px' }}>
              {awards.dinner.kind === 'ace' ? '🏌️ HOLE-IN-ONE' : '🦅 EAGLE'} · FREE DINNER
            </div>
            <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '14px', color: '#f4ead5', marginBottom: '3px' }}>
              {lbName(awards.dinner.player)} earned a free dinner
            </div>
            <div style={{ fontSize: '10px', opacity: 0.8, fontStyle: 'italic', lineHeight: 1.3 }}>
              {awards.dinner.kind === 'ace'
                ? `HOLE IN ONE on hole ${awards.dinner.holeNumber} · legend status`
                : `eagle on hole ${awards.dinner.holeNumber} · whatever they order`}
            </div>
            <div style={{ fontSize: '8px', opacity: 0.5, fontStyle: 'italic', marginTop: '2px' }}>
              drinks included · anywhere at Big Cedar, boys are buying
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============= 19TH HOLE =============
// Special "after the round" hole — bets only, no scoring, no impact on round totals
function Hole19thCard({ round, holeIdx, roundSideBets, setShowSideBetModal, setSideBetWinner, removeSideBet }) {
  const rawBets = roundSideBets[holeIdx];
  const holeSideBets = Array.isArray(rawBets) ? rawBets : [];

  return (
    <div style={{
      background: 'rgba(192, 144, 208, 0.06)',
      border: '2px solid #c090d0',
      borderRadius: '10px',
      padding: '14px 12px',
      marginBottom: '10px',
    }}>
      {/* Header */}
      <div style={{ textAlign: 'center', marginBottom: '12px' }}>
        <div style={{ fontSize: '9px', letterSpacing: '1.2px', color: '#c090d0', fontWeight: 700, marginBottom: '4px' }}>
          ⚡ 19TH HOLE · BET ONLY ⚡
        </div>
        <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '36px', color: '#f4ead5', lineHeight: 1 }}>
          For Frank
        </div>
      </div>

      {/* Frank photo + quote — Frank on the right, big and bold */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', marginBottom: '14px' }}>
        <div style={{
          flex: 1,
          position: 'relative',
          background: 'rgba(244, 234, 213, 0.95)',
          color: '#0a1f0f',
          padding: '14px 16px',
          borderRadius: '6px',
          fontFamily: 'inherit', letterSpacing: '-0.1px',
          fontSize: '13px',
          lineHeight: 1.45,
          fontStyle: 'italic',
          alignSelf: 'center',
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
        }}>
          "I'm thinking about you guys on this one. Do it for me fucking some 80 year old pussy. I'm creaming my pants over Carlos's ass in those pants. Now, I need a double bloody mary you fa....."
          <div style={{
            position: 'absolute',
            right: '-9px',
            top: '50%',
            marginTop: '-8px',
            width: 0, height: 0,
            borderTop: '8px solid transparent',
            borderBottom: '8px solid transparent',
            borderLeft: '10px solid rgba(244, 234, 213, 0.95)',
          }}></div>
        </div>
        <img
          src="/frank.png"
          alt="Frank"
          style={{
            height: '210px',
            width: 'auto',
            flexShrink: 0,
            filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.6)) drop-shadow(0 0 20px rgba(192, 144, 208, 0.3))',
          }}
        />
      </div>

      {/* Add bet button — tap multiple times for multiple bets */}
      <button
        onClick={() => setShowSideBetModal(true)}
        style={{
          width: '100%',
          padding: '14px',
          background: '#c090d0',
          border: '1px solid #c090d0',
          color: '#0a1f0f',
          borderRadius: '14px',
          fontSize: '12px',
          letterSpacing: '0.8px',
          fontWeight: 700,
          marginBottom: '12px',
        }}
      >
        ⚡ {holeSideBets.length === 0 ? 'ADD A BET FOR FRANK' : 'ADD ANOTHER BET'}
      </button>
      {holeSideBets.length > 0 && (
        <div style={{ fontSize: '9px', opacity: 0.55, textAlign: 'center', letterSpacing: '0.4px', marginTop: '-6px', marginBottom: '12px', fontStyle: 'italic' }}>
          {holeSideBets.length} bet{holeSideBets.length !== 1 ? 's' : ''} on the table · stack as many as you want
        </div>
      )}

      {/* Side bets on the 19th */}
      {holeSideBets.length > 0 && (
        <div style={{ padding: '10px', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(192, 144, 208, 0.3)', borderRadius: '14px' }}>
          <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#c090d0', marginBottom: '8px', textAlign: 'center' }}>
            ⚡ FRANK'S BETS ⚡
          </div>
          {holeSideBets.map((bet) => {
            const betType = bet.type || '1v1';
            const players = betType === 'everyone' ? (bet.players || PLAYERS) : [bet.player1, bet.player2];
            return (
              <div key={bet.id} style={{ marginBottom: '6px', padding: '8px', background: 'rgba(0,0,0,0.25)', borderRadius: '14px' }}>
                <div style={{ fontSize: '12px', marginBottom: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span>
                    {betType === '1v1' ? (
                      <>
                        <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(bet.player1)}</span> vs <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(bet.player2)}</span>
                      </>
                    ) : (
                      <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{players.length}-WAY · all in</span>
                    )}
                    <span style={{ color: '#d4a574', marginLeft: '6px', fontWeight: 600 }}>${bet.amount}{betType === 'everyone' ? '/ea' : ''}</span>
                  </span>
                  <button onClick={() => removeSideBet(holeIdx, bet.id)} style={{ background: 'transparent', border: 'none', color: 'rgba(196, 75, 75, 0.7)', fontSize: '12px', cursor: 'pointer' }}>✕</button>
                </div>
                {bet.comment && (
                  <div style={{ fontSize: '11px', fontStyle: 'italic', opacity: 0.9, marginBottom: '6px', color: '#c090d0' }}>
                    "{bet.comment}"
                  </div>
                )}
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  {players.map((p) => (
                    <button
                      key={p}
                      onClick={() => setSideBetWinner(holeIdx, bet.id, p)}
                      style={{
                        flex: 1, minWidth: '60px', padding: '6px', fontSize: '10px',
                        background: bet.winner === p ? '#6b9e4e' : 'transparent',
                        border: `1px solid ${bet.winner === p ? '#6b9e4e' : 'rgba(212, 165, 116, 0.3)'}`,
                        color: bet.winner === p ? '#0a1f0f' : '#f4ead5',
                        borderRadius: '14px', letterSpacing: '0.4px', fontWeight: bet.winner === p ? 700 : 400,
                      }}
                    >{lbName(p)} WON</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {holeSideBets.length === 0 && (
        <div style={{ fontSize: '11px', opacity: 0.55, textAlign: 'center', fontStyle: 'italic', padding: '8px' }}>
          No bets yet — Frank will be disappointed
        </div>
      )}
    </div>
  );
}

function HoleCard({ round, holeIdx, roundScores, roundSnakes, roundCtp, roundSideBets, setHoleScore, toggleSnake, setCtpWinner, clearHole, setShowSideBetModal, setSideBetWinner, removeSideBet, teams }) {
  const holeScores = roundScores[holeIdx] || {};
  const par = round.pars[holeIdx] || 4;
  const hcpIdx = round.handicapIndex[holeIdx] || holeIdx + 1;
  const [picking, setPicking] = useState(null);
  const pickScore = (player, value) => {
    setHoleScore(holeIdx, player, value);
    if (value === '') { setPicking(null); return; }
    // jump to the next player still without a score on this hole
    const order = teamOrder(round);
    const i = order.indexOf(player);
    const next = [...order.slice(i + 1), ...order.slice(0, i)].find((q) => holeScores[q] == null || holeScores[q] === '');
    setPicking(next || null);
  };
  const rawSnakes = roundSnakes[holeIdx];
  const snakeHolders = Array.isArray(rawSnakes) ? rawSnakes : (rawSnakes ? [rawSnakes] : []);
  const ctpWinner = roundCtp[holeIdx];
  const holeSideBets = roundSideBets[holeIdx] || [];

  const segment = round.type === 'standard' ? Math.floor(holeIdx / 6) : null;
  const sides = getHoleSides(round, holeIdx);
  const soloPlayer = sides?.soloPlayer || null;

  // Net scores for this hole
  const netScores = {};
  PLAYERS.forEach((p) => {
    const gross = holeScores[p];
    if (gross != null && gross !== '') {
      const grossNum = parseInt(gross, 10);
      if (!isNaN(grossNum)) {
        const capped = capAtTripleBogey(grossNum, par);
        if (round.type === 'cliffhangers') {
          netScores[p] = capped;
        } else {
          const strokesThisHole = getHandicapStrokesPerHole(round.strokes[p], round.handicapIndex)[holeIdx] || 0;
          netScores[p] = capped - strokesThisHole;
        }
      }
    }
  });

  // Match result
  let matchResult = null;
  if (sides && PLAYERS.every((p) => netScores[p] != null)) {
    const a = Math.min(...sides.sideA.map((p) => netScores[p]));
    const b = Math.min(...sides.sideB.map((p) => netScores[p]));
    if (a === b) matchResult = { winner: 'tie', text: 'Halved · no points' };
    else if (soloPlayer) {
      matchResult = a < b
        ? { winner: 'solo', text: `${soloPlayer} +2` }
        : { winner: 'team', text: `${sides.sideB.map(lbName).join(' & ')} +1 each` };
    } else {
      const w = a < b ? sides.sideA : sides.sideB;
      matchResult = { winner: 'team', text: `${w.map(lbName).join(' & ')} win the hole · +1 each` };
    }
  }
  if (sides && !soloPlayer && RULES.matchScoring === 'lowHigh' && PLAYERS.every((p) => netScores[p] != null)) {
    const { points } = teamHolePoints(sides, netScores);
    const names = (team) => team.map(lbName).join(' & ');
    const low = points.find((pt) => pt.kind === 'low');
    const high = points.find((pt) => pt.kind === 'high');
    if (!low && !high) matchResult = { winner: 'tie', text: 'Low & high halved · no points' };
    else if (low && high && low.winners === high.winners) matchResult = { winner: 'team', text: `${names(low.winners)} sweep low + high · +2 each` };
    else if (low && high) matchResult = { winner: 'team', text: `Low: ${names(low.winners)} · High: ${names(high.winners)} · +1 each` };
    else {
      const pt = low || high;
      matchResult = { winner: 'team', text: `${names(pt.winners)} win ${pt.kind} (${pt.kind === 'low' ? 'high' : 'low'} halved) · +1 each` };
    }
  }

  return (
    <div style={{
      background: 'rgba(244, 234, 213, 0.04)',
      border: '1px solid rgba(212, 165, 116, 0.3)',
      padding: '16px 14px',
      borderRadius: '14px',
    }}>
      {/* Hole header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '14px', paddingBottom: '10px', borderBottom: '1px solid rgba(212, 165, 116, 0.2)' }}>
        <div>
          <div style={{ fontSize: '9px', letterSpacing: '1.2px', color: '#d4a574' }}>HOLE</div>
          <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '46px', lineHeight: 0.9, color: '#f4ead5' }}>
            {holeIdx + 1}
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '10px', letterSpacing: '0.6px', opacity: 0.7 }}>
          <div>PAR <span style={{ color: '#d4a574', fontSize: '14px', fontWeight: 600 }}>{par}</span></div>
          {round.type === 'standard' && <div style={{ marginTop: '3px' }}>HCP IDX {hcpIdx}</div>}
          {round.type === 'standard' && par === 3 && (
            <div style={{
              marginTop: '5px',
              padding: '2px 6px',
              background: 'rgba(212, 165, 116, 0.15)',
              border: '1px solid rgba(212, 165, 116, 0.5)',
              borderRadius: '14px',
              display: 'inline-block',
              fontSize: '9px',
              color: '#d4a574',
              letterSpacing: '0.4px',
              fontWeight: 600,
            }}>
              ⛳ CTP · ${CTP_PAR3_VALUE}
            </div>
          )}
        </div>
      </div>

      {/* Segment */}
      {round.type === 'standard' && (
        <div style={{
          background: 'rgba(212, 165, 116, 0.1)',
          border: '1px solid rgba(212, 165, 116, 0.3)',
          padding: '8px 10px',
          marginBottom: '14px',
          fontSize: '10px',
          letterSpacing: '0.6px',
          textAlign: 'center',
        }}>
          {soloPlayer ? (
            <>
              SEG {segment + 1} · SOLO: <span style={{ color: '#d4a574', fontWeight: 700 }}>{soloPlayer}</span>
              <span style={{ opacity: 0.5 }}> vs </span>
              <span>{PLAYERS.filter((p) => p !== soloPlayer).map(lbName).join(' + ')}</span>
            </>
          ) : sides ? (
            <>
              <span style={{ color: '#d4a574', fontWeight: 700 }}>{sides.sideA.map(lbName).join(' + ')}</span>
              <span style={{ opacity: 0.5 }}> vs </span>
              <span style={{ color: '#d4a574', fontWeight: 700 }}>{sides.sideB.map(lbName).join(' + ')}</span>
            </>
          ) : null}
        </div>
      )}

      {/* Player rows */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
        {teamOrder(round).map((p, rowIdx) => {
          const gross = holeScores[p] || '';
          const strokesThisHole = round.type === 'standard' ? getHandicapStrokesPerHole(round.strokes[p], round.handicapIndex)[holeIdx] || 0 : 0;
          const isSnake = snakeHolders.includes(p);
          const isCtp = ctpWinner === p;
          const hasStroke = strokesThisHole > 0;

          return (
            <React.Fragment key={p}>
            {rowIdx === teamSplit(round) && <VsDivider />}
            <div key={p} style={{
              display: 'grid',
              gridTemplateColumns: '1fr auto auto',
              gap: '8px',
              alignItems: 'center',
              padding: '7px',
              background: 'rgba(0,0,0,0.2)',
              borderRadius: '14px',
            }}>
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                {/* line 1: name + stroke */}
                <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '15px', display: 'flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{lbName(p)}</span>
                  {hasStroke && (
                    <span style={{ fontSize: '9px', padding: '1px 5px', background: '#d4a574', color: '#0a1f0f', borderRadius: '14px', fontWeight: 700, flexShrink: 0 }}>
                      +{strokesThisHole === 0.5 ? '½' : strokesThisHole}
                    </span>
                  )}
                </div>
                {/* line 2: tee · yardage · net */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '3px', fontSize: '10px', whiteSpace: 'nowrap' }}>
                  <TeeBadge tee={resolveTeeForHole(round.tees[p], holeIdx, round)} />
                  {(() => {
                    const tee = resolveTeeForHole(round.tees[p], holeIdx, round);
                    let yds = round.yardages?.[tee]?.[holeIdx];
                    // combo with no official hole split: show both tees' yardage
                    if (!yds && tee && tee.includes('/')) {
                      const [t1, t2] = tee.split('/').map((t) => round.yardages?.[t]?.[holeIdx]);
                      if (t1 && t2) yds = t1 === t2 ? t1 : `${t1}–${t2}`;
                    }
                    return yds ? <span style={{ color: '#d4a574', opacity: 0.85, fontWeight: 600 }}>{yds}y</span> : null;
                  })()}
                  {netScores[p] != null && (
                    <span style={{ opacity: 0.6 }}>· NET <span style={{ color: '#d4a574' }}>{netScores[p]}</span></span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                <button
                  onClick={() => {
                    const cur = parseInt(gross, 10) || 0;
                    if (cur > 1) setHoleScore(holeIdx, p, String(cur - 1));
                  }}
                  style={{ width: '30px', height: '36px', background: 'transparent', border: '1px solid rgba(212, 165, 116, 0.3)', color: '#d4a574', borderRadius: '14px', fontSize: '17px' }}
                >−</button>
                <button
                  data-noswipe
                  onClick={() => setPicking(p)}
                  style={{
                    width: '44px',
                    height: '36px',
                    textAlign: 'center',
                    background: '#0a1f0f',
                    border: '1px solid rgba(212, 165, 116, 0.4)',
                    color: '#f4ead5',
                    fontSize: '17px',
                    borderRadius: '14px',
                    fontFamily: 'inherit',
                    fontWeight: 600,
                  }}
                >{gross || '—'}</button>
                <button
                  onClick={() => {
                    const cur = parseInt(gross, 10) || 0;
                    setHoleScore(holeIdx, p, String(cur + 1));
                  }}
                  style={{ width: '30px', height: '36px', background: 'transparent', border: '1px solid rgba(212, 165, 116, 0.3)', color: '#d4a574', borderRadius: '14px', fontSize: '17px' }}
                >+</button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <button
                  onClick={() => toggleSnake(holeIdx, p)}
                  title="3-putt / Snake"
                  style={{
                    width: '30px', height: '17px',
                    background: isSnake ? '#c44b4b' : 'transparent',
                    border: `1px solid ${isSnake ? '#c44b4b' : 'rgba(196, 75, 75, 0.3)'}`,
                    color: isSnake ? '#fff' : 'rgba(196, 75, 75, 0.6)',
                    borderRadius: '14px',
                    fontSize: '9px',
                  }}
                >🐍</button>
                {(round.type === 'cliffhangers' || par === 3) && (
                  <button
                    onClick={() => setCtpWinner(holeIdx, p)}
                    title="Closest to pin"
                    style={{
                      width: '30px', height: '17px',
                      background: isCtp ? '#d4a574' : 'transparent',
                      border: `1px solid ${isCtp ? '#d4a574' : 'rgba(212, 165, 116, 0.3)'}`,
                      color: isCtp ? '#0a1f0f' : 'rgba(212, 165, 116, 0.6)',
                      borderRadius: '14px',
                      fontSize: '9px',
                    }}
                  >⛳</button>
                )}
              </div>
            </div>
          </React.Fragment>
          );
        })}
      </div>

      <div style={{ display: 'flex', gap: '10px', fontSize: '8px', opacity: 0.5, letterSpacing: '0.4px', borderTop: '1px solid rgba(212, 165, 116, 0.15)', paddingTop: '8px' }}>
        <span>🐍 = 3-PUTT</span>
        {(round.type === 'cliffhangers' || par === 3) && <span>⛳ = CLOSEST TO PIN</span>}
      </div>

      {matchResult && round.type === 'standard' && (
        <div style={{
          marginTop: '10px',
          padding: '8px',
          background: matchResult.winner === 'tie' ? 'rgba(244, 234, 213, 0.05)' : 'rgba(107, 158, 78, 0.15)',
          border: `1px solid ${matchResult.winner === 'tie' ? 'rgba(212, 165, 116, 0.3)' : '#6b9e4e'}`,
          borderRadius: '14px',
          fontSize: '11px',
          letterSpacing: '0.6px',
          textAlign: 'center',
        }}>
          <Trophy size={11} style={{ display: 'inline', marginRight: '5px', verticalAlign: 'middle' }} />
          {matchResult.text}
        </div>
      )}

      {/* Side Bets on this hole */}
      {holeSideBets.length > 0 && (
        <div style={{ marginTop: '10px', padding: '8px', background: 'rgba(180, 120, 200, 0.08)', border: '1px solid rgba(180, 120, 200, 0.4)', borderRadius: '14px' }}>
          <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#c090d0', marginBottom: '6px', textAlign: 'center' }}>⚡ SIDE BETS ⚡</div>
          {holeSideBets.map((bet) => {
            // Legacy bets default to '1v1' if type is missing
            const betType = bet.type || '1v1';
            const players = betType === 'everyone' ? (bet.players || PLAYERS) : [bet.player1, bet.player2];
            return (
              <div key={bet.id} style={{ marginBottom: '6px', padding: '6px', background: 'rgba(0,0,0,0.15)', borderRadius: '14px' }}>
                <div style={{ fontSize: '11px', marginBottom: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span>
                    {betType === '1v1' ? (
                      <>
                        <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(bet.player1)}</span> vs <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(bet.player2)}</span>
                      </>
                    ) : (
                      <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{players.length}-WAY · all in</span>
                    )}
                    <span style={{ color: '#d4a574', marginLeft: '6px', fontWeight: 600 }}>${bet.amount}{betType === 'everyone' ? '/ea' : ''}</span>
                  </span>
                  <button onClick={() => removeSideBet(holeIdx, bet.id)} style={{ background: 'transparent', border: 'none', color: 'rgba(196, 75, 75, 0.7)', fontSize: '11px', cursor: 'pointer' }}>✕</button>
                </div>
                {bet.comment && (
                  <div style={{ fontSize: '10px', fontStyle: 'italic', opacity: 0.85, marginBottom: '5px', color: '#c090d0' }}>
                    "{bet.comment}"
                  </div>
                )}
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  {players.map((p) => (
                    <button
                      key={p}
                      onClick={() => setSideBetWinner(holeIdx, bet.id, p)}
                      style={{
                        flex: 1, minWidth: '60px', padding: '5px', fontSize: '10px',
                        background: bet.winner === p ? '#6b9e4e' : 'transparent',
                        border: `1px solid ${bet.winner === p ? '#6b9e4e' : 'rgba(212, 165, 116, 0.3)'}`,
                        color: bet.winner === p ? '#0a1f0f' : '#f4ead5',
                        borderRadius: '14px', letterSpacing: '0.4px', fontWeight: bet.winner === p ? 700 : 400,
                      }}
                    >{lbName(p)} WON</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {ouConfig() && Object.keys(EXTRAS.ou?.[round.id]?.[holeIdx] || {}).length > 0 && <MarshOUCard round={round} holeIdx={holeIdx} roundScores={roundScores} />}

      {picking && <ScorePicker player={picking} par={par} current={holeScores[picking]} onPick={(v) => pickScore(picking, v)} onClose={() => setPicking(null)} />}

      {TRIP.status !== 'past' && isCtpHole(round, holeIdx) && <CtpFeetCard round={round} holeIdx={holeIdx} />}

      {TRIP.status !== 'past' && holeIdx < round.holes && <EvidencePhotos round={round} holeIdx={holeIdx} />}

      {TRIP.pledgeCriteria && <PledgeHoleCard round={round} holeIdx={holeIdx} />}

      {/* Action buttons: Side bet + Clear hole */}
      <div style={{ display: 'flex', gap: '6px', marginTop: '10px' }}>
        <button
          onClick={() => setShowSideBetModal(true)}
          style={{
            flex: 1, padding: '9px',
            background: 'rgba(180, 120, 200, 0.15)',
            border: '1px solid rgba(180, 120, 200, 0.5)',
            color: '#c090d0',
            borderRadius: '14px',
            fontSize: '10px',
            letterSpacing: '0.8px',
            fontWeight: 600,
          }}
        >⚡ ADD SIDE BET</button>
        <button
          onClick={() => clearHole(holeIdx)}
          style={{
            padding: '9px 12px',
            background: 'transparent',
            border: '1px solid rgba(196, 75, 75, 0.5)',
            color: 'rgba(196, 75, 75, 0.9)',
            borderRadius: '14px',
            fontSize: '10px',
            letterSpacing: '0.8px',
            fontWeight: 600,
          }}
        >↺ CLEAR HOLE</button>
      </div>
    </div>
  );
}

// Per-hole over/under on the pledge's double bogey
function MarshOUCard({ round, holeIdx, roundScores }) {
  const cfg = ouConfig();
  const par = round.pars[holeIdx] || 4;
  const line = par + cfg.overPar;
  const picks = EXTRAS.ou?.[round.id]?.[holeIdx] || {};
  const outcome = ouOutcome(round, holeIdx, roundScores);
  const locked = !!EXTRAS.locks?.[round.id];
  const closed = locked || outcome != null; // no picks once his score is in
  const setPick = (bettor, pick) => {
    if (closed) return;
    EXTRAS.patch('ou', [round.id, holeIdx, bettor], picks[bettor] === pick ? null : pick);
  };
  const pickedUp = !!picks._pickup;
  const togglePickup = () => {
    if (locked) return;
    if (pickedUp) {
      EXTRAS.patch('ou', [round.id, holeIdx, '_pickup'], null);
      return;
    }
    if (!confirm(lbName(cfg.player) + ' picked up on hole ' + (holeIdx + 1) + '? Pick-up bets pay 2:1.')) return;
    announce('pickup', cfg.player, holeIdx, round);
    queueHoleMoments(holeIdx, 3000); // his score goes on the card too, after the pickup has had its moment
    EXTRAS.patch('ou', [round.id, holeIdx, '_pickup'], true);
    // A pickup goes on the card as the max (triple bogey) if no score is in yet
    const cur = roundScores?.[holeIdx]?.[cfg.player];
    if (cur == null || cur === '') EXTRAS.patch('scores', [round.id, holeIdx, cfg.player], String(par + 3));
  };
  const his = roundScores?.[holeIdx]?.[cfg.player];
  const outcomeLabel = {
    pickup: '🫳 PICKED UP — ' + lbName(cfg.player) + ' waved the white flag',
    over: 'OVER — ' + lbName(cfg.player) + ' made a ' + his + ' 🔥',
    under: 'UNDER — ' + lbName(cfg.player) + ' saved it with a ' + his,
    push: 'PUSH on the O/U — dead on double bogey',
  }[outcome];

  return (
    <div style={{ marginTop: '10px', padding: '10px', background: 'rgba(196, 75, 75, 0.07)', border: '1px solid rgba(196, 75, 75, 0.55)', borderRadius: '14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }}>
        <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#e07a5f', fontWeight: 700 }}>
          🎰 {lbName(cfg.player).toUpperCase()} O/U DOUBLE BOGEY
        </div>
        <div style={{ fontSize: '10px', opacity: 0.75 }}>
          line <span style={{ color: '#d4a574', fontWeight: 700 }}>{line}</span> · ${cfg.value} · pick up 2:1
        </div>
      </div>
      {ouBettors().map((b) => {
        const pick = picks[b];
        const r = ouPickResult(pick, outcome, cfg.value);
        const sideStyle = {
          over: { bg: '#c44b4b', border: 'rgba(196, 75, 75, 0.6)', fg: '#e07a5f', label: 'OVER' },
          under: { bg: '#6b9e4e', border: 'rgba(107, 158, 78, 0.6)', fg: '#6b9e4e', label: 'UNDER' },
          pickup: { bg: '#c090d0', border: 'rgba(192, 144, 208, 0.7)', fg: '#c090d0', label: 'PICK UP 2:1' },
        };
        return (
          <div key={b} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto auto 44px', gap: '4px', alignItems: 'center', padding: '3px 0' }}>
            <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '13px' }}>{b}</span>
            {['over', 'under', 'pickup'].map((side) => {
              const on = pick === side;
              const st = sideStyle[side];
              return (
                <button
                  key={side}
                  onClick={() => setPick(b, side)}
                  disabled={closed}
                  style={{
                    padding: '5px 7px', fontSize: '9px', letterSpacing: '0.5px', borderRadius: '14px', fontWeight: on ? 700 : 400,
                    background: on ? st.bg : 'transparent',
                    border: '1px solid ' + st.border,
                    color: on ? '#0a1f0f' : st.fg,
                    opacity: closed && !on ? 0.35 : 1,
                  }}
                >{st.label}</button>
              );
            })}
            <span style={{ textAlign: 'right', fontSize: '11px', fontWeight: 700, color: r > 0 ? '#6b9e4e' : r < 0 ? '#c44b4b' : 'rgba(244,234,213,0.5)' }}>
              {r == null ? '' : r > 0 ? '+$' + r : r < 0 ? '-$' + -r : 'push'}
            </span>
          </div>
        );
      })}
      <div style={{ fontSize: '9px', opacity: 0.6, marginTop: '6px', textAlign: 'center', fontStyle: 'italic' }}>
        {outcome ? outcomeLabel : 'Over = triple or worse · Under = bogey or better · Pick up pays 2:1 (and counts as an over) · locks when his score goes in'}
      </div>
      {!locked && (
        <button
          onClick={togglePickup}
          style={{
            width: '100%', marginTop: '8px', padding: '7px', borderRadius: '14px', fontSize: '10px', letterSpacing: '0.8px', fontWeight: 700,
            background: pickedUp ? '#c090d0' : 'transparent',
            border: '1px solid rgba(192, 144, 208, 0.7)',
            color: pickedUp ? '#0a1f0f' : '#c090d0',
          }}
        >{pickedUp ? '🫳 ' + lbName(cfg.player).toUpperCase() + ' PICKED UP · TAP TO UNDO' : '🫳 ' + lbName(cfg.player).toUpperCase() + ' PICKED UP'}</button>
      )}
    </div>
  );
}

// ============= SWING TIMER =============
// Shot clock for the pledge: start when he addresses the ball, stop when he finally swings.
function SwingTimer({ round, currentHole }) {
  const cfg = TRIP.swingTimer;
  const [startedAt, setStartedAt] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [startedAt]);

  const all = EXTRAS.swings || {};
  const roundTimes = Object.entries(all[round.id] || {}).sort((a, b) => Number(a[0]) - Number(b[0]));
  const secsList = roundTimes.map(([, v]) => v.secs);
  const tripTimes = Object.values(all).flatMap((r) => Object.values(r || {}));
  const avg = secsList.length ? secsList.reduce((x, y) => x + y, 0) / secsList.length : 0;
  const slowest = secsList.length ? Math.max(...secsList) : 0;
  const tripSlowest = tripTimes.length ? Math.max(...tripTimes.map((t) => t.secs)) : 0;
  const violations = secsList.filter((x) => x > cfg.limit).length;
  const elapsed = startedAt ? (now - startedAt) / 1000 : 0;
  const over = elapsed > cfg.limit;
  const locked = !!EXTRAS.locks?.[round.id];
  useEffect(() => { if (over) { SFX.play('buzzer'); celebrate({ emoji: '⏱', title: 'DELAY OF GAME', sub: `${lbName(cfg.player)} is over ${cfg.limit}s`, flash: '#c44b4b', color: '#e07070', ms: 1600 }); } }, [over]);

  const stop = () => {
    const secs = Math.round(((Date.now() - startedAt) / 1000) * 10) / 10;
    setStartedAt(null);
    if (secs >= 1) EXTRAS.patch('swings', [round.id, Date.now()], { hole: currentHole + 1, secs });
    if (secs > cfg.limit) pushNotify(`${round.id}-swing-${Date.now()}`, `⏱ ${lbName(cfg.player)}: ${secs}s over the ball`, `Hole ${currentHole + 1} at ${shortCourse(round)} · delay of game`);
  };
  const undo = () => {
    const last = roundTimes[roundTimes.length - 1];
    if (last && confirm('Delete the last swing time (' + last[1].secs + 's)?')) EXTRAS.patch('swings', [round.id, last[0]], null);
  };

  return (
    <div style={{ marginTop: '12px', border: '1px solid rgba(192, 144, 208, 0.5)', background: 'rgba(192, 144, 208, 0.06)', borderRadius: '14px' }}>
      <button
        onClick={() => setOpen(!open)}
        style={{ width: '100%', padding: '10px', background: 'transparent', border: 'none', color: '#c090d0', fontSize: '10px', letterSpacing: '0.8px', fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}
      >
        <span>⏱ {lbName(cfg.player).toUpperCase()} SHOT CLOCK</span>
        <span style={{ opacity: 0.7, fontWeight: 400 }}>
          {secsList.length ? secsList.length + ' swings · avg ' + avg.toFixed(1) + 's' : 'tap to open'} {open ? '▲' : '▼'}
        </span>
      </button>
      {open && (
        <div style={{ padding: '0 12px 12px' }}>
          <div style={{
            textAlign: 'center', fontFamily: 'inherit', fontSize: '54px', fontWeight: 700, lineHeight: 1.1,
            color: over ? '#c44b4b' : startedAt ? '#f4ead5' : 'rgba(244, 234, 213, 0.35)',
          }}>
            {elapsed.toFixed(1)}s
          </div>
          <div style={{ textAlign: 'center', fontSize: '10px', letterSpacing: '0.8px', minHeight: '14px', color: over ? '#c44b4b' : '#d4a574', fontWeight: 700 }}>
            {over ? '🚨 DELAY OF GAME 🚨' : startedAt ? 'HE IS ADDRESSING THE BALL…' : 'Limit ' + cfg.limit + 's · start when he sets up'}
          </div>
          <button
            onClick={() => (startedAt ? stop() : setStartedAt(Date.now()))}
            disabled={locked}
            style={{
              width: '100%', marginTop: '10px', padding: '16px', borderRadius: '14px', fontSize: '13px', letterSpacing: '1.2px', fontWeight: 700,
              background: startedAt ? '#c44b4b' : '#c090d0', border: 'none', color: '#0a1f0f', opacity: locked ? 0.4 : 1,
            }}
          >{startedAt ? 'HE SWUNG — STOP' : 'START CLOCK'}</button>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginTop: '10px', textAlign: 'center' }}>
            {[
              ['AVG', secsList.length ? avg.toFixed(1) + 's' : '—'],
              ['SLOWEST', slowest ? slowest + 's' : '—'],
              ['VIOLATIONS', String(violations)],
              ['TRIP RECORD', tripSlowest ? tripSlowest + 's' : '—'],
            ].map(([k, v]) => (
              <div key={k} style={{ background: 'rgba(0,0,0,0.2)', padding: '6px 2px', borderRadius: '14px' }}>
                <div style={{ fontSize: '8px', letterSpacing: '0.4px', opacity: 0.6 }}>{k}</div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#d4a574' }}>{v}</div>
              </div>
            ))}
          </div>
          {roundTimes.length > 0 && (
            <div style={{ marginTop: '8px', fontSize: '10px', opacity: 0.75, lineHeight: 1.6 }}>
              {roundTimes.slice(-8).map(([id, t]) => (
                <span key={id} style={{ marginRight: '8px', color: t.secs > cfg.limit ? '#c44b4b' : '#f4ead5' }}>#{t.hole}: {t.secs}s</span>
              ))}
              {!locked && (
                <button onClick={undo} style={{ background: 'transparent', border: 'none', color: 'rgba(196, 75, 75, 0.8)', fontSize: '10px' }}>undo last</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// =====================================================================
// ============= EPIC UPGRADES (feed, sounds, gators, tee times, recap,
// ============= hall of fame, odds, photos, calcutta, quotes) ==========
// =====================================================================

const cardStyle = (accent = 'rgba(212, 165, 116, 0.3)') => ({
  background: 'rgba(244, 234, 213, 0.04)',
  border: `1px solid ${accent}`,
  padding: '14px',
  marginBottom: '16px',
  borderRadius: '14px',
});
const cardTitle = (color = '#d4a574') => ({ fontSize: '10px', letterSpacing: '1.2px', color, fontWeight: 700 });
const pillBtn = (active, color = '#d4a574') => ({
  padding: '7px 10px', borderRadius: '14px', fontSize: '10px', letterSpacing: '0.6px', fontWeight: 700,
  background: active ? color : 'transparent', color: active ? '#0a1f0f' : color,
  border: `1px solid ${active ? color : 'rgba(212, 165, 116, 0.35)'}`,
});
const shortCourse = (round) => (round?.name || '').replace('Streamsong ', '');
const fmtMoney = (v) => (v >= 0 ? '+$' : '-$') + Math.abs(Math.round(v));

// ---------- quotes (built-in + added in the app) ----------
const quotesFor = (player) => [
  ...(PLAYER_QUOTES[player] || []),
  ...Object.values(EXTRAS.quotes?.[player] || {}).map((q) => q?.text).filter(Boolean),
];
const seededPick = (list, seed) => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) { hash = ((hash << 5) - hash) + seed.charCodeAt(i); hash |= 0; }
  return list.length ? list[Math.abs(hash) % list.length] : null;
};

// ---------- sounds (synthesized, no files) ----------
const SFX = (() => {
  let ctx = null;
  const ac = () => {
    try {
      if (!ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        ctx = new C();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (e) { return null; }
  };
  const isMuted = () => typeof localStorage !== 'undefined' && localStorage.getItem('herbtown-mute') === '1';
  const tone = (c, { type = 'sine', f0, f1, t0 = 0, dur = 0.3, vol = 0.2 }) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    const s = c.currentTime + t0;
    o.frequency.setValueAtTime(f0, s);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, s + dur);
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(vol, s + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    o.connect(g); g.connect(c.destination);
    o.start(s); o.stop(s + dur + 0.05);
  };
  const sounds = {
    hiss: (c) => {
      const len = Math.floor(c.sampleRate * 1.1);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = c.createBufferSource();
      src.buffer = buf;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 6000; bp.Q.value = 0.8;
      const g = c.createGain();
      const s = c.currentTime;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.4, s + 0.15);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 1.1);
      src.connect(bp); bp.connect(g); g.connect(c.destination);
      src.start(s);
    },
    buzzer: (c) => {
      tone(c, { type: 'square', f0: 120, dur: 0.45, vol: 0.18 });
      tone(c, { type: 'square', f0: 120, t0: 0.55, dur: 0.8, vol: 0.18 });
    },
    trombone: (c) => {
      [[392, 0], [370, 0.45], [349, 0.9]].forEach(([f, t]) => tone(c, { type: 'sawtooth', f0: f, t0: t, dur: 0.42, vol: 0.12 }));
      tone(c, { type: 'sawtooth', f0: 330, f1: 290, t0: 1.35, dur: 1.2, vol: 0.12 });
    },
    birdie: (c) => {
      tone(c, { f0: 1320, dur: 0.15, vol: 0.15 });
      tone(c, { f0: 1760, t0: 0.12, dur: 0.25, vol: 0.15 });
      tone(c, { f0: 2350, t0: 0.26, dur: 0.4, vol: 0.12 });
    },
    gator: (c) => tone(c, { type: 'sawtooth', f0: 95, f1: 55, dur: 0.7, vol: 0.22 }),
    cash: (c) => {
      tone(c, { type: 'triangle', f0: 2000, dur: 0.12, vol: 0.15 });
      tone(c, { type: 'triangle', f0: 2600, t0: 0.1, dur: 0.35, vol: 0.15 });
    },
  };
  return {
    play: (name) => {
      if (isMuted()) return;
      const c = ac();
      if (!c || !sounds[name]) return;
      try { sounds[name](c); } catch (e) { /* audio is best effort */ }
    },
    isMuted,
    setMuted: (m) => localStorage.setItem('herbtown-mute', m ? '1' : '0'),
  };
})();

function MuteButton() {
  const [m, setM] = useState(SFX.isMuted());
  return (
    <button
      onClick={() => { SFX.setMuted(!m); setM(!m); if (m) setTimeout(() => SFX.play('birdie'), 30); }}
      style={{ marginTop: '8px', padding: '5px 10px', background: 'transparent', border: '1px solid rgba(212, 165, 116, 0.3)', color: '#d4a574', borderRadius: '14px', fontSize: '9px', letterSpacing: '0.8px', fontWeight: 600 }}
    >{m ? '🔇 SOUND OFF' : '🔊 SOUND ON'}</button>
  );
}

// ---------- tee times ----------
const DOW = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// 'Wednesday 2:38PM' + trip startDate → local 'YYYY-MM-DDTHH:MM'
function teeLocal(round) {
  if (!TRIP.startDate || !round?.day) return null;
  const m = round.day.match(/^(\w+)\s+(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (!m) return null;
  const wd = DOW.indexOf(m[1].toLowerCase());
  if (wd < 0) return null;
  const start = new Date(TRIP.startDate + 'T12:00:00Z');
  const d = new Date(start.getTime() + ((wd - start.getUTCDay() + 7) % 7) * 86400000);
  let hh = parseInt(m[2], 10) % 12;
  if (m[4].toUpperCase() === 'PM') hh += 12;
  return `${d.toISOString().slice(0, 10)}T${String(hh).padStart(2, '0')}:${m[3] || '00'}`;
}
const teeTime = (round) => { const l = teeLocal(round); return l ? new Date(l + ':00' + (TRIP.utcOffset || 'Z')) : null; };
const tripStartsAt = () => (TRIP.startDate ? new Date(TRIP.startDate + 'T00:00:00' + (TRIP.utcOffset || 'Z')) : null);
const tripStarted = () => { const s = tripStartsAt(); return s ? Date.now() >= s.getTime() : true; };

const WX_ICON = (code) => (code === 0 ? '☀️' : code <= 2 ? '🌤' : code === 3 ? '☁️' : code <= 48 ? '🌫' : code <= 67 ? '🌧' : code <= 77 ? '❄️' : code <= 82 ? '🌦' : '⛈');
function fmtCountdown(ms) {
  if (ms <= 0) return 'on the course now';
  const min = Math.floor(ms / 60000);
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), mm = min % 60;
  if (d >= 2) return `in ${d} days`;
  if (d >= 1) return `in ${d}d ${h}h`;
  if (h >= 1) return `in ${h}h ${mm}m`;
  return `in ${mm} min`;
}

function NextTeeCard({ scores, setRoundIdx, setView }) {
  const [now, setNow] = useState(Date.now());
  const [wx, setWx] = useState(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const next = ROUNDS.map((r, i) => ({ r, i, t: teeTime(r), local: teeLocal(r) }))
    .find(({ r, t }) => t && !roundFinished(r, scores) && t.getTime() > now - 5.5 * 3600e3);
  const msAway = next ? next.t.getTime() - now : 0;
  const forecastable = !!next && !!TRIP.coords && msAway < 15 * 86400e3;
  useEffect(() => {
    setWx(null);
    if (!forecastable) return;
    const date = next.local.slice(0, 10);
    const { lat, lon } = TRIP.coords;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      '&hourly=temperature_2m,precipitation_probability,wind_speed_10m,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph' +
      `&timezone=${encodeURIComponent(TRIP.tz || 'auto')}&start_date=${date}&end_date=${date}`;
    let alive = true;
    fetch(url).then((r) => r.json()).then((j) => {
      if (!alive || !j?.hourly?.time) return;
      const i = j.hourly.time.indexOf(next.local.slice(0, 13) + ':00');
      if (i < 0) return;
      const temps = j.hourly.temperature_2m;
      setWx({
        temp: Math.round(temps[i]),
        hi: Math.round(Math.max(...temps)),
        rain: j.hourly.precipitation_probability?.[i],
        wind: Math.round(j.hourly.wind_speed_10m[i]),
        icon: WX_ICON(j.hourly.weather_code[i]),
      });
    }).catch(() => {});
    return () => { alive = false; };
  }, [next?.r.id, forecastable]);
  if (!next) return null;
  const when = next.t.toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: TRIP.tz || undefined });
  const live = msAway <= 0;
  return (
    <button
      onClick={() => { setRoundIdx(next.i); setView('round'); }}
      style={{ ...cardStyle(live ? '#6b9e4e' : 'rgba(212, 165, 116, 0.3)'), width: '100%', color: '#f4ead5', textAlign: 'left', display: 'block' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={cardTitle(live ? '#8fc06e' : '#d4a574')}>{live ? '⛳ NOW PLAYING' : next.i === 0 ? '⏳ FIRST TEE' : '⏳ NEXT TEE TIME'}</span>
        <span style={{ fontSize: '10px', opacity: 0.6 }}>{when}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '6px' }}>
        <span style={{ fontFamily: '"Fraunces", Georgia, serif', fontSize: '22px' }}>{next.r.name}</span>
        <span style={{ fontSize: '15px', fontWeight: 700, color: '#d4a574' }}>{fmtCountdown(msAway)}</span>
      </div>
      <div style={{ fontSize: '11px', opacity: 0.75, marginTop: '6px' }}>
        {wx ? (
          <>{wx.icon} {wx.temp}° at the tee (high {wx.hi}°) · 💨 {wx.wind} mph{wx.rain != null ? ` · 🌧 ${wx.rain}%` : ''}</>
        ) : forecastable ? 'Loading forecast…' : TRIP.coords ? 'Forecast shows up 2 weeks out' : ''}
      </div>
    </button>
  );
}

// ---------- the wire (auto trash-talk feed) ----------
function buildFeed(scores, snakes, ctp, sideBets) {
  const ev = [];
  const add = (k, icon, text, where) => ev.push({ k, icon, text, where });
  const at = (ri, h, pri) => ri * 10000 + h * 100 + pri;
  const cfg = ouConfig();
  let record = 0;
  ROUNDS.forEach((round, ri) => {
    const rs = scores[round.id] || {};
    const where = shortCourse(round);
    for (let h = 0; h < round.holes; h++) {
      const hs = rs[h] || {};
      const par = round.pars[h] || 4;
      const picks = EXTRAS.ou?.[round.id]?.[h] || {};
      const addH = (...x) => { add(...x); ev[ev.length - 1].waiting = !holeComplete(hs); }; // no pop-up until the hole is done
      PLAYERS.forEach((p) => {
        const g = parseInt(hs[p], 10);
        if (isNaN(g)) return;
        const d = g - par;
        if (g === 1) addH(at(ri, h, 9), '🚨', `ACE! ${lbName(p)} holed it on #${h + 1}`, where);
        else if (d <= -2) addH(at(ri, h, 8), '🦅', `${lbName(p)} eagled #${h + 1}`, where);
        else if (d === -1) addH(at(ri, h, 7), '🐦', `${lbName(p)} birdied #${h + 1}`, where);
        else if (d >= 2 && shameFor(p) && d >= shameFor(p).overPar) addH(at(ri, h, 3), '🙈', `${lbName(p)} made a${[8, 11, 18].includes(g) ? 'n' : ''} ${g} on #${h + 1}${d === 2 ? ' (double)' : '. Brutal.'}`, where);
        else if (d >= 3 && !(picks._pickup && cfg && p === cfg.player)) addH(at(ri, h, 3), '💥', `${lbName(p)} carded a${[8, 11, 18].includes(g) ? 'n' : ''} ${g} on #${h + 1}. Brutal.`, where);
      });
      const sn = snakes[round.id]?.[h];
      (Array.isArray(sn) ? sn : sn ? [sn] : []).forEach((p) => addH(at(ri, h, 5), '🐍', `${lbName(p)} 3-putted #${h + 1}`, where));
      const cw = ctp[round.id]?.[h];
      const cwFt = EXTRAS.ctpFeet?.[round.id]?.[h]?.[cw];
      if (cw && PLAYERS.includes(cw)) addH(at(ri, h, 4), '📍', `${lbName(cw)} won closest to the pin on #${h + 1}${typeof cwFt === 'number' ? ` · ${cwFt} ft` : ''}`, where);
      if (cfg) {
        const bettors = Object.keys(picks).filter((b) => b !== '_pickup');
        const out = ouOutcome(round, h, rs);
        const cashers = (o) => bettors.filter((b) => ouPickResult(picks[b], o, cfg.value) > 0).map(lbName);
        if (out === 'pickup') {
          const c = cashers('pickup');
          addH(at(ri, h, 6), '🫳', `${lbName(cfg.player)} picked up on #${h + 1}${c.length ? `. ${c.join(' & ')} cash${c.length === 1 ? 'es' : ''} in` : ''}`, where);
        } else if ((out === 'over' || out === 'under') && bettors.length) {
          const c = cashers(out);
          addH(at(ri, h, 2), '🎯', `${lbName(cfg.player)} went ${out === 'over' ? 'OVER double' : 'under double'} on #${h + 1}${c.length ? ` · ${c.join(' & ')} win${c.length === 1 ? 's' : ''}` : ` · ${lbName(cfg.player)} wins`}`, where);
        }
      }
      const sides = getHoleSides(round, h);
      if (sides && !sides.soloPlayer && RULES.matchScoring === 'lowHigh' && PLAYERS.every((p) => hs[p] != null && hs[p] !== '')) {
        const net = Object.fromEntries(PLAYERS.map((p) => [p, holeNet(round, hs, p, h)]));
        const { points } = teamHolePoints(sides, net);
        if (points.length === 2 && points[0].winners === points[1].winners) addH(at(ri, h, 1), '🧹', `${points[0].winners.map(lbName).join(' & ')} swept #${h + 1}`, where);
      }
      const dw = duoWonHole(round, h, hs);
      if (dw) addH(at(ri, h, 1) + 0.5, dw.icon, `${dw.players.map(lbName).join(' & ')} won #${h + 1} together`, where);
      const bets = sideBets?.[round.id]?.[h];
      (Array.isArray(bets) ? bets : Object.values(bets || {})).forEach((b) => {
        if (b?.winner && PLAYERS.includes(b.winner)) add(at(ri, h, 4), '⚡', `${lbName(b.winner)} won a $${b.amount} side bet on #${h + 1}`, where);
      });
      const nPhotos = Object.keys(EXTRAS.photos?.[round.id]?.[h] || {}).length;
      if (nPhotos) add(at(ri, h, 2), '📸', `${nPhotos === 1 ? 'New evidence' : nPhotos + ' pieces of evidence'} from #${h + 1}`, where);
    }
    if (TRIP.swingTimer) {
      const limit = TRIP.swingTimer.limit;
      Object.entries(EXTRAS.swings?.[round.id] || {}).sort((a, b) => Number(a[0]) - Number(b[0])).forEach(([, t]) => {
        const h = (t.hole || 1) - 1;
        if (t.secs > limit && record > 0 && t.secs > record) add(at(ri, h, 6), '⏱', `${t.secs}s over the ball on #${t.hole}. New shot clock record.`, where);
        else if (t.secs > limit) add(at(ri, h, 5), '⏱', `${t.secs}s over the ball on #${t.hole}. Delay of game.`, where);
        record = Math.max(record, t.secs);
      });
    }
    const gn = EXTRAS.gators?.[round.id]?.n || 0;
    if (gn) add(at(ri, 99, 0), '🐊', `${gn} gator${gn > 1 ? 's' : ''} spotted`, where);
    const bc = bragCfg();
    if (bc) bragShots(round.id).forEach((x) => add(at(ri, (x.hole || 1) - 1, 5) + (x.ts % 97) / 100, bc.gifAt && x.yds >= bc.gifAt ? '🕺' : x.yds >= bc.claim ? '🤯' : bc.shameUnder && x.yds < bc.shameUnder && shameFor(bc.player) ? '🙈' : '📏',
      x.yds >= bc.claim ? `${lbName(bc.player)}'s ${bc.club} actually went ${x.yds}` : bc.gifAt && x.yds >= bc.gifAt ? `${lbName(bc.player)}'s ${bc.club} went ${x.yds}!! Get the boys up` : x.yds === 0 ? `${lbName(bc.player)} chunked the ${bc.club}` : `${lbName(bc.player)}'s "${bc.claim}" ${bc.club}: ${x.yds} yds`, where));
    if (TRIP.pledge) {
      const v = roundVerdict(round.id);
      if (v.verdict === 'pass') add(at(ri, 98, 0), '🗳', `${lbName(TRIP.pledge)} survived the vote (${v.pass}–${v.ball})`, where);
      if (v.verdict === 'blackball') add(at(ri, 98, 0), '⚫', `${lbName(TRIP.pledge)} got blackballed (${v.ball}–${v.pass})${TRIP.pledgeFail?.wire ? '. ' + TRIP.pledgeFail.wire : ''}`, where);
    }
  });
  // Before the first tee: calcutta bids and new quotes
  const pre = (ts) => (ts ? ts / 1e13 - 1 : -1);
  Object.entries(EXTRAS.calcutta?.lots || {}).forEach(([p, lot]) => {
    if (lot?.owner) add(pre(lot.ts), '💰', `${lbName(lot.owner)} leads the bidding on ${lbName(p)} at $${lot.amount}`, 'Calcutta');
  });
  // New quotes are announced but never shown: they stay sealed until they pop up on a sticker, recap or award
  Object.entries(EXTRAS.quotes || {}).forEach(([p, qs]) => Object.values(qs || {}).forEach((q) => {
    if (q?.text) add(pre(q.ts), '🤫', `Someone sealed a new ${lbName(p)} quote`, 'Quote vault');
  }));
  ev.sort((a, b) => b.k - a.k);
  return ev;
}

function FeedCard({ scores, snakes, ctp, sideBets }) {
  const [more, setMore] = useState(false);
  const ev = buildFeed(scores, snakes, ctp, sideBets);
  const shown = ev.slice(0, more ? 30 : 5);
  return (
    <div style={cardStyle()}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
        <span className="pulse-dot" style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#c44b4b', display: 'inline-block' }}></span>
        <span style={cardTitle()}>THE WIRE</span>
        <span style={{ fontSize: '9px', opacity: 0.5, marginLeft: 'auto' }}>live from the course</span>
      </div>
      {ev.length === 0 && <div style={{ fontSize: '12px', opacity: 0.6, fontStyle: 'italic' }}>Quiet… too quiet. Nothing's happened yet.</div>}
      {shown.map((e, i) => (
        <div key={i} style={{ display: 'flex', gap: '8px', padding: '6px 0', borderTop: i ? '1px solid rgba(212, 165, 116, 0.12)' : 'none', alignItems: 'baseline' }}>
          <span style={{ fontSize: '15px', width: '20px', textAlign: 'center' }}>{e.icon}</span>
          <span style={{ fontSize: '12px', flex: 1, lineHeight: 1.35 }}>{e.text}</span>
          <span style={{ fontSize: '9px', opacity: 0.45, whiteSpace: 'nowrap' }}>{e.where}</span>
        </div>
      ))}
      {ev.length > 5 && (
        <button onClick={() => setMore(!more)} style={{ marginTop: '6px', background: 'transparent', border: 'none', color: '#d4a574', fontSize: '10px', letterSpacing: '0.8px', padding: 0 }}>
          {more ? 'SHOW LESS ▲' : `SHOW MORE (${Math.min(ev.length, 30) - 5}) ▼`}
        </button>
      )}
    </div>
  );
}

// ---------- gator watch ----------
const gatorCfg = () => TRIP.gatorOU || null;
function computeGatorDebts(round, scores) {
  const cfg = gatorCfg();
  const g = EXTRAS.gators?.[round.id];
  if (!cfg || !g || g.line == null || !roundFinished(round, scores)) return [];
  const n = g.n || 0;
  if (n === g.line) return [];
  const win = n > g.line ? 'over' : 'under';
  const picks = g.picks || {};
  const winners = PLAYERS.filter((p) => picks[p] === win);
  const losers = PLAYERS.filter((p) => picks[p] && picks[p] !== win);
  const debts = [];
  losers.forEach((from) => winners.forEach((to) => debts.push({ from, to, amount: cfg.value })));
  return debts;
}

function GatorCard({ round, scores }) {
  const cfg = gatorCfg();
  const g = EXTRAS.gators?.[round.id] || {};
  const n = g.n || 0;
  const line = g.line ?? cfg.defaultLine;
  const picks = g.picks || {};
  const locked = !!EXTRAS.locks?.[round.id];
  const picksOpen = !locked && n === 0;
  const finished = roundFinished(round, scores);
  const bump = (d) => {
    if (locked) return;
    if (g.line == null) EXTRAS.patch('gators', [round.id, 'line'], line);
    EXTRAS.patch('gators', [round.id, 'n'], Math.max(0, n + d) || null);
    if (d > 0) announce('gator', null, 0, round, { n: n + 1 });
  };
  const setLine = (v) => picksOpen && EXTRAS.patch('gators', [round.id, 'line'], Math.max(0.5, v));
  const pick = (p, side) => {
    if (!picksOpen) return;
    if (g.line == null) EXTRAS.patch('gators', [round.id, 'line'], line);
    EXTRAS.patch('gators', [round.id, 'picks', p], picks[p] === side ? null : side);
  };
  const result = finished && g.line != null ? (n > line ? 'over' : 'under') : null;
  return (
    <div style={{ ...cardStyle('rgba(107, 158, 78, 0.5)'), marginTop: '12px', marginBottom: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={cardTitle('#8fc06e')}>🐊 GATOR WATCH</span>
        <span style={{ fontSize: '10px', opacity: 0.6 }}>O/U {line} · ${cfg.value} a man</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '14px', margin: '10px 0' }}>
        <button disabled={locked || n === 0} onClick={() => bump(-1)} style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'transparent', border: '1px solid rgba(143, 192, 110, 0.5)', color: '#8fc06e', fontSize: '20px', opacity: locked || n === 0 ? 0.3 : 1 }}>−</button>
        <div style={{ textAlign: 'center', minWidth: '70px' }}>
          <div style={{ fontFamily: '"Fraunces", Georgia, serif', fontSize: '40px', lineHeight: 1 }}>{n}</div>
          <div style={{ fontSize: '9px', opacity: 0.6, letterSpacing: '0.8px' }}>SPOTTED</div>
        </div>
        <button disabled={locked} onClick={() => bump(1)} style={{ padding: '10px 16px', borderRadius: '14px', background: '#6b9e4e', border: 'none', color: '#0a1f0f', fontSize: '12px', fontWeight: 700, letterSpacing: '0.6px', opacity: locked ? 0.3 : 1 }}>+ GATOR</button>
      </div>
      {picksOpen && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '10px', marginBottom: '8px' }}>
          <span style={{ opacity: 0.6 }}>LINE</span>
          <button onClick={() => setLine(line - 1)} style={pillBtn(false, '#8fc06e')}>−</button>
          <span style={{ fontWeight: 700, color: '#8fc06e', fontSize: '13px' }}>{line}</span>
          <button onClick={() => setLine(line + 1)} style={pillBtn(false, '#8fc06e')}>+</button>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px' }}>
        {PLAYERS.map((p) => (
          <div key={p} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', background: 'rgba(0,0,0,0.2)', padding: '5px 7px', borderRadius: '12px' }}>
            <span style={{ fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lbName(p)}</span>
            <span style={{ display: 'flex', gap: '3px' }}>
              {['over', 'under'].map((s) => (
                <button key={s} disabled={!picksOpen} onClick={() => pick(p, s)} style={{ ...pillBtn(picks[p] === s, result && picks[p] === s ? (result === s ? '#6b9e4e' : '#c44b4b') : '#8fc06e'), padding: '4px 6px', fontSize: '9px', opacity: !picksOpen && picks[p] !== s ? 0.35 : 1 }}>{s === 'over' ? 'O' : 'U'}</button>
              ))}
            </span>
          </div>
        ))}
      </div>
      <div style={{ fontSize: '9px', opacity: 0.55, marginTop: '8px', textAlign: 'center' }}>
        {result ? `Final: ${n} gators · the ${result.toUpperCase()} hits` : picksOpen ? 'Set the line and pick before the first sighting · picks lock at gator #1' : 'Picks locked · settles when the round is done'}
      </div>
    </div>
  );
}

// ---------- evidence photos ----------
async function compressPhoto(file, max = 900, quality = 0.62) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * s);
    c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function EvidencePhotos({ round, holeIdx }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);
  const locked = !!EXTRAS.locks?.[round.id];
  const list = Object.entries(EXTRAS.photos?.[round.id]?.[holeIdx] || {}).sort((a, b) => Number(a[0]) - Number(b[0]));
  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const d = await compressPhoto(file);
      await EXTRAS.patch('photos', [round.id, holeIdx, Date.now()], { d, ts: Date.now() });
    } catch (err) {
      alert("Couldn't add that photo.");
    }
    setBusy(false);
  };
  const remove = (key) => {
    if (!confirm('Delete this photo?')) return;
    EXTRAS.patch('photos', [round.id, holeIdx, key], null);
    setOpen(null);
  };
  return (
    <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
      <input ref={inputRef} type="file" accept="image/*" onChange={onFile} style={{ display: 'none' }} />
      <button
        onClick={() => inputRef.current?.click()}
        disabled={busy || locked}
        style={{ padding: '7px 10px', background: 'transparent', border: '1px dashed rgba(212, 165, 116, 0.45)', color: '#d4a574', borderRadius: '14px', fontSize: '10px', letterSpacing: '0.8px', fontWeight: 600, opacity: locked ? 0.4 : 1 }}
      >{busy ? 'UPLOADING…' : '📸 ADD EVIDENCE'}</button>
      {list.map(([key, ph]) => (
        <img key={key} src={ph.d} alt="evidence" onClick={() => setOpen(key)} style={{ width: '38px', height: '38px', objectFit: 'cover', borderRadius: '8px', border: '1px solid rgba(212, 165, 116, 0.4)' }} />
      ))}
      {open && (() => {
        const ph = EXTRAS.photos?.[round.id]?.[holeIdx]?.[open];
        if (!ph) return null;
        return (
          <div onClick={() => setOpen(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 1000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
            <img src={ph.d} alt="evidence" style={{ maxWidth: '100%', maxHeight: '78vh', borderRadius: '12px' }} />
            <div style={{ fontSize: '11px', opacity: 0.7, marginTop: '10px' }}>{round.name} · hole {holeIdx + 1} · {new Date(ph.ts).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</div>
            {!locked && <button onClick={(e) => { e.stopPropagation(); remove(open); }} style={{ marginTop: '12px', padding: '8px 14px', background: 'transparent', border: '1px solid rgba(196, 75, 75, 0.6)', color: '#c44b4b', borderRadius: '14px', fontSize: '10px', letterSpacing: '0.8px' }}>DELETE PHOTO</button>}
          </div>
        );
      })()}
    </div>
  );
}

// ---------- round money (for the recap) ----------
function roundMoney(round, scores, snakes, ctp, sideBets) {
  const r = computeRoundResults(round, scores, snakes, ctp);
  const money = zeroMap();
  const add = (list) => list.forEach(({ from, to, amount }) => {
    if (money[from] != null) money[from] -= amount;
    if (money[to] != null) money[to] += amount;
  });
  add(r.strokeDebts); add(r.matchDetails); add(r.snakeDebts); add(r.ctpDebts);
  add(computeOUDebts(round, scores)); add(computeGatorDebts(round, scores));
  Object.values(sideBets?.[round.id] || {}).forEach((bets) => (Array.isArray(bets) ? bets : Object.values(bets || {})).forEach((bet) => {
    if (!bet?.winner || !PLAYERS.includes(bet.winner) || isCostBet(bet)) return;
    if ((bet.type || '1v1') === 'everyone') {
      (bet.players || PLAYERS).filter((p) => PLAYERS.includes(p) && p !== bet.winner).forEach((l) => add([{ from: l, to: bet.winner, amount: bet.amount }]));
    } else {
      const loser = bet.winner === bet.player1 ? bet.player2 : bet.player1;
      if (PLAYERS.includes(loser)) add([{ from: loser, to: bet.winner, amount: bet.amount }]);
    }
  }));
  return { r, money };
}

// ---------- shareable recap card ----------
function wrapText(ctx, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  words.forEach((w) => {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  });
  if (line) lines.push(line);
  return lines;
}

async function makeRecapImage(round, scores, snakes, ctp, sideBets) {
  const { r, money } = roundMoney(round, scores, snakes, ctp, sideBets);
  const rs = scores[round.id] || {};
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  try {
    await Promise.all(['700 64px Fraunces', '600 30px Inter', '700 30px Inter', 'italic 500 34px Fraunces'].map((f) => document.fonts.load(f)));
  } catch (e) { /* fall back to system fonts */ }
  const SERIF = '"Fraunces", Georgia, serif';
  const SANS = 'Inter, -apple-system, sans-serif';
  const bg = x.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#14361d'); bg.addColorStop(1, '#06140a');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(212,165,116,0.55)'; x.lineWidth = 4; x.strokeRect(28, 28, W - 56, H - 56);

  let y = 60;
  if (TRIP.logo) {
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = TRIP.logo; });
      const s = 250;
      x.drawImage(img, (W - s) / 2, y, s, s * (img.height / img.width));
      y += s * (img.height / img.width) + 20;
    } catch (e) { y += 20; }
  }
  x.textAlign = 'center';
  x.fillStyle = '#d4a574'; x.font = `700 24px ${SANS}`;
  x.fillText(`ROUND RECAP · ${round.day.toUpperCase()}`, W / 2, y + 10); y += 70;
  x.fillStyle = '#f4ead5'; x.font = `700 68px ${SERIF}`;
  x.fillText(round.name, W / 2, y); y += 50;

  // Table: player, gross, net, match pts, money
  const order = [...PLAYERS].sort((a, b) => money[b] - money[a]);
  const cols = [110, 520, 660, 800, 970];
  x.font = `700 20px ${SANS}`; x.fillStyle = 'rgba(244,234,213,0.55)';
  ['PLAYER', 'GROSS', 'NET', 'MATCH', '$'].forEach((h, i) => { x.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center'; x.fillText(h, cols[i], y); });
  y += 18;
  order.forEach((p, i) => {
    y += 62;
    if (i === 0) { x.fillStyle = 'rgba(212,165,116,0.14)'; x.fillRect(80, y - 44, W - 160, 60); }
    x.textAlign = 'left'; x.fillStyle = '#f4ead5'; x.font = `600 34px ${SANS}`;
    x.fillText((i === 0 ? '👑 ' : '') + lbName(p), cols[0], y);
    x.textAlign = 'center'; x.font = `600 32px ${SANS}`;
    x.fillText(String(r.grossStrokes[p] ?? '—'), cols[1], y);
    x.fillText(String(r.netStrokes[p] ?? '—'), cols[2], y);
    const mp = r.matchPoints[p] || 0;
    x.fillText((mp > 0 ? '+' : '') + mp, cols[3], y);
    x.textAlign = 'right'; x.font = `700 34px ${SANS}`;
    x.fillStyle = money[p] > 0 ? '#8fc06e' : money[p] < 0 ? '#e07070' : '#f4ead5';
    x.fillText(fmtMoney(money[p]), cols[4], y);
  });
  y += 70;

  // Highlights
  const lines = [];
  if (r.nassau) {
    const seg = r.nassau.segments.map((s) => `${s.label.replace(' 9', '')}: ${s.complete ? (s.winners.length === PLAYERS.length ? 'push' : s.winners.map(lbName).join(' & ')) : '—'}`);
    lines.push(['🏆', 'NASSAU  ' + seg.join('  ·  ')]);
  }
  let best = null, worst = null, birdies = 0;
  for (let h = 0; h < round.holes; h++) {
    PLAYERS.forEach((p) => {
      const g = parseInt(rs[h]?.[p], 10);
      if (isNaN(g)) return;
      const d = g - (round.pars[h] || 4);
      if (d < 0) birdies++;
      if (!best || d < best.d) best = { p, d, g, h };
      if (!worst || d > worst.d) worst = { p, d, g, h };
    });
  }
  if (best && best.d < 0) lines.push(['🐦', `${birdies} birdie${birdies === 1 ? '' : 's'} · best: ${lbName(best.p)} made ${best.g} on #${best.h + 1}`]);
  if (worst && worst.d >= 2) lines.push(['💥', `Blow-up: ${lbName(worst.p)} made ${worst.g} on #${worst.h + 1}`]);
  const snakeTotal = r.snakePayment?.totalSnakes || 0;
  if (snakeTotal) lines.push(['🐍', `${snakeTotal} snake${snakeTotal === 1 ? '' : 's'}${r.snakePayment.losers?.length ? ` · ${r.snakePayment.losers.map(lbName).join(' & ')} holding it` : ''}`]);
  const gn = EXTRAS.gators?.[round.id]?.n;
  if (gn) lines.push(['🐊', `${gn} gator${gn === 1 ? '' : 's'} spotted`]);
  if (TRIP.pledge) {
    const t = pledgeTally().byRound[round.id];
    const gr = t ? pledgeGrade(t.pass, t.fail) : null;
    const v = roundVerdict(round.id);
    const verdict = v.verdict === 'pass' ? ` · survived the vote ${v.pass}–${v.ball}` : v.verdict === 'blackball' ? ` · BLACKBALLED ${v.ball}–${v.pass}` : '';
    lines.push(['🎓', `${lbName(TRIP.pledge)} report card: ${gr && gr.pct != null ? `${gr.letter} (${gr.pct}%)` : 'ungraded'}${verdict}`]);
  }
  x.textAlign = 'left';
  lines.forEach(([icon, text]) => {
    x.font = `500 30px ${SANS}`; x.fillStyle = '#f4ead5';
    x.fillText(icon, 100, y);
    const w = wrapText(x, text, W - 260);
    w.slice(0, 2).forEach((ln, i) => x.fillText(ln, 150, y + i * 38));
    y += 38 * Math.min(2, w.length) + 18;
  });

  // Quote of the day
  const qp = TRIP.pledge || PLAYERS[0];
  const quote = seededPick(quotesFor(qp), round.id + (scores[round.id] ? Object.keys(scores[round.id]).length : 0));
  if (quote) {
    y = Math.max(y + 20, H - 230);
    x.textAlign = 'center'; x.fillStyle = '#d4a574'; x.font = `italic 500 34px ${SERIF}`;
    const ql = wrapText(x, `“${quote}”`, W - 220).slice(0, 2);
    ql.forEach((ln, i) => x.fillText(ln, W / 2, y + i * 44));
    x.font = `600 22px ${SANS}`; x.fillStyle = 'rgba(244,234,213,0.6)';
    x.fillText(`— ${lbName(qp)}`, W / 2, y + ql.length * 44 + 8);
  }
  x.textAlign = 'center'; x.font = `600 20px ${SANS}`; x.fillStyle = 'rgba(244,234,213,0.4)';
  x.fillText(TRIP.title.toUpperCase(), W / 2, H - 56);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

function RecapButton({ round, scores, snakes, ctp, sideBets }) {
  const [img, setImg] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!roundFinished(round, scores)) return null;
  const build = async () => {
    setBusy(true);
    try {
      const blob = await makeRecapImage(round, scores, snakes, ctp, sideBets);
      setImg({ blob, url: URL.createObjectURL(blob) });
    } finally { setBusy(false); }
  };
  const fileName = `herbtown-${round.id}.png`;
  const share = async () => {
    const file = new File([img.blob], fileName, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: `${round.name} recap` }); } catch (e) { /* cancelled */ }
    } else {
      const a = document.createElement('a'); a.href = img.url; a.download = fileName; a.click();
    }
  };
  return (
    <>
      <button
        onClick={build}
        disabled={busy}
        style={{ width: '100%', marginTop: '14px', padding: '14px', background: 'linear-gradient(90deg, #d4a574, #c090d0)', border: 'none', color: '#0a1f0f', borderRadius: '14px', fontSize: '11px', letterSpacing: '1.2px', fontWeight: 700 }}
      >{busy ? 'BUILDING RECAP…' : '📤 SHARE ROUND RECAP'}</button>
      {img && (
        <div onClick={() => setImg(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 1000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '20px', gap: '12px' }}>
          <img src={img.url} alt="Round recap" style={{ maxWidth: '100%', maxHeight: '74vh', borderRadius: '10px' }} onClick={(e) => e.stopPropagation()} />
          <div style={{ display: 'flex', gap: '8px' }} onClick={(e) => e.stopPropagation()}>
            <button onClick={share} style={{ ...pillBtn(true), padding: '12px 18px', fontSize: '11px' }}>SEND TO THE GROUP CHAT</button>
            <button onClick={() => setImg(null)} style={{ ...pillBtn(false), padding: '12px 18px', fontSize: '11px' }}>CLOSE</button>
          </div>
          <div style={{ fontSize: '10px', opacity: 0.5 }}>Or press and hold the image to save it</div>
        </div>
      )}
    </>
  );
}

// ---------- odds board ----------
function gauss() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const toMoneyline = (pct) => {
  const p = Math.min(99, Math.max(1, pct));
  const ml = p >= 50 ? -(p / (100 - p)) * 100 : ((100 - p) / p) * 100;
  const r = Math.round(ml / 5) * 5;
  return r > 0 ? '+' + r : String(r);
};
function pledgeSurvival() {
  if (!TRIP.pledge) return null;
  const st = pledgeStatus();
  if (st.status === 'passed') return 100;
  if (st.status === 'failed') return 0;
  const remaining = ROUNDS.length - st.decided;
  const need = st.need - st.passed;
  const p = (st.passed + 1) / (st.decided + 2);
  const choose = (n, k) => { let v = 1; for (let i = 1; i <= k; i++) v = (v * (n - k + i)) / i; return v; };
  let prob = 0;
  for (let k = Math.max(0, need); k <= remaining; k++) prob += choose(remaining, k) * p ** k * (1 - p) ** (remaining - k);
  return Math.round(prob * 100);
}
function simulateTripOdds(scores, snakes, ctp, sideBets, predictions, sims = 200) {
  // Each player's expected strokes over par on a hole: base + course strokes, nudged by how they're actually playing
  const base = 0.55;
  const resid = {}, count = {};
  PLAYERS.forEach((p) => { resid[p] = 0; count[p] = 0; });
  ROUNDS.forEach((round) => {
    for (let h = 0; h < round.holes; h++) PLAYERS.forEach((p) => {
      const g = parseInt(scores[round.id]?.[h]?.[p], 10);
      if (isNaN(g)) return;
      const par = round.pars[h] || 4;
      resid[p] += capAtTripleBogey(g, par) - par - (base + (round.strokes?.[p] || 0) / 18);
      count[p] += 1;
    });
  });
  const skill = Object.fromEntries(PLAYERS.map((p) => [p, resid[p] / (count[p] + 36)]));
  const allLocks = Object.fromEntries(ROUNDS.map((r) => [r.id, true]));
  const wins = zeroMap(), sum = zeroMap();
  for (let s = 0; s < sims; s++) {
    const sim = {};
    ROUNDS.forEach((round) => {
      const rs = scores[round.id] || {};
      const out = {};
      const form = Object.fromEntries(PLAYERS.map((p) => [p, gauss() * 0.15])); // good day / bad day
      for (let h = 0; h < round.holes; h++) {
        const hs = { ...(rs[h] || {}) };
        PLAYERS.forEach((p) => {
          if (hs[p] != null && hs[p] !== '') return;
          const hi = round.handicapIndex?.[h] || 9;
          const mean = base + (round.strokes?.[p] || 0) / 18 + skill[p] + form[p] + ((9.5 - hi) / 9.5) * 0.25;
          hs[p] = String((round.pars[h] || 4) + Math.max(-2, Math.round(mean + gauss() * 1.1)));
        });
        out[h] = hs;
      }
      sim[round.id] = out;
    });
    const { totals } = computeTripTotals(sim, snakes, ctp, sideBets, allLocks, predictions);
    const top = Math.max(...PLAYERS.map((p) => totals[p].total));
    const leaders = PLAYERS.filter((p) => totals[p].total === top);
    leaders.forEach((p) => { wins[p] += 1 / leaders.length; });
    PLAYERS.forEach((p) => { sum[p] += totals[p].total; });
  }
  return PLAYERS.map((p) => ({ p, pct: Math.round((wins[p] / sims) * 100), proj: Math.round(sum[p] / sims) })).sort((a, b) => b.pct - a.pct);
}

function OddsBoard({ scores, snakes, ctp, sideBets, predictions }) {
  const [odds, setOdds] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => {
      try { setOdds(simulateTripOdds(scores, snakes, ctp, sideBets, predictions)); } catch (e) { console.error('odds', e); }
    }, 350);
    return () => clearTimeout(t);
  }, [scores, snakes, ctp, sideBets, predictions, EXTRAS.ou, EXTRAS.gators, EXTRAS.calcutta]);
  const pledge = pledgeSurvival();
  const anyScores = ROUNDS.some((r) => Object.keys(scores[r.id] || {}).length > 0);
  return (
    <div style={cardStyle()}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }}>
        <span style={cardTitle()}>📊 THE ODDS BOARD</span>
        <span style={{ fontSize: '9px', opacity: 0.5 }}>{anyScores ? 'updates every hole' : 'opening lines'}</span>
      </div>
      <div style={{ fontSize: '9px', letterSpacing: '0.8px', opacity: 0.55, marginBottom: '4px' }}>TO WIN THE MOST MONEY</div>
      {!odds && <div style={{ fontSize: '11px', opacity: 0.6 }}>Running the numbers…</div>}
      {odds && odds.map(({ p, pct, proj }) => (
        <div key={p} style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 48px 52px', gap: '8px', alignItems: 'center', padding: '4px 0' }}>
          <span style={{ fontSize: '12px' }}>{lbName(p)}</span>
          <span style={{ height: '6px', background: 'rgba(0,0,0,0.3)', borderRadius: '3px', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: '#d4a574' }}></span>
          </span>
          <span style={{ fontSize: '12px', fontWeight: 700, textAlign: 'right' }}>{pct >= 100 ? '>99' : pct <= 0 ? '<1' : pct}%</span>
          <span style={{ fontSize: '10px', opacity: 0.6, textAlign: 'right' }}>{toMoneyline(pct)}</span>
        </div>
      ))}
      {odds && <div style={{ fontSize: '9px', opacity: 0.5, marginTop: '4px' }}>Projected finish: {odds.map((o) => `${lbName(o.p)} ${fmtMoney(o.proj)}`).join(' · ')}</div>}
      {pledge != null && (
        <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid rgba(212, 165, 116, 0.15)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '12px' }}>🎓 {lbName(TRIP.pledge)} makes Herbtown</span>
          <span style={{ fontSize: '14px', fontWeight: 700, color: pledge >= 50 ? '#8fc06e' : '#e07070' }}>{pledge}% <span style={{ fontSize: '10px', opacity: 0.7, fontWeight: 400 }}>{pledge > 0 && pledge < 100 ? toMoneyline(pledge) : ''}</span></span>
        </div>
      )}
    </div>
  );
}

// ---------- calcutta auction ----------
const calcuttaCfg = () => TRIP.calcutta || null;
const getMe = () => (typeof localStorage !== 'undefined' && localStorage.getItem('herbtown-me')) || '';
// Who gets paid out of the pot, ranked by trip money. Ties split the places they cover.
function calcuttaResult(totalsByPlayer) {
  const cfg = calcuttaCfg();
  const lots = EXTRAS.calcutta?.lots || {};
  const pot = Object.values(lots).reduce((s, l) => s + (l?.amount || 0), 0);
  const paid = zeroMap(), won = zeroMap();
  Object.values(lots).forEach((l) => { if (l?.owner && paid[l.owner] != null) paid[l.owner] += l.amount || 0; });
  // Only golfers someone bought are in the running, so the whole pot always gets paid out
  const order = PLAYERS.filter((p) => lots[p]?.owner).sort((a, b) => totalsByPlayer[b] - totalsByPlayer[a]);
  const shares = cfg?.payouts || [];
  const playerShare = zeroMap();
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && totalsByPlayer[order[j + 1]] === totalsByPlayer[order[i]]) j++;
    const pool = shares.slice(i, j + 1).reduce((s, v) => s + v, 0);
    for (let k = i; k <= j; k++) playerShare[order[k]] = pool / (j - i + 1);
    i = j + 1;
  }
  PLAYERS.forEach((p) => {
    const owner = lots[p]?.owner;
    if (owner && won[owner] != null) won[owner] += pot * playerShare[p];
  });
  const net = Object.fromEntries(PLAYERS.map((p) => [p, won[p] - paid[p]]));
  return { pot, paid, won, net, order, playerShare, lots };
}
// Turn calcutta nets into who-pays-whom
function calcuttaDebts(net) {
  const payers = PLAYERS.filter((p) => net[p] < -0.005);
  const getters = PLAYERS.filter((p) => net[p] > 0.005);
  const gain = getters.reduce((s, p) => s + net[p], 0);
  const debts = [];
  payers.forEach((from) => getters.forEach((to) => debts.push({ from, to, amount: (-net[from] * net[to]) / gain })));
  return debts;
}

function CalcuttaCard({ scores, snakes, ctp, sideBets, locks, predictions }) {
  const cfg = calcuttaCfg();
  const [me, setMe] = useState(getMe());
  const [open, setOpen] = useState(!tripStarted());
  const data = EXTRAS.calcutta || {};
  const lots = data.lots || {};
  const closed = !!data.closed || tripStarted();
  const { totals } = computeTripTotals(scores, snakes, ctp, sideBets, locks, predictions);
  const base = Object.fromEntries(PLAYERS.map((p) => [p, totals[p].total - (totals[p].calcutta || 0)]));
  const res = calcuttaResult(base);
  const bid = (p) => {
    if (closed) return;
    if (!me) { alert('Pick who you are first ("Bidding as").'); return; }
    const amount = (lots[p]?.amount || 0) + cfg.increment;
    if (lots[p]?.owner === me) { alert(`You already have the high bid on ${lbName(p)}.`); return; }
    if (!confirm(`${lbName(me)}: bid $${amount} on ${lbName(p)}?`)) return;
    EXTRAS.patch('calcutta', ['lots', p], { owner: me, amount, ts: Date.now() });
    SFX.play('cash');
  };
  const clearLot = (p) => {
    if (closed || !lots[p]) return;
    if (confirm(`Clear the bid on ${lbName(p)}?`)) EXTRAS.patch('calcutta', ['lots', p], null);
  };
  const close = () => { if (confirm('Close the auction? No more bids after this.')) EXTRAS.patch('calcutta', ['closed'], true); };
  const pctLabel = (cfg.payouts || []).map((v, i) => `${['1st', '2nd', '3rd', '4th'][i]} ${Math.round(v * 100)}%`).join(' · ');
  return (
    <div style={cardStyle('rgba(201, 162, 39, 0.5)')}>
      <button onClick={() => setOpen(!open)} style={{ width: '100%', background: 'transparent', border: 'none', color: '#f4ead5', padding: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={cardTitle('#e0c060')}>💰 THE CALCUTTA</span>
        <span style={{ fontSize: '11px', opacity: 0.75 }}>Pot ${res.pot} {open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div style={{ marginTop: '10px' }}>
          <div style={{ fontSize: '10px', opacity: 0.65, lineHeight: 1.5, marginBottom: '10px' }}>
            Buy a golfer before the first tee. The pot pays the owners of the top money finishers: {pctLabel}. {closed ? 'Auction closed.' : `Bids go up $${cfg.increment} a tap.`}
          </div>
          {!closed && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '10px', opacity: 0.6 }}>BIDDING AS</span>
              {PLAYERS.map((p) => (
                <button key={p} onClick={() => { setMeGlobal(p); setMe(p); }} style={{ ...pillBtn(me === p, '#e0c060'), padding: '5px 8px' }}>{lbName(p)}</button>
              ))}
            </div>
          )}
          {PLAYERS.map((p) => {
            const lot = lots[p];
            const share = res.playerShare[p] * res.pot;
            return (
              <div key={p} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 0', borderTop: '1px solid rgba(212, 165, 116, 0.12)' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '13px' }}>{lbName(p)}</div>
                  <div style={{ fontSize: '10px', opacity: 0.6 }} onClick={() => clearLot(p)}>
                    {lot ? `$${lot.amount} · owned by ${lbName(lot.owner)}` : 'No bids yet'}
                    {lot && share > 0 ? ` · pays $${Math.round(share)} if it ended now` : ''}
                  </div>
                </div>
                {!closed && <button onClick={() => bid(p)} style={{ ...pillBtn(false, '#e0c060') }}>BID ${(lot?.amount || 0) + cfg.increment}</button>}
              </div>
            );
          })}
          {res.pot > 0 && (
            <div style={{ fontSize: '10px', opacity: 0.7, marginTop: '8px' }}>
              If the trip ended now: {PLAYERS.filter((p) => Math.abs(res.net[p]) > 0.5).map((p) => `${lbName(p)} ${fmtMoney(res.net[p])}`).join(' · ') || 'everyone breaks even'}
            </div>
          )}
          <div style={{ fontSize: '9px', opacity: 0.5, marginTop: '6px' }}>Calcutta money goes into the ledger once every round is locked. Tap a bid line to clear it.</div>
          {!closed && Object.keys(lots).length > 0 && (
            <button onClick={close} style={{ marginTop: '10px', ...pillBtn(false, '#e0c060'), width: '100%', padding: '10px' }}>🔨 CLOSE THE AUCTION</button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- add a quote (open until the trip starts) ----------
function QuoteBox() {
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState(TRIP.pledge || PLAYERS[0]);
  const [text, setText] = useState('');
  if (tripStarted()) return null;
  const added = Object.keys(EXTRAS.quotes?.[who] || {}).length;
  const total = Object.values(EXTRAS.quotes || {}).reduce((s, q) => s + Object.keys(q || {}).length, 0);
  const [sealed, setSealed] = useState(false);
  const save = () => {
    const t = text.trim().replace(/^["“]|["”]$/g, '');
    if (!t) return;
    EXTRAS.patch('quotes', [who, Date.now()], { text: t, ts: Date.now() });
    setText('');
    setSealed(true);
    setTimeout(() => setSealed(false), 2500);
  };
  return (
    <div style={cardStyle('rgba(192, 144, 208, 0.45)')}>
      <button onClick={() => setOpen(!open)} style={{ width: '100%', background: 'transparent', border: 'none', color: '#f4ead5', padding: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={cardTitle('#c090d0')}>🤫 THE QUOTE VAULT</span>
        <span style={{ fontSize: '10px', opacity: 0.6 }}>{total ? `${total} sealed · ` : ''}open until {TRIP.dates.split('–')[0]} {open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div style={{ marginTop: '10px' }}>
          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '8px' }}>
            {PLAYERS.map((p) => <button key={p} onClick={() => setWho(p)} style={{ ...pillBtn(who === p, '#c090d0'), padding: '5px 9px' }}>{lbName(p)}</button>)}
          </div>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`Something ${lbName(who)} actually said…`}
            rows={2}
            style={{ width: '100%', padding: '10px', background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(192, 144, 208, 0.4)', color: '#f4ead5', fontSize: '13px', resize: 'none' }}
          />
          <button onClick={save} disabled={!text.trim()} style={{ ...pillBtn(true, '#c090d0'), width: '100%', padding: '10px', marginTop: '6px', opacity: text.trim() ? 1 : 0.4 }}>ADD TO {lbName(who).toUpperCase()}'S QUOTES</button>
          {sealed && <div className="fade-in" style={{ fontSize: '12px', color: '#c090d0', textAlign: 'center', marginTop: '8px' }}>🔒 Sealed. Nobody sees it until it pops up.</div>}
          <div style={{ fontSize: '10px', opacity: 0.6, marginTop: '8px', textAlign: 'center' }}>{added ? `${added} sealed for ${lbName(who)}` : `Nothing sealed for ${lbName(who)} yet`}</div>
          <div style={{ fontSize: '9px', opacity: 0.5, marginTop: '6px' }}>Quotes stay hidden. They pop up at random on snake stickers, round recaps and the nightly awards, and the full vault opens after the last putt.</div>
        </div>
      )}
    </div>
  );
}



// ---------- the brag: "my 4 iron goes 220" ----------
const bragCfg = () => TRIP.brag || null;
const vaultOpen = () => TRIP.status === 'past' || ROUNDS.every((r) => !!EXTRAS.locks?.[r.id]);
function bragShots(roundId) {
  const all = roundId ? { [roundId]: EXTRAS.brag?.[roundId] } : EXTRAS.brag || {};
  return Object.entries(all).flatMap(([rid, list]) => Object.entries(list || {}).map(([ts, v]) => ({ rid, ts: Number(ts), ...v }))).filter((x) => x.yds != null).sort((a, b) => a.ts - b.ts);
}
function bragStats(shots) {
  const cfg = bragCfg();
  const n = shots.length;
  const avg = n ? Math.round(shots.reduce((s, x) => s + x.yds, 0) / n) : null;
  const best = n ? Math.max(...shots.map((x) => x.yds)) : null;
  const made = shots.filter((x) => x.yds >= cfg.claim).length;
  return { n, avg, best, made, short: avg != null ? cfg.claim - avg : null };
}
const bragVerdict = (yds, claim) => (yds >= claim ? 'HE WAS RIGHT?!' : yds === 0 ? 'CHUNKED IT' : claim - yds >= 40 ? 'NOT EVEN CLOSE' : claim - yds >= 20 ? 'NEW YORK DISTANCE' : 'CLOSE. STILL SHORT.');

function BragMeter({ avg, best, claim }) {
  const max = claim + 20;
  const pct = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  return (
    <div style={{ position: 'relative', height: '44px', margin: '10px 0 2px' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: '12px', height: '10px', borderRadius: '6px', background: 'rgba(244, 234, 213, 0.08)' }} />
      {avg != null && <div style={{ position: 'absolute', left: 0, top: '12px', height: '10px', width: pct(avg), borderRadius: '6px', background: 'linear-gradient(90deg, #c44b4b, #d4a574)', transition: 'width 0.6s' }} />}
      {best != null && <div title="longest" style={{ position: 'absolute', left: pct(best), top: '8px', width: '2px', height: '18px', background: '#8fc06e' }} />}
      <div style={{ position: 'absolute', left: pct(claim), top: 0, transform: 'translateX(-50%)', textAlign: 'center' }}>
        <div style={{ width: '2px', height: '28px', margin: '0 auto', background: '#e0c060', boxShadow: '0 0 8px #e0c060' }} />
      </div>
      <div style={{ position: 'absolute', left: pct(claim), top: '30px', transform: 'translateX(-50%)', fontSize: '9px', color: '#e0c060', letterSpacing: '0.6px', whiteSpace: 'nowrap' }}>THE CLAIM · {claim}</div>
    </div>
  );
}

function BragCard({ round }) {
  const cfg = bragCfg();
  const [open, setOpen] = useState(false);
  if (!cfg || !PLAYERS.includes(cfg.player)) return null;
  const locked = !!EXTRAS.locks?.[round.id];
  const shots = bragShots(round.id);
  const trip = bragStats(bragShots());
  const last = shots[shots.length - 1];
  const log = (yds, hole) => {
    EXTRAS.patch('brag', [round.id, Date.now()], { yds, hole });
    setOpen(false);
    const short = cfg.claim - yds;
    if (cfg.gif && yds >= cfg.gifAt) { SFX.play('birdie'); celebrate({ gif: cfg.gif, title: `${yds} YARDS`, sub: yds >= cfg.claim ? `${lbName(cfg.player)}'s ${cfg.club} actually got there` : `${lbName(cfg.player)}'s ${cfg.club} is ALIVE`, confetti: true, color: '#8fc06e', ms: 5000 }); }
    else if (yds >= cfg.claim) { SFX.play('birdie'); celebrate({ emoji: '🤯', title: `${yds} YARDS`, sub: `${lbName(cfg.player)}'s ${cfg.club} actually got there`, confetti: true, color: '#8fc06e' }); }
    else if (cfg.shameUnder && yds < cfg.shameUnder && shameFor(cfg.player)) { SFX.play('trombone'); celebrate({ video: shameFor(cfg.player).video, title: yds === 0 ? 'CHUNKED IT' : `${yds} YARDS`, sub: `${short} short of ${cfg.claim}. The ${cfg.club} strikes again.`, color: '#e07070', ms: 6000 }); }
    else { SFX.play('trombone'); celebrate({ emoji: '📏', title: yds === 0 ? 'CHUNKED IT' : `${yds} YARDS`, sub: `${short} short of ${cfg.claim}. ${bragVerdict(yds, cfg.claim)}`, color: '#e07070' }); }
    pushNotify(`${round.id}-brag-${Date.now()}`, cfg.gifAt && yds >= cfg.gifAt && yds < cfg.claim ? `🕺 ${lbName(cfg.player)}'s ${cfg.club}: ${yds} yds!!` : yds >= cfg.claim ? `🤯 ${lbName(cfg.player)}'s ${cfg.club}: ${yds} yds` : `📏 ${lbName(cfg.player)}'s "220" ${cfg.club}: ${yds} yds`, yds >= cfg.claim ? 'Somebody check the wind' : `${short} yards short of the brag · ${shortCourse(round)}`);
  };
  const yards = [0, 150, 160, 170, 180, 185, 190, 195, 200, 205, 210, 215, 220, 230];
  return (
    <div style={cardStyle('rgba(224, 192, 96, 0.45)')}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <PlayerAvatar player={cfg.player} size={38} />
        <div style={{ flex: 1 }}>
          <div style={cardTitle('#e0c060')}>📏 THE {cfg.club.toUpperCase()} FILES</div>
          <div style={{ fontSize: '11px', fontStyle: 'italic', opacity: 0.75, marginTop: '2px' }}>"{cfg.quote}"</div>
        </div>
      </div>
      <BragMeter avg={trip.avg} best={trip.best} claim={cfg.claim} />
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', opacity: 0.85 }}>
        <span>{trip.n ? <>Trip avg <b style={{ color: '#e07070' }}>{trip.avg}</b> · {trip.short > 0 ? `${trip.short} short` : 'he might be right'}</> : 'No evidence yet'}</span>
        <span>{trip.made}/{trip.n} reached {cfg.claim}</span>
      </div>
      {last && <div style={{ fontSize: '10px', opacity: 0.6, marginTop: '4px' }}>Last one: {last.yds === 0 ? 'chunked' : `${last.yds} yds`} on #{last.hole} · {bragVerdict(last.yds, cfg.claim).toLowerCase()}</div>}
      {!locked && (open ? (
        <div style={{ marginTop: '10px' }}>
          <div style={{ fontSize: '10px', opacity: 0.6, marginBottom: '6px' }}>How far did it actually go?</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px' }}>
            {yards.map((y) => (
              <button key={y} onClick={() => log(y, round._hole || 1)} style={{ padding: '9px 0', borderRadius: '12px', fontSize: '13px', fontWeight: 700, background: y >= cfg.claim ? 'rgba(143, 192, 110, 0.18)' : 'rgba(244, 234, 213, 0.05)', border: `1px solid ${y >= cfg.claim ? '#8fc06e' : 'rgba(224, 192, 96, 0.35)'}`, color: '#f4ead5' }}>
                {y === 0 ? '💩' : y === 230 ? '230+' : y}
              </button>
            ))}
            <button onClick={() => setOpen(false)} style={{ padding: '9px 0', borderRadius: '12px', fontSize: '11px', background: 'transparent', border: '1px solid rgba(224, 192, 96, 0.25)', color: '#d4a574' }}>×</button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: '6px', marginTop: '10px' }}>
          <button onClick={() => setOpen(true)} style={{ ...pillBtn(true, '#e0c060'), flex: 1, padding: '10px' }}>🏌️ {lbName(cfg.player).toUpperCase()} HIT {cfg.club.toUpperCase()}</button>
          {last && <button onClick={() => confirm('Undo the last ' + cfg.club + '?') && EXTRAS.patch('brag', [round.id, last.ts], null)} style={{ ...pillBtn(false, '#e0c060'), padding: '10px 12px' }}>UNDO</button>}
        </div>
      ))}
    </div>
  );
}

function BragHomeCard() {
  const cfg = bragCfg();
  if (!cfg || TRIP.status === 'past') return null;
  const t = bragStats(bragShots());
  return (
    <div style={cardStyle('rgba(224, 192, 96, 0.45)')}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={cardTitle('#e0c060')}>📏 {lbName(cfg.player).toUpperCase()}'S {cfg.club.toUpperCase()} · CLAIMED {cfg.claim}</span>
        <span style={{ fontSize: '10px', opacity: 0.6 }}>{t.n} on file</span>
      </div>
      <BragMeter avg={t.avg} best={t.best} claim={cfg.claim} />
      <div style={{ fontSize: '12px' }}>
        {t.n === 0 ? <span style={{ opacity: 0.7 }}>Waiting on the first one. Log it from the round screen.</span>
          : <>Actual average <b style={{ color: '#e07070', fontSize: '15px' }}>{t.avg}</b>{t.short > 0 ? <> · <b>{t.short} yards</b> of pure confidence</> : ' · okay fine'} · longest {t.best}</>}
      </div>
    </div>
  );
}


// ---------- hype photos: pop up when Frosty or Limp Dick does something good ----------
// TRIP.hype = { Player: { photos: [...], parIsGood } } — one photo at random each time
const hypePlayers = () => Object.keys(TRIP.hype || {}).filter((q) => PLAYERS.includes(q));
const hypeCfg = () => (hypePlayers().length ? TRIP.hype : null);
const hypePhotoFor = (player) => {
  const list = hypePlayers().includes(player) ? TRIP.hype[player].photos : null;
  return list && list.length ? list[Math.floor(Math.random() * list.length)] : null;
};
// A hype player's team took both points (low + high) on the hole: returns that player, or null
function hypeSwept(round, h, hs) {
  if (!hypeCfg() || RULES.matchScoring !== 'lowHigh') return null;
  const sides = getHoleSides(round, h);
  if (!sides || sides.soloPlayer || !PLAYERS.every((q) => hs?.[q] != null && hs[q] !== '')) return null;
  const net = Object.fromEntries(PLAYERS.map((q) => [q, holeNet(round, hs, q, h)]));
  const { points } = teamHolePoints(sides, net);
  if (!(points.length === 2 && points[0].winners === points[1].winners)) return null;
  const mine = hypePlayers().filter((q) => points[0].winners.includes(q));
  return mine.length ? mine[Math.floor(Math.random() * mine.length)] : null;
}

// ---------- shame clips: Herby's whiff plays when he messes up ----------
const shameFor = (player) => (PLAYERS.includes(player) && TRIP.shame?.[player]) || null;
const shamePlayers = () => Object.keys(TRIP.shame || {}).filter((q) => PLAYERS.includes(q));

// ---------- duos: partners who win a hole together get their clip or photo ----------
// TRIP.duos = [{ players, video | photos, icon, title }]
const duoList = () => (TRIP.duos || []).filter((d) => d.players.every((q) => PLAYERS.includes(q)));
const duoCfg = () => (duoList().length ? duoList() : null);
// The duo (if any) that won this hole as partners
function duoWonHole(round, h, hs) {
  if (!duoCfg()) return null;
  const sides = getHoleSides(round, h);
  if (!sides || sides.soloPlayer || !PLAYERS.every((q) => hs?.[q] != null && hs[q] !== '')) return null;
  const net = Object.fromEntries(PLAYERS.map((q) => [q, holeNet(round, hs, q, h)]));
  const { points } = teamHolePoints(sides, net);
  return duoList().find((d) => {
    const mine = d.players.every((q) => sides.sideA.includes(q)) ? sides.sideA : d.players.every((q) => sides.sideB.includes(q)) ? sides.sideB : null;
    if (!mine) return false;
    const won = points.filter((pt) => pt.winners === mine).length;
    return won > points.length - won;
  }) || null;
}
const duoByIcon = (icon) => duoList().find((d) => d.icon === icon) || null;


// ---------- closest to the pin, in feet ----------
const CTP_FEET = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 25, 30, 35, 40, 50, 60];
const isCtpHole = (round, h) => h < round.holes && (round.type === 'cliffhangers' || (round.pars[h] || 4) === 3);
const ctpFeetOn = (roundId, h) => EXTRAS.ctpFeet?.[roundId]?.[h] || {};
// Who's closest on a hole from the feet entered: { leader, ft, tie } or null
function ctpLeader(roundId, h) {
  const on = Object.entries(ctpFeetOn(roundId, h)).filter(([q, v]) => PLAYERS.includes(q) && typeof v === 'number');
  if (!on.length) return null;
  const ft = Math.min(...on.map(([, v]) => v));
  const at = on.filter(([, v]) => v === ft).map(([q]) => q);
  return { leader: at.length === 1 ? at[0] : null, ft, tie: at.length > 1 ? at : null };
}
const fmtFt = (v) => (v === 'miss' ? 'missed' : `${v} ft`);

function CtpFeetCard({ round, holeIdx }) {
  const [picking, setPicking] = useState(null);
  const locked = !!EXTRAS.locks?.[round.id];
  const feet = ctpFeetOn(round.id, holeIdx);
  const lead = ctpLeader(round.id, holeIdx);
  const set = (player, v) => {
    setPicking(null);
    queueHoleMoments(holeIdx, 4000); // longer, so the rest of the group's feet can go in
    EXTRAS.patch('ctpFeet', [round.id, holeIdx, player], v);
    const next = { ...feet, [player]: v };
    if (v == null) delete next[player];
    const on = Object.entries(next).filter(([q, x]) => PLAYERS.includes(q) && typeof x === 'number');
    let winner = null;
    if (on.length) {
      const ft = Math.min(...on.map(([, x]) => x));
      const at = on.filter(([, x]) => x === ft);
      winner = at.length === 1 ? at[0][0] : undefined; // undefined = tie, leave it for a manual call
    }
    if (winner !== undefined && (EXTRAS.ctp?.[round.id]?.[holeIdx] || null) !== winner) EXTRAS.patch('ctp', [round.id, holeIdx], winner);
  };
  return (
    <div data-noswipe style={{ margin: '12px 0 4px', padding: '12px', borderRadius: '16px', background: 'rgba(212, 165, 116, 0.07)', border: '1px solid rgba(212, 165, 116, 0.3)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }}>
        <span style={cardTitle()}>📍 CLOSEST TO THE PIN</span>
        <span style={{ fontSize: '10px', opacity: 0.7 }}>
          {lead?.leader ? <>{lbName(lead.leader)} · <b>{lead.ft} ft</b></> : lead?.tie ? `Tie at ${lead.ft} ft · tap ⛳ to settle` : 'Feet from the pin'}
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px' }}>
        {PLAYERS.map((q) => {
          const v = feet[q];
          const isLead = lead?.leader === q;
          return (
            <button key={q} disabled={locked} onClick={() => setPicking(q)}
              style={{ padding: '8px 10px', borderRadius: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: isLead ? '#d4a574' : 'rgba(244, 234, 213, 0.04)', border: `1px solid ${isLead ? '#d4a574' : 'rgba(212, 165, 116, 0.25)'}`, color: isLead ? '#0a1f0f' : '#f4ead5' }}>
              <span style={{ fontSize: '12px', fontWeight: 600 }}>{isLead ? '📍 ' : ''}{lbName(q)}</span>
              <span style={{ fontSize: '12px', fontWeight: 700, opacity: v == null ? 0.4 : 1 }}>{v == null ? '—' : fmtFt(v)}</span>
            </button>
          );
        })}
      </div>
      {picking && (
        <div onClick={() => setPicking(null)} style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'flex-end' }}>
          <div onClick={(e) => e.stopPropagation()} className="fade-in" style={{ width: '100%', maxWidth: '500px', margin: '0 auto', background: '#10291a', borderTop: '1px solid rgba(212, 165, 116, 0.4)', borderRadius: '20px 20px 0 0', padding: '16px 14px', paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <PlayerAvatar player={picking} size={34} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '16px', fontWeight: 700 }}>{lbName(picking)}</div>
                <div style={{ fontSize: '10px', opacity: 0.6 }}>How many feet from the pin? Pace it off.</div>
              </div>
              <button onClick={() => setPicking(null)} style={{ background: 'transparent', border: 'none', color: '#d4a574', fontSize: '20px' }}>×</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '6px' }}>
              {CTP_FEET.map((n) => (
                <button key={n} onClick={() => set(picking, n)} style={{ padding: '11px 0', borderRadius: '12px', fontSize: '15px', fontWeight: 700, background: feet[picking] === n ? '#d4a574' : n <= 3 ? 'rgba(224, 192, 96, 0.15)' : 'rgba(244, 234, 213, 0.05)', border: `1px solid ${n <= 3 ? '#e0c060' : 'rgba(212, 165, 116, 0.25)'}`, color: feet[picking] === n ? '#0a1f0f' : '#f4ead5' }}>{n}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
              <button onClick={() => set(picking, 'miss')} style={{ ...pillBtn(feet[picking] === 'miss'), flex: 1, padding: '11px' }}>MISSED THE GREEN</button>
              {feet[picking] != null && <button onClick={() => set(picking, null)} style={{ flex: 1, padding: '11px', background: 'transparent', border: '1px solid rgba(196, 75, 75, 0.45)', color: '#c44b4b', borderRadius: '14px', fontSize: '10px', letterSpacing: '0.8px' }}>CLEAR</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- trip expenses (management fees) ----------
// Hotels, meals, carts, caddies... whoever fronted it gets paid back by everyone it's split with.
// Only the ledger's final settlement uses these; standings, odds and the Hall of Fame stay golf-only.
const isCostBet = (bet) => !!bet && (bet.cost === true || (TRIP.costBets || []).includes(String(bet.id)));
function costBetExpenses() {
  const out = [];
  Object.values(EXTRAS.sideBets || {}).forEach((holes) => Object.values(holes || {}).forEach((bets) => (Array.isArray(bets) ? bets : Object.values(bets || {})).forEach((bet) => {
    if (!isCostBet(bet) || !PLAYERS.includes(bet.winner)) return;
    const split = (bet.type || '1v1') === 'everyone' ? (bet.players || PLAYERS).filter((q) => PLAYERS.includes(q)) : [bet.player1, bet.player2].filter((q) => PLAYERS.includes(q));
    // a bet of $A "won" by the payer = each other player owes $A, i.e. an expense of A x players, split evenly
    out.push({ id: String(bet.id), desc: bet.comment || 'Trip cost', amount: bet.amount * split.length, paidBy: bet.winner, split });
  })));
  return out;
}
const expenseList = () => [...Object.entries(EXTRAS.expenses || {}).map(([id, e]) => ({ id, ...e })), ...costBetExpenses()].filter((e) => e && e.amount > 0).sort((a, b) => Number(a.id) - Number(b.id));
function expenseSummary() {
  const paid = zeroMap(), share = zeroMap();
  const debts = [];
  expenseList().forEach((e) => {
    const split = (e.split || PLAYERS).filter((p) => PLAYERS.includes(p));
    if (!PLAYERS.includes(e.paidBy) || split.length === 0) return;
    paid[e.paidBy] += e.amount;
    split.forEach((p) => {
      share[p] += e.amount / split.length;
      if (p !== e.paidBy) debts.push({ from: p, to: e.paidBy, amount: e.amount / split.length });
    });
  });
  const total = PLAYERS.reduce((sum, p) => sum + paid[p], 0);
  return { paid, share, debts, total, net: Object.fromEntries(PLAYERS.map((p) => [p, paid[p] - share[p]])) };
}
// Golf debts + expense debts, netted pairwise
function withExpenses(debts) {
  const all = {};
  PLAYERS.forEach((p) => { all[p] = {}; PLAYERS.forEach((q) => { if (p !== q) all[p][q] = debts[p]?.[q] || 0; }); });
  expenseSummary().debts.forEach(({ from, to, amount }) => { all[from][to] += amount; });
  const net = {};
  PLAYERS.forEach((p) => { net[p] = {}; PLAYERS.forEach((q) => { if (p !== q) net[p][q] = 0; }); });
  for (let i = 0; i < PLAYERS.length; i++) for (let j = i + 1; j < PLAYERS.length; j++) {
    const a = PLAYERS[i], b = PLAYERS[j];
    const d = all[a][b] - all[b][a];
    if (d > 0) net[a][b] = d; else if (d < 0) net[b][a] = -d;
  }
  return { debts: all, netDebts: net };
}

function ExpensesCard() {
  const manager = TRIP.expenseManager || PLAYERS[0];
  const [open, setOpen] = useState(false);
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState(PLAYERS.includes(getMe()) ? getMe() : manager);
  const [split, setSplit] = useState(PLAYERS);
  const list = expenseList();
  const sum = expenseSummary();
  const toggle = (p) => setSplit(split.includes(p) ? split.filter((x) => x !== p) : [...split, p]);
  const add = () => {
    const amt = Math.round(parseFloat(amount) * 100) / 100;
    if (!desc.trim() || !(amt > 0) || split.length === 0) return;
    const id = Date.now();
    EXTRAS.patch('expenses', [id], { desc: desc.trim(), amount: amt, paidBy, split, ts: id });
    setDesc(''); setAmount('');
  };
  const remove = (e) => { if (confirm(`Delete "${e.desc}" ($${e.amount})?`)) EXTRAS.patch('expenses', [e.id], null); };
  const inputStyle = { padding: '10px', background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(212, 165, 116, 0.35)', color: '#f4ead5', fontSize: '13px' };
  return (
    <div style={cardStyle('rgba(143, 192, 110, 0.45)')}>
      <button onClick={() => setOpen(!open)} style={{ width: '100%', background: 'transparent', border: 'none', color: '#f4ead5', padding: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={cardTitle('#8fc06e')}>🧾 {lbName(manager).toUpperCase()}'S MANAGEMENT FEES</span>
        <span style={{ fontSize: '11px', opacity: 0.75 }}>{sum.total ? `$${Math.round(sum.total)} · ${list.length} item${list.length === 1 ? '' : 's'}` : 'hotels, meals, etc.'} {open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div style={{ marginTop: '10px' }}>
          <div style={{ fontSize: '10px', opacity: 0.65, lineHeight: 1.5, marginBottom: '10px' }}>
            Log what someone fronted for the group. It's split evenly across whoever's checked and settles in the ledger's final payout. Not part of the golf money or the Hall of Fame.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: '6px' }}>
            <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Airbnb, Wed dinner, carts…" style={inputStyle} />
            <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="$" inputMode="decimal" type="number" style={inputStyle} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', marginTop: '8px' }}>
            <span style={{ fontSize: '9px', opacity: 0.6, width: '52px' }}>PAID BY</span>
            {PLAYERS.map((p) => <button key={p} onClick={() => setPaidBy(p)} style={{ ...pillBtn(paidBy === p, '#8fc06e'), padding: '5px 8px' }}>{lbName(p)}</button>)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', marginTop: '6px' }}>
            <span style={{ fontSize: '9px', opacity: 0.6, width: '52px' }}>SPLIT</span>
            {PLAYERS.map((p) => <button key={p} onClick={() => toggle(p)} style={{ ...pillBtn(split.includes(p), '#8fc06e'), padding: '5px 8px' }}>{split.includes(p) ? '✓ ' : ''}{lbName(p)}</button>)}
          </div>
          <button onClick={add} disabled={!desc.trim() || !(parseFloat(amount) > 0) || split.length === 0}
            style={{ ...pillBtn(true, '#8fc06e'), width: '100%', padding: '11px', marginTop: '8px', opacity: desc.trim() && parseFloat(amount) > 0 && split.length ? 1 : 0.4 }}>
            ADD EXPENSE{parseFloat(amount) > 0 && split.length ? ` · $${(parseFloat(amount) / split.length).toFixed(2)} each` : ''}
          </button>
          {list.length > 0 && (
            <div style={{ marginTop: '12px' }}>
              {list.map((e) => (
                <div key={e.id} style={{ display: 'flex', alignItems: 'baseline', gap: '8px', padding: '6px 0', borderTop: '1px solid rgba(212, 165, 116, 0.12)' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '12px' }}>{e.desc}</div>
                    <div style={{ fontSize: '9px', opacity: 0.55 }}>{lbName(e.paidBy)} paid · split {(e.split || PLAYERS).length === PLAYERS.length ? 'everyone' : (e.split || []).map(lbName).join(', ')}</div>
                  </div>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#d4a574' }}>${e.amount}</span>
                  <button onClick={() => remove(e)} style={{ background: 'transparent', border: 'none', color: 'rgba(196, 75, 75, 0.8)', fontSize: '13px' }}>×</button>
                </div>
              ))}
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${PLAYERS.length}, 1fr)`, gap: '6px', marginTop: '10px', textAlign: 'center' }}>
                {PLAYERS.map((p) => (
                  <div key={p} style={{ background: 'rgba(0,0,0,0.2)', borderRadius: '12px', padding: '6px 2px' }}>
                    <div style={{ fontSize: '9px', opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lbName(p)}</div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: sum.net[p] >= 0 ? '#8fc06e' : '#e07070' }}>{fmtMoney(sum.net[p])}</div>
                    <div style={{ fontSize: '8px', opacity: 0.5 }}>share ${Math.round(sum.share[p])}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ExpensesLedgerCard() {
  const sum = expenseSummary();
  if (!sum.total) return null;
  return (
    <div style={{ ...cardStyle('rgba(143, 192, 110, 0.45)'), marginTop: '24px', marginBottom: 0 }}>
      <div style={{ ...cardTitle('#8fc06e'), marginBottom: '8px' }}>🧾 TRIP EXPENSES · ${Math.round(sum.total)}</div>
      {PLAYERS.map((p) => (
        <div key={p} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', padding: '4px 0' }}>
          <span>{lbName(p)} <span style={{ opacity: 0.5, fontSize: '10px' }}>paid ${Math.round(sum.paid[p])} · share ${Math.round(sum.share[p])}</span></span>
          <span style={{ fontWeight: 700, color: sum.net[p] >= 0 ? '#8fc06e' : '#e07070' }}>{fmtMoney(sum.net[p])}</span>
        </div>
      ))}
      {!TRIP.expenseManager && expenseList().map((e) => (
        <div key={e.id} style={{ fontSize: '10px', opacity: 0.65, padding: '2px 0' }}>{e.desc} · ${Math.round(e.amount)} · paid by {lbName(e.paidBy)}</div>
      ))}
      <div style={{ fontSize: '9px', opacity: 0.55, marginTop: '6px' }}>Included in the settlement below. Golf standings above don't include expenses.</div>
    </div>
  );
}

// ---------- hall of fame ----------
const HOF_KEYS = ['scores', 'snakes', 'ctp', 'sideBets', 'locks', 'predictions', 'ou', 'swings', 'gators', 'pledge', 'calcutta', 'brag', 'ctpFeet'];
function computeHallOfFame(trips, data) {
  const names = {};
  trips.forEach((t) => Object.assign(names, t.leaderboardNames || {}));
  const nm = (p) => names[p] || p;
  const life = {};
  const champs = [];
  const rec = {};
  const better = (key, cand, lower) => {
    const cur = rec[key];
    if (!cur || (lower ? cand.v < cur.v : cand.v > cur.v)) rec[key] = { ...cand, ps: cand.p ? [cand.p] : [] };
    else if (cand.v === cur.v && cand.p && !cur.ps.includes(cand.p)) { cur.ps.push(cand.p); cur.where = 'Tied · ' + cur.ps.length + ' players'; }
  };
  const chrono = [];
  const lifeOf = (p) => (life[p] = life[p] || { money: 0, trips: 0, rounds: 0, snakes: 0, birdies: 0, eagles: 0, holes: 0, ctp: 0, titles: 0 });

  // Archived trips (2024 – 2025): final standings and round scores from the Past Trips history.
  // Money only counts where the trip has a final total; birdies / snakes weren't kept as counts.
  [...PAST_TRIPS].reverse().forEach((t) => {
    const hasMoney = t.championAmount != null;
    (t.standings || []).forEach((st) => {
      const L = lifeOf(st.player);
      L.trips += 1;
      if (hasMoney) L.money += st.total || 0;
    });
    const winners = (t.standings || []).filter((st) => st.place === 1).map((st) => st.player);
    champs.push({ trip: { id: t.id, name: t.name, dates: t.dateLabel }, winners: winners.length ? winners : [t.champion], amount: hasMoney ? t.championAmount : null, note: t.championNote, complete: true });
    if (hasMoney) (t.standings || []).forEach((st) => better('bigTrip', { p: st.player, v: st.total, where: `${t.name} · ${t.dateLabel}` }, false));
    (t.rounds || []).forEach((r) => {
      const nets = {};
      (r.scores || []).forEach((sc) => { if (sc.gross != null && sc.net > 50) nets[sc.player] = sc.net; });
      if (Object.keys(nets).length > 1) chrono.push({ trip: t.id, nets });
    });
    (t.rounds || []).forEach((r) => (r.scores || []).forEach((sc) => {
      if (sc.gross == null) return;
      lifeOf(sc.player).rounds += 1;
      const where = `${r.course} · ${t.name} ${t.year}`;
      better('bestGross', { p: sc.player, v: sc.gross, where }, true);
      if (sc.net > 50) better('bestNet', { p: sc.player, v: sc.net, where }, true);
    }));
  });

  trips.forEach((t) => {
    const d = data[t.id];
    if (!d || Object.keys(d.scores || {}).length === 0) return;
    activateTrip(t);
    EXTRAS = { ...EXTRAS, ou: d.ou, swings: d.swings, gators: d.gators, pledge: d.pledge, locks: d.locks, calcutta: d.calcutta, photos: {}, quotes: {}, expenses: {}, sideBets: d.sideBets, brag: d.brag, ctpFeet: d.ctpFeet };
    const { totals } = computeTripTotals(d.scores, d.snakes, d.ctp, d.sideBets, d.locks, d.predictions);
    const complete = ROUNDS.every((r) => !!d.locks?.[r.id]);
    PLAYERS.forEach((p) => {
      const L = lifeOf(p);
      L.money += totals[p].total;
      L.trips += 1;
      if (complete) better('bigTrip', { p, v: totals[p].total, where: `${t.name} · ${t.dates}` }, false);
    });
    const top = Math.max(...PLAYERS.map((p) => totals[p].total));
    champs.push({ trip: t, winners: PLAYERS.filter((p) => totals[p].total === top), amount: top, complete });
    ROUNDS.forEach((round) => {
      const rs = d.scores?.[round.id] || {};
      const res = computeRoundResults(round, d.scores, d.snakes, d.ctp);
      const full = getRoundProgress(round, d.scores) === round.holes;
      const where = `${round.name} · ${t.name}`;
      PLAYERS.forEach((p) => {
        const L = life[p];
        if (full) L.rounds += 1;
        const sn = res.snakesByPlayer?.[p]?.count || 0;
        L.snakes += sn;
        L.ctp += res.ctpCounts?.[p] || 0;
        if (sn) better('snakes', { p, v: sn, where }, false);
        for (let h = 0; h < round.holes; h++) {
          const g = parseInt(rs[h]?.[p], 10);
          if (isNaN(g)) continue;
          const diff = g - (round.pars[h] || 4);
          L.holes += 1;
          if (diff === -1) L.birdies += 1;
          if (diff <= -2) L.eagles += 1;
          better('worstHole', { p, v: diff, where: `#${h + 1} · ${where}`, g }, false);
        }
        if (full && round.type === 'standard' && round.holes === 18) {
          if (!chrono.length || chrono[chrono.length - 1].round !== round.id + t.id) chrono.push({ trip: t.id, round: round.id + t.id, nets: {} });
          chrono[chrono.length - 1].nets[p] = res.netStrokes[p];
          better('bestGross', { p, v: res.grossStrokes[p], where }, true);
          better('bestNet', { p, v: res.netStrokes[p], where }, true);
        }
      });
    });
    if (t.swingTimer) {
      Object.entries(d.swings || {}).forEach(([rid, times]) => Object.values(times || {}).forEach((s) => {
        const round = ROUNDS.find((r) => r.id === rid);
        better('slowSwing', { p: t.swingTimer.player, v: s.secs, where: `#${s.hole} · ${round?.name || ''}` }, false);
      }));
    }
    Object.entries(d.ctpFeet || {}).forEach(([rid, holes]) => Object.entries(holes || {}).forEach(([h, byP]) => Object.entries(byP || {}).forEach(([q, v]) => {
      const round = ROUNDS.find((r) => r.id === rid);
      if (typeof v === 'number') better('ctpFt', { p: q, v, where: `#${Number(h) + 1} · ${round?.name || ''}` }, true);
    })));
    const gTotal = Object.values(d.gators || {}).reduce((s, g) => s + (g?.n || 0), 0);
    if (gTotal) better('gators', { p: null, v: gTotal, where: t.name }, false);
  });
  champs.filter((c) => c.complete).forEach((c) => c.winners.forEach((w) => { lifeOf(w).titles += 1; }));
  champs.reverse(); // newest first
  return { life, champs, rec, nm, power: powerRankings(chrono) };
}

function HallOfFameView({ setView, trip }) {
  const trips = TRIPS.filter((t) => t.status !== 'upcoming');
  const [data, setData] = useState({});
  useEffect(() => {
    const unsubs = [];
    trips.forEach((t) => HOF_KEYS.forEach((k) => {
      unsubs.push(subscribe(t.dbPrefix ? `${t.dbPrefix}/${k}` : k, (v) => setData((d) => ({ ...d, [t.id]: { ...(d[t.id] || {}), [k]: v || {} } }))));
    }));
    return () => unsubs.forEach((u) => u());
  }, []);
  const ready = trips.every((t) => HOF_KEYS.every((k) => data[t.id]?.[k] !== undefined));
  let hof = null;
  if (ready) {
    const saved = EXTRAS;
    try { hof = computeHallOfFame(trips, data); } finally { activateTrip(trip); EXTRAS = saved; }
  }
  const back = (
    <button onClick={() => setView('home')} style={{ padding: '7px 10px', background: 'transparent', border: '1px solid rgba(212, 165, 116, 0.3)', color: '#d4a574', borderRadius: '14px', fontSize: '10px', letterSpacing: '0.8px', display: 'flex', alignItems: 'center', gap: '4px' }}>
      <ChevronLeft size={13} /> BACK
    </button>
  );
  const recCard = (icon, label, r, fmt) => r && (
    <div style={{ background: 'rgba(0,0,0,0.2)', borderRadius: '12px', padding: '10px' }}>
      <div style={{ fontSize: '9px', letterSpacing: '0.8px', opacity: 0.6 }}>{icon} {label}</div>
      <div style={{ fontSize: '18px', fontWeight: 700, color: '#d4a574', marginTop: '2px' }}>{fmt(r)}</div>
      <div style={{ fontSize: '11px' }}>{(r.ps || []).map(hof.nm).join(' & ')}</div>
      <div style={{ fontSize: '9px', opacity: 0.5 }}>{r.where}</div>
    </div>
  );
  return (
    <div className="fade-in safe-top" style={{ paddingLeft: '16px', paddingRight: '16px', paddingBottom: '80px', maxWidth: '500px', margin: '0 auto' }}>
      {back}
      <div style={{ textAlign: 'center', margin: '18px 0' }}>
        <div style={{ fontSize: '10px', letterSpacing: '1.4px', color: '#d4a574' }}>EST. HERBTOWN</div>
        <div style={{ fontFamily: '"Fraunces", Georgia, serif', fontSize: '32px' }}>🏛 Hall of Fame</div>
        <div style={{ fontSize: '11px', opacity: 0.6 }}>Every trip, every dollar, every snake</div>
      </div>
      {!hof && <div style={{ textAlign: 'center', opacity: 0.6, fontSize: '12px' }}>Pulling the archives…</div>}
      {hof && (
        <>
          <div style={cardStyle()}>
            <div style={{ ...cardTitle(), marginBottom: '8px' }}>🏆 CHAMPIONS</div>
            {hof.champs.length === 0 && <div style={{ fontSize: '12px', opacity: 0.6 }}>No trips scored yet.</div>}
            {hof.champs.map((c) => (
              <div key={c.trip.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderTop: '1px solid rgba(212, 165, 116, 0.12)' }}>
                <span style={{ fontSize: '12px' }}>{c.trip.name} <span style={{ opacity: 0.5, fontSize: '10px' }}>{c.trip.dates}</span></span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#d4a574', textAlign: 'right' }}>
                  {c.complete
                    ? <>{c.winners.map(hof.nm).join(' & ')}{c.amount != null ? ' ' + fmtMoney(c.amount) : ''}</>
                    : <span style={{ color: '#8fc06e' }}>In progress{c.winners.length === 1 && c.amount > 0 ? ` · ${hof.nm(c.winners[0])} leads ${fmtMoney(c.amount)}` : ''}</span>}
                  {c.note && <div style={{ fontSize: '9px', fontWeight: 400, opacity: 0.6, fontStyle: 'italic' }}>{c.note}</div>}
                </span>
              </div>
            ))}
          </div>
          <div style={cardStyle()}>
            <div style={{ ...cardTitle(), marginBottom: '8px' }}>⚡ POWER RANKINGS</div>
            {hof.power.map((row, i) => (
              <div key={row.p} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 0', borderTop: i ? '1px solid rgba(212, 165, 116, 0.12)' : 'none' }}>
                <span style={{ fontFamily: '"Fraunces", Georgia, serif', fontSize: '20px', width: '22px', color: i === 0 ? '#e0c060' : '#f4ead5' }}>{i + 1}</span>
                <PlayerAvatar player={row.p} size={28} />
                <span style={{ flex: 1, fontSize: '13px' }}>{hof.nm(row.p)}</span>
                {row.ch != null && row.ch !== 0 && <span style={{ fontSize: '10px', color: row.ch > 0 ? '#8fc06e' : '#e07070' }}>{row.ch > 0 ? '▲' : '▼'} {Math.abs(row.ch)}</span>}
                <span style={{ fontSize: '15px', fontWeight: 700, color: '#d4a574', width: '48px', textAlign: 'right' }}>{row.r}</span>
              </div>
            ))}
            <div style={{ fontSize: '9px', opacity: 0.5, marginTop: '6px' }}>Elo rating from every round since 2024: beat someone's net score and you take points off them. Arrows show the move this trip.</div>
          </div>
          <div style={cardStyle()}>
            <div style={{ ...cardTitle(), marginBottom: '8px' }}>💵 LIFETIME</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1.3fr repeat(6, 1fr)', gap: '4px', fontSize: '9px', opacity: 0.55, marginBottom: '4px' }}>
              <div>PLAYER</div><div style={{ textAlign: 'center' }}>🏆</div><div style={{ textAlign: 'center' }}>TRIPS</div><div style={{ textAlign: 'center' }}>RDS</div><div style={{ textAlign: 'center' }}>🐦</div><div style={{ textAlign: 'center' }}>🐍</div><div style={{ textAlign: 'right' }}>$</div>
            </div>
            {Object.entries(hof.life).sort((a, b) => b[1].money - a[1].money).map(([p, L]) => (
              <div key={p} style={{ display: 'grid', gridTemplateColumns: '1.3fr repeat(6, 1fr)', gap: '4px', fontSize: '12px', padding: '5px 0', borderTop: '1px solid rgba(212, 165, 116, 0.12)' }}>
                <div>{hof.nm(p)}</div>
                <div style={{ textAlign: 'center', color: '#d4a574', fontWeight: 700 }}>{L.titles || '—'}</div>
                <div style={{ textAlign: 'center' }}>{L.trips}</div>
                <div style={{ textAlign: 'center' }}>{L.rounds}</div>
                <div style={{ textAlign: 'center' }}>{L.birdies + L.eagles}</div>
                <div style={{ textAlign: 'center' }}>{L.snakes}</div>
                <div style={{ textAlign: 'right', fontWeight: 700, color: L.money >= 0 ? '#8fc06e' : '#e07070' }}>{fmtMoney(L.money)}</div>
              </div>
            ))}
            <div style={{ fontSize: '9px', opacity: 0.5, marginTop: '6px' }}>Rounds and titles go back to 2024. Money counts Arcadia Bluffs and every trip since; 🐦 and 🐍 are tracked from Big Cedar on.</div>
          </div>
          <div style={cardStyle()}>
            <div style={{ ...cardTitle(), marginBottom: '8px' }}>📜 RECORD BOOK</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              {recCard('⛳', 'LOW GROSS ROUND', hof.rec.bestGross, (r) => r.v)}
              {recCard('🎯', 'LOW NET ROUND', hof.rec.bestNet, (r) => r.v)}
              {recCard('💥', 'WORST HOLE', hof.rec.worstHole, (r) => `${r.g} (+${r.v})`)}
              {recCard('🐍', 'MOST SNAKES, ONE ROUND', hof.rec.snakes, (r) => r.v)}
              {recCard('⏱', 'SLOWEST SWING', hof.rec.slowSwing, (r) => `${r.v}s`)}
              {recCard('🐊', 'MOST GATORS, ONE TRIP', hof.rec.gators, (r) => r.v)}
              {recCard('💰', 'BIGGEST TRIP WIN', hof.rec.bigTrip, (r) => fmtMoney(r.v))}
              {recCard('📍', 'CLOSEST TO THE PIN', hof.rec.ctpFt, (r) => `${r.v} ft`)}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// =====================================================================
// ============= EPIC 2: tabs, me, one-tap scores, install, celebrations,
// ============= push, pledge meter, nightly awards, power rankings, video
// =====================================================================

// ---------- who are you (per phone) ----------
const meListeners = new Set();
const setMeGlobal = (p) => {
  localStorage.setItem('herbtown-me', p || 'watch');
  meListeners.forEach((f) => f(p || 'watch'));
};
function useMe() {
  const [me, set] = useState(getMe());
  useEffect(() => { meListeners.add(set); return () => { meListeners.delete(set); }; }, []);
  return me && PLAYERS.includes(me) ? me : null;
}

function WhoAreYouModal() {
  const [shown, setShown] = useState(() => !localStorage.getItem('herbtown-me') && TRIP.status !== 'past');
  if (!shown) return null;
  const pick = (p) => { setMeGlobal(p); setShown(false); };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(5,15,8,0.94)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
      <div style={{ width: '100%', maxWidth: '360px', textAlign: 'center' }}>
        <div style={{ fontSize: '40px' }}>⛳</div>
        <div style={{ fontFamily: '"Fraunces", Georgia, serif', fontSize: '28px', margin: '6px 0 4px' }}>Who are you?</div>
        <div style={{ fontSize: '12px', opacity: 0.65, marginBottom: '20px' }}>This phone will remember. You can switch anytime from the home screen.</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          {PLAYERS.map((p) => (
            <button key={p} onClick={() => pick(p)} style={{ padding: '14px 8px', background: 'rgba(244, 234, 213, 0.06)', border: '1px solid rgba(212, 165, 116, 0.45)', borderRadius: '16px', color: '#f4ead5', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
              <PlayerAvatar player={p} size={56} />
              <span style={{ fontSize: '14px', fontWeight: 600 }}>{lbName(p)}</span>
            </button>
          ))}
        </div>
        <button onClick={() => pick(null)} style={{ marginTop: '16px', background: 'transparent', border: 'none', color: '#d4a574', fontSize: '11px', letterSpacing: '0.8px' }}>JUST WATCHING</button>
      </div>
    </div>
  );
}

function MeBanner({ scores, snakes, ctp, sideBets, locks, predictions }) {
  const me = useMe();
  const [picking, setPicking] = useState(false);
  if (TRIP.status === 'past') return null;
  const { totals } = computeTripTotals(scores, snakes, ctp, sideBets, locks, predictions);
  const order = [...PLAYERS].sort((a, b) => totals[b].total - totals[a].total);
  const place = me ? order.indexOf(me) + 1 : null;
  const ord = (n) => n + (['th', 'st', 'nd', 'rd'][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10] || 'th');
  return (
    <div style={{ ...cardStyle(), padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
      {me ? <PlayerAvatar player={me} size={34} /> : <span style={{ fontSize: '22px' }}>👀</span>}
      <div style={{ flex: 1 }}>
        {picking ? (
          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
            {PLAYERS.map((p) => <button key={p} onClick={() => { setMeGlobal(p); setPicking(false); }} style={{ ...pillBtn(me === p), padding: '5px 8px' }}>{lbName(p)}</button>)}
            <button onClick={() => { setMeGlobal(null); setPicking(false); }} style={{ ...pillBtn(!me), padding: '5px 8px' }}>Watching</button>
          </div>
        ) : me ? (
          <>
            <div style={{ fontSize: '14px', fontWeight: 600 }}>Hey {lbName(me)}</div>
            <div style={{ fontSize: '11px', opacity: 0.75 }}>
              You're <span style={{ color: totals[me].total >= 0 ? '#8fc06e' : '#e07070', fontWeight: 700 }}>{fmtMoney(totals[me].total)}</span> · {ord(place)} of {PLAYERS.length}
            </div>
          </>
        ) : (
          <div style={{ fontSize: '12px', opacity: 0.75 }}>Watching from the clubhouse</div>
        )}
      </div>
      {!picking && <button onClick={() => setPicking(true)} style={{ background: 'transparent', border: 'none', color: '#d4a574', fontSize: '10px', letterSpacing: '0.6px' }}>SWITCH</button>}
    </div>
  );
}

// ---------- bottom tab bar ----------
function activeRoundIdx(scores) {
  const started = ROUNDS.findIndex((r) => Object.keys(scores[r.id] || {}).length > 0 && !roundFinished(r, scores));
  if (started >= 0) return started;
  const next = ROUNDS.findIndex((r) => !roundFinished(r, scores));
  return next >= 0 ? next : Math.max(0, ROUNDS.length - 1);
}
function TabBar({ view, setView, goScore }) {
  const live = TRIP.status !== 'past';
  const tabs = [
    { id: 'home', icon: '🏠', label: 'Home' },
    { id: 'round', icon: '⛳', label: 'Score', onClick: goScore },
    ...(live ? [{ id: 'bets', icon: '💸', label: 'Bets' }] : []),
    { id: 'summary', icon: '🧾', label: 'Ledger' },
    ...(live && TRIP.pledge ? [{ id: 'pledge', icon: '🎓', label: lbName(TRIP.pledge) }] : []),
  ];
  return (
    <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 900, background: 'rgba(8, 22, 12, 0.94)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', borderTop: '1px solid rgba(212, 165, 116, 0.25)', paddingBottom: 'max(env(safe-area-inset-bottom), 6px)' }}>
      <div style={{ maxWidth: '500px', margin: '0 auto', display: 'flex' }}>
        {tabs.map((t) => {
          const on = view === t.id;
          return (
            <button key={t.id} onClick={() => { (t.onClick || (() => setView(t.id)))(); window.scrollTo(0, 0); }}
              style={{ flex: 1, background: 'transparent', border: 'none', padding: '8px 0 4px', color: on ? '#d4a574' : 'rgba(244, 234, 213, 0.55)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
              <span style={{ fontSize: '19px', filter: on ? 'none' : 'grayscale(0.6)', transform: on ? 'scale(1.1)' : 'none', transition: 'transform 0.15s' }}>{t.icon}</span>
              <span style={{ fontSize: '9px', letterSpacing: '0.4px', fontWeight: on ? 700 : 500 }}>{t.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const pageWrap = { paddingLeft: '16px', paddingRight: '16px', paddingBottom: '110px', maxWidth: '500px', margin: '0 auto' };
const PageTitle = ({ kicker, title, sub }) => (
  <div style={{ textAlign: 'center', margin: '4px 0 18px' }}>
    <div style={{ fontSize: '10px', letterSpacing: '1.4px', color: '#d4a574' }}>{kicker}</div>
    <div style={{ fontFamily: '"Fraunces", Georgia, serif', fontSize: '30px' }}>{title}</div>
    {sub && <div style={{ fontSize: '11px', opacity: 0.6 }}>{sub}</div>}
  </div>
);

// Limp Dick O/U book: what each bettor has won or lost against him
function ouBook(scores) {
  const net = zeroMap();
  ROUNDS.forEach((round) => computeOUDebts(round, scores).forEach(({ from, to, amount }) => { net[from] -= amount; net[to] += amount; }));
  return net;
}

function BetsView({ scores, snakes, ctp, sideBets, locks, predictions }) {
  const book = ouCfgSafe() ? ouBook(scores) : null;
  return (
    <div className="fade-in safe-top" style={pageWrap}>
      <PageTitle kicker="THE BOOK" title="💸 Bets" sub="Odds, the Calcutta and the side action" />
      <OddsBoard scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} predictions={predictions} />
      {calcuttaCfg() && <CalcuttaCard scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} locks={locks} predictions={predictions} />}
      {book && (
        <div style={cardStyle()}>
          <div style={{ ...cardTitle(), marginBottom: '8px' }}>🎯 {lbName(ouConfig().player).toUpperCase()} DOUBLE-BOGEY BOOK</div>
          {PLAYERS.map((p) => (
            <div key={p} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', padding: '4px 0' }}>
              <span>{lbName(p)}{p === ouConfig().player ? ' (the house)' : ''}</span>
              <span style={{ fontWeight: 700, color: book[p] >= 0 ? '#8fc06e' : '#e07070' }}>{fmtMoney(book[p])}</span>
            </div>
          ))}
          <div style={{ fontSize: '9px', opacity: 0.5, marginTop: '6px' }}>Make picks on any hole: Add Side Bet → {lbName(ouConfig().player)} O/U.</div>
        </div>
      )}
    </div>
  );
}
const ouCfgSafe = () => { try { return ouConfig(); } catch (e) { return null; } };

function PledgeView({ pledge, savePledge }) {
  const p = TRIP.pledge;
  const quotes = quotesFor(p);
  return (
    <div className="fade-in safe-top" style={pageWrap}>
      <PageTitle kicker="THE PLEDGE PROCESS" title={`🎓 ${lbName(p)}`} sub="Road to Herbtown" />
      <PledgeMeter />
      <PledgeTracker player={p} pledge={pledge} savePledge={savePledge} />
      <div style={cardStyle('rgba(192, 144, 208, 0.45)')}>
        <div style={{ ...cardTitle('#c090d0'), marginBottom: '8px' }}>{vaultOpen() ? '💬' : '🔒'} THE COLLECTED WORKS · {quotes.length}</div>
        {vaultOpen() ? quotes.map((q, i) => (
          <div key={i} style={{ fontSize: '12px', fontStyle: 'italic', padding: '5px 0', borderTop: i ? '1px solid rgba(192, 144, 208, 0.15)' : 'none' }}>"{q}"</div>
        )) : (
          <div style={{ fontSize: '12px', opacity: 0.75, lineHeight: 1.5 }}>Sealed until the last putt drops. Until then they only come out one at a time, when you least expect it.</div>
        )}
      </div>
    </div>
  );
}

// ---------- pledge meter ----------
function pledgeMeterValue() {
  const st = pledgeStatus();
  if (st.status === 'passed') return { v: 100, label: 'WELCOME TO HERBTOWN', color: '#8fc06e' };
  if (st.status === 'failed') return { v: 0, label: 'BLACKBALLED', color: '#c44b4b' };
  const t = pledgeTally();
  const grade = t.pass + t.fail ? t.pass / (t.pass + t.fail) : null;
  const surv = pledgeSurvival();
  const v = st.decided > 0 ? Math.round(grade == null ? surv : surv * 0.75 + grade * 100 * 0.25) : grade == null ? 50 : Math.round(grade * 100);
  const label = v < 20 ? 'PACK YOUR BAGS' : v < 40 ? 'ON THIN ICE' : v < 60 ? 'ON THE BUBBLE' : v < 80 ? 'HOLDING ON' : 'BASICALLY IN';
  const color = v < 40 ? '#e07070' : v < 60 ? '#d4a574' : '#8fc06e';
  return { v, label, color };
}
function PledgeMeter({ compact = false, onClick }) {
  if (!TRIP.pledge) return null;
  const { v, label, color } = pledgeMeterValue();
  const W = compact ? 120 : 220, R = W / 2 - 12, cx = W / 2, cy = W / 2;
  const ang = Math.PI * (1 - v / 100);
  const nx = cx + Math.cos(ang) * (R - 6), ny = cy - Math.sin(ang) * (R - 6);
  const arc = (a0, a1, col) => {
    const p0 = [cx + Math.cos(a0) * R, cy - Math.sin(a0) * R], p1 = [cx + Math.cos(a1) * R, cy - Math.sin(a1) * R];
    return <path d={`M ${p0[0]} ${p0[1]} A ${R} ${R} 0 0 1 ${p1[0]} ${p1[1]}`} stroke={col} strokeWidth={compact ? 9 : 14} fill="none" strokeLinecap="round" />;
  };
  const gauge = (
    <svg width={W} height={W / 2 + 8} viewBox={`0 0 ${W} ${W / 2 + 8}`}>
      {arc(Math.PI, Math.PI * 0.62, '#c44b4b')}
      {arc(Math.PI * 0.6, Math.PI * 0.4, '#d4a574')}
      {arc(Math.PI * 0.38, 0, '#6b9e4e')}
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#f4ead5" strokeWidth={compact ? 3 : 4} strokeLinecap="round" style={{ transition: 'all 0.6s' }} />
      <circle cx={cx} cy={cy} r={compact ? 5 : 8} fill="#f4ead5" />
    </svg>
  );
  if (compact) {
    return (
      <button onClick={onClick} style={{ ...cardStyle('rgba(192, 144, 208, 0.45)'), width: '100%', display: 'flex', alignItems: 'center', gap: '12px', color: '#f4ead5', textAlign: 'left' }}>
        {gauge}
        <div style={{ flex: 1 }}>
          <div style={cardTitle('#c090d0')}>🎓 {lbName(TRIP.pledge).toUpperCase()} METER</div>
          <div style={{ fontSize: '18px', fontWeight: 800, color, marginTop: '4px' }}>{label}</div>
          <div style={{ fontSize: '10px', opacity: 0.6 }}>{v}% · tap for the full report</div>
        </div>
      </button>
    );
  }
  return (
    <div style={{ ...cardStyle('rgba(192, 144, 208, 0.45)'), textAlign: 'center' }}>
      {gauge}
      <div style={{ fontSize: '22px', fontWeight: 800, color, marginTop: '4px', letterSpacing: '0.6px' }}>{label}</div>
      <div style={{ fontSize: '11px', opacity: 0.6 }}>{v}% · moves with every graded hole and every vote</div>
    </div>
  );
}

// ---------- one-tap score picker ----------
const SCORE_NAMES = { '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double', 3: 'Triple' };
function ScorePicker({ player, par, current, onPick, onClose }) {
  const nums = Array.from({ length: 10 }, (_, i) => i + 1);
  return (
    <div data-noswipe onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'flex-end' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '500px', margin: '0 auto', background: '#10291a', borderTop: '1px solid rgba(212, 165, 116, 0.4)', borderRadius: '20px 20px 0 0', padding: '16px 14px', paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }} className="fade-in">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <PlayerAvatar player={player} size={34} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '16px', fontWeight: 700 }}>{lbName(player)}</div>
            <div style={{ fontSize: '10px', opacity: 0.6 }}>Par {par} · tap a score</div>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#d4a574', fontSize: '20px' }}>×</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '8px' }}>
          {nums.map((n) => {
            const d = n - par;
            const isPar = d === 0;
            const good = d < 0;
            return (
              <button key={n} onClick={() => onPick(String(n))}
                style={{
                  padding: '12px 0 8px', borderRadius: '14px',
                  background: String(n) === String(current) ? '#d4a574' : isPar ? 'rgba(212, 165, 116, 0.18)' : good ? 'rgba(107, 158, 78, 0.18)' : 'rgba(244, 234, 213, 0.05)',
                  border: `1px solid ${isPar ? '#d4a574' : good ? '#6b9e4e' : 'rgba(212, 165, 116, 0.25)'}`,
                  color: String(n) === String(current) ? '#0a1f0f' : '#f4ead5',
                }}>
                <div style={{ fontSize: '22px', fontWeight: 700, lineHeight: 1 }}>{n}</div>
                <div style={{ fontSize: '8px', opacity: 0.7, marginTop: '3px', letterSpacing: '0.3px' }}>{SCORE_NAMES[d] || (d > 0 ? `+${d}` : '')}</div>
              </button>
            );
          })}
        </div>
        {current != null && current !== '' && (
          <button onClick={() => onPick('')} style={{ marginTop: '10px', width: '100%', padding: '10px', background: 'transparent', border: '1px solid rgba(196, 75, 75, 0.45)', color: '#c44b4b', borderRadius: '14px', fontSize: '10px', letterSpacing: '0.8px' }}>CLEAR SCORE</button>
        )}
      </div>
    </div>
  );
}

// ---------- keep the screen awake during a round ----------
function useWakeLock(on) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock = null, dead = false;
    const get = () => navigator.wakeLock.request('screen').then((l) => { if (dead) l.release(); else lock = l; }).catch(() => {});
    get();
    const vis = () => { if (document.visibilityState === 'visible') get(); };
    document.addEventListener('visibilitychange', vis);
    return () => { dead = true; document.removeEventListener('visibilitychange', vis); lock?.release().catch(() => {}); };
  }, [on]);
}
function AwakeToggle() {
  const [on, setOn] = useState(localStorage.getItem('herbtown-awake') !== '0');
  useWakeLock(on);
  if (!('wakeLock' in navigator)) return null;
  return (
    <button onClick={() => { localStorage.setItem('herbtown-awake', on ? '0' : '1'); setOn(!on); }}
      style={{ padding: '6px 9px', background: on ? 'rgba(212, 165, 116, 0.18)' : 'transparent', border: '1px solid rgba(212, 165, 116, 0.3)', color: '#d4a574', borderRadius: '14px', fontSize: '9px', letterSpacing: '0.6px' }}>
      {on ? '☀️ SCREEN ON' : '🌙 SCREEN CAN SLEEP'}
    </button>
  );
}

// ---------- push notifications ----------
const VAPID_PUBLIC = 'BP0nZjvenHIrggfpH1VecrM1ICNBf0_DLOWsfgIUks-ckV9dzW7W5Zdhoo7cn3xe21apeSKuwHWfsCBAhnyVAMI';
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushId = () => {
  let id = localStorage.getItem('herbtown-push-id');
  if (!id) { id = Math.random().toString(36).slice(2, 12); localStorage.setItem('herbtown-push-id', id); }
  return id;
};
const b64ToBytes = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};
async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications were not allowed.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC) }));
  await write(`${TRIP.dbPrefix}/push/${pushId()}`, { sub: sub.toJSON(), player: getMe() || 'watch', ts: Date.now() });
  localStorage.setItem('herbtown-push', '1');
}
const pushSent = new Set();
function pushNotify(key, title, body, tag = key) {
  if (!TRIP.dbPrefix || !TRIP.dbPrefix.startsWith('trips/') || pushSent.has(key)) return;
  pushSent.add(key);
  fetch('/api/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trip: TRIP.dbPrefix, title, body, tag, exclude: localStorage.getItem('herbtown-push') ? pushId() : '' }),
  }).catch(() => {});
}

function GetTheAppCard() {
  const [dismissed, setDismissed] = useState(localStorage.getItem('herbtown-app-card') === 'hide');
  const [pushOn, setPushOn] = useState(localStorage.getItem('herbtown-push') === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted');
  const [err, setErr] = useState('');
  if (TRIP.status === 'past' || dismissed) return null;
  const standalone = isStandalone();
  if (standalone && (pushOn || !pushSupported())) return null;
  const hide = () => { localStorage.setItem('herbtown-app-card', 'hide'); setDismissed(true); };
  return (
    <div style={{ ...cardStyle('rgba(212, 165, 116, 0.5)'), position: 'relative' }}>
      <button onClick={hide} style={{ position: 'absolute', top: '8px', right: '10px', background: 'transparent', border: 'none', color: '#d4a574', fontSize: '15px' }}>×</button>
      <div style={{ ...cardTitle(), marginBottom: '8px' }}>📲 {standalone ? 'TURN ON NOTIFICATIONS' : 'GET THE APP'}</div>
      {!standalone ? (
        <div style={{ fontSize: '12px', lineHeight: 1.55 }}>
          {isIOS() ? <>Tap <b>Share</b> <span style={{ opacity: 0.7 }}>(the square with the arrow)</span> → <b>Add to Home Screen</b>. You get the Herbtown icon, full screen, and birdie alerts.</>
            : <>Open your browser menu → <b>Install app</b> / <b>Add to Home screen</b> for the full-screen app and alerts.</>}
        </div>
      ) : (
        <>
          <div style={{ fontSize: '12px', lineHeight: 1.5, marginBottom: '8px' }}>Get a buzz for birdies, snakes, pickups, delay-of-game and gators, even when the app is closed.</div>
          <button onClick={async () => { setErr(''); try { await enablePush(); setPushOn(true); } catch (e) { setErr(e.message || 'Could not turn on notifications.'); } }}
            style={{ ...pillBtn(true), width: '100%', padding: '11px' }}>🔔 TURN ON NOTIFICATIONS</button>
          {err && <div style={{ fontSize: '10px', color: '#e07070', marginTop: '6px' }}>{err}</div>}
        </>
      )}
    </div>
  );
}

// ---------- celebrations ----------
let lastLocalCelebration = 0;
const celebrate = (c) => { lastLocalCelebration = Date.now(); window.dispatchEvent(new CustomEvent('herbtown-celebrate', { detail: c })); };
// One place for "something happened on this phone": sound + animation + push to everyone else
function announce(kind, player, holeIdx, round, extra = {}) {
  const name = lbName(player);
  const hole = holeIdx + 1;
  const where = shortCourse(round);
  const K = {
    pickup: { sfx: 'trombone', emoji: '🫳', title: 'HE PICKED IT UP', sub: `${name} on #${hole}`, spotlight: true, color: '#c090d0', push: [`🫳 ${name} picked up on #${hole}`, 'Pick-up bets pay 2:1'] },
    delay: { sfx: 'buzzer', emoji: '⏱', title: 'DELAY OF GAME', sub: `${name} · ${extra.secs || ''}s`, flash: '#c44b4b', color: '#e07070', push: [`⏱ ${name}: ${extra.secs}s over the ball`, `Hole ${hole} at ${where}`] },
    gator: { sfx: 'gator', emoji: '🐊', title: 'GATOR!', sub: `#${extra.n} spotted at ${where}`, color: '#8fc06e', push: [`🐊 Gator #${extra.n} at ${where}`, 'Gator Watch'] },
    done: { sfx: 'cash', emoji: '🏁', title: 'ROUND IN THE BOOKS', sub: where, confetti: true, color: '#d4a574', push: [`🏁 ${round.name} is final`, 'Recap is ready in the app'] },
  }[kind];
  if (!K) return;
  SFX.play(K.sfx);
  celebrate(K);
  if (K.push) pushNotify(`${round.id}-${holeIdx}-${player || ''}-${kind}-${extra.n || ''}`, K.push[0], K.push[1]);
}

// ---------- hole moments: one pop-up per hole, once the scores are in ----------
let queueHoleMoments = () => {}; // set by the open round
const holeComplete = (hs) => PLAYERS.every((q) => hs?.[q] != null && hs[q] !== '');
const aN = (g) => `a${[8, 11, 18].includes(g) ? 'n' : ''} ${g}`;
// Which moment gets the screen when a hole has several (highest wins)
const momentRank = (icon) => (duoByIcon(icon) ? 7 : { '🚨': 9, '🦅': 8, '🎯': 6.5, '🐦': 6, '🧹': 5, '🎓': 4, '🙈': 3, '📍': 2.5, '🐍': 2 }[icon] || 1);
// Everything worth a pop-up on a finished hole: [{ id, icon, line, sfx, cel }]. Empty until all scores are in.
function holeMoments(round, h, hs, rawSnakes) {
  if (h >= round.holes || !holeComplete(hs)) return [];
  const par = round.pars[h] || 4;
  const n = h + 1;
  const out = [];
  PLAYERS.forEach((p) => {
    const g = parseInt(hs[p], 10);
    if (isNaN(g)) return;
    const name = lbName(p);
    const d = g - par;
    const sh = shameFor(p);
    if (d < 0) {
      const [kind, icon, title, verb] = g === 1 ? ['ace', '🚨', 'HOLE IN ONE', 'aced'] : d <= -2 ? ['eagle', '🦅', 'EAGLE!', 'eagled'] : ['birdie', '🐦', 'BIRDIE!', 'birdied'];
      out.push({ id: `${kind}-${p}`, icon, line: `${name} ${verb} #${n}`, sfx: 'birdie', cel: () => ({ photo: hypePhotoFor(p), emoji: icon, title, sub: `${name} on #${n}`, confetti: true, color: kind === 'birdie' ? '#8fc06e' : '#e0c060' }) });
    } else if (d === 0 && TRIP.hype?.[p]?.parIsGood && hypePhotoFor(p)) {
      out.push({ id: `par-${p}`, icon: '🎓', line: `${name} made a par on #${n}`, sfx: 'cash', cel: () => ({ photo: hypePhotoFor(p), title: 'A REAL PAR', sub: `${name} on #${n}. Somebody frame it.`, confetti: true, color: '#c090d0', ms: 3000 }) });
    } else if (sh && d >= sh.overPar) {
      out.push({ id: `shame-${p}-${g}`, icon: '🙈', line: `${name} made ${aN(g)} on #${n}`, cel: () => ({ video: sh.video, title: d === 2 ? 'DOUBLE' : d === 3 ? 'TRIPLE' : aN(g).toUpperCase(), sub: `${name} on #${n}. Classic.`, color: '#e07070', ms: 6000 }) });
    }
  });
  const duo = duoWonHole(round, h, hs);
  const sweeper = !duo && hypeCfg() ? hypeSwept(round, h, hs) : null;
  if (duo) {
    const names = duo.players.map(lbName).join(' & ');
    out.push({ id: `duo-${duo.icon}`, icon: duo.icon, line: `${names} won #${n}`, sfx: duo.video ? null : 'cash', cel: () => ({ video: duo.video, photo: duo.photos ? duo.photos[Math.floor(Math.random() * duo.photos.length)] : null, confetti: !duo.video, title: duo.title || 'THE DUO WINS', sub: `${names} take #${n}`, color: duo.color || '#e07070', ms: duo.video ? 6200 : 3600 }) });
  } else if (sweeper) {
    const sides = getHoleSides(round, h);
    const names = (sides.sideA.includes(sweeper) ? sides.sideA : sides.sideB).map(lbName).join(' & ');
    out.push({ id: `sweep-${sides.sideA.includes(sweeper) ? 'A' : 'B'}`, icon: '🧹', line: `${names} swept #${n}`, sfx: 'cash', cel: () => ({ photo: hypePhotoFor(sweeper), title: 'SWEEP', sub: `${names} take both points on #${n}`, confetti: true, color: '#e0c060', ms: 3200 }) });
  }
  const lead = isCtpHole(round, h) ? ctpLeader(round.id, h) : null;
  if (lead?.leader) {
    const kick = lead.ft <= 3;
    const name = lbName(lead.leader);
    out.push({ id: `ctp-${lead.leader}-${lead.ft}`, icon: kick ? '🎯' : '📍', line: `${name} stuck it to ${lead.ft} ft on #${n}`, sfx: kick ? 'birdie' : 'cash', cel: () => ({ photo: hypePhotoFor(lead.leader), emoji: kick ? '🎯' : '📍', title: kick ? 'KICK-IN!' : 'STUCK IT', sub: `${name} to ${lead.ft} ft on #${n}`, confetti: kick, color: kick ? '#e0c060' : '#d4a574' }) });
  }
  (Array.isArray(rawSnakes) ? rawSnakes : rawSnakes ? [rawSnakes] : []).forEach((p) => {
    out.push({ id: `snake-${p}`, icon: '🐍', line: `${lbName(p)} 3-putted #${n}`, sfx: 'hiss', cel: () => ({ emoji: '🐍', title: 'SNAKE', sub: `${lbName(p)} 3-putted #${n}`, flash: '#c44b4b', color: '#e07070' }) });
  });
  return out.sort((a, b) => momentRank(b.icon) - momentRank(a.icon));
}
// The best one gets the screen; the others ride along as a line under it. One push for the lot.
function showHoleMoments(round, h, moments) {
  if (!moments.length) return;
  const [top, ...rest] = moments;
  const also = rest.map((m) => `${m.icon} ${m.line}`);
  const cel = top.cel();
  if (top.sfx) SFX.play(top.sfx);
  celebrate({ ...cel, also, ms: Math.max(cel.ms || 2300, also.length ? 3200 : 0) });
  pushNotify(`${round.id}-${h}-${moments.map((m) => m.id).join('.')}`, `${top.icon} ${top.line}`, [...also, shortCourse(round)].join(' · '), `${round.id}-${h}-hole`);
}

function Confetti() {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    const x = c.getContext('2d');
    c.width = window.innerWidth; c.height = window.innerHeight;
    const colors = ['#d4a574', '#8fc06e', '#c090d0', '#e0c060', '#f4ead5', '#e07070'];
    const parts = Array.from({ length: 140 }, () => ({
      x: c.width / 2 + (Math.random() - 0.5) * 80, y: c.height * 0.42,
      vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 15 - 4,
      r: Math.random() * 6 + 3, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
      col: colors[Math.floor(Math.random() * colors.length)],
    }));
    let raf, t0 = performance.now();
    const step = (t) => {
      x.clearRect(0, 0, c.width, c.height);
      parts.forEach((p) => {
        p.vy += 0.42; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.fillStyle = p.col; x.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); x.restore();
      });
      if (t - t0 < 2400) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />;
}

function CelebrationVideo({ src, small }) {
  const ref = useRef(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = !!small || localStorage.getItem('herbtown-mute') === '1';
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  }, [src]);
  return <video ref={ref} src={src} playsInline autoPlay muted={!!small} style={small ? { width: '72px', borderRadius: '10px' } : { width: 'min(80vw, 380px)', borderRadius: '16px', boxShadow: '0 10px 40px rgba(0,0,0,0.6)', display: 'block', margin: '0 auto' }} />;
}

function CelebrationLayer() {
  const [c, setC] = useState(null);
  useEffect(() => {
    let t;
    const on = (e) => { setC({ ...e.detail, id: Date.now() }); clearTimeout(t); t = setTimeout(() => setC(null), e.detail.ms || 2300); };
    window.addEventListener('herbtown-celebrate', on);
    return () => { window.removeEventListener('herbtown-celebrate', on); clearTimeout(t); };
  }, []);
  if (!c) return null;
  return (
    <div key={c.id} onClick={() => setC(null)} style={{ position: 'fixed', inset: 0, zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'auto',
      background: c.spotlight ? 'radial-gradient(circle at 50% 45%, rgba(255,240,200,0.25) 0, rgba(0,0,0,0.85) 45%)' : c.flash ? `radial-gradient(circle at 50% 45%, ${c.flash}99 0, rgba(0,0,0,0.88) 65%)` : 'rgba(0,0,0,0.55)', animation: 'celeIn 0.25s ease' }}>
      {c.confetti && <Confetti />}
      <div style={{ textAlign: 'center', animation: 'celePop 0.45s cubic-bezier(.2,1.6,.4,1)', position: 'relative' }}>
        {c.photo ? <img src={c.photo} alt="" style={{ maxHeight: 'min(52vh, 440px)', maxWidth: '88vw', width: 'auto', height: 'auto', borderRadius: '18px', border: '3px solid #e0c060', boxShadow: '0 10px 40px rgba(0,0,0,0.6)', display: 'block', margin: '0 auto', animation: 'celePop 0.5s cubic-bezier(.2,1.6,.4,1)' }} />
          : c.video ? <CelebrationVideo src={c.video} />
          : c.gif ? <img src={c.gif} alt="" style={{ width: 'min(86vw, 420px)', borderRadius: '16px', boxShadow: '0 10px 40px rgba(0,0,0,0.6)', display: 'block', margin: '0 auto' }} />
          : <div style={{ fontSize: '84px', lineHeight: 1 }}>{c.emoji}</div>}
        <div style={{ fontFamily: '"Fraunces", Georgia, serif', fontSize: (c.title || '').length > 10 ? 'min(44px, 10vw)' : '44px', fontWeight: 700, color: c.color, textShadow: '0 4px 20px rgba(0,0,0,0.6)', marginTop: '6px', maxWidth: '94vw', lineHeight: 1.1 }}>{c.title}</div>
        <div style={{ fontSize: '15px', marginTop: '4px', textShadow: '0 2px 10px rgba(0,0,0,0.8)' }}>{c.sub}</div>
        {c.also?.length > 0 && <div style={{ fontSize: '12px', marginTop: '10px', lineHeight: 1.6, opacity: 0.85, textShadow: '0 2px 10px rgba(0,0,0,0.8)' }}>{c.also.map((t) => <div key={t}>{t}</div>)}</div>}
      </div>
    </div>
  );
}

// Toasts for things that happen on everyone else's phones (from the live database)
function LiveToasts({ scores, snakes, ctp, sideBets, ready }) {
  const seen = useRef(null);
  const [toast, setToast] = useState(null);
  const ev = ready && TRIP.status !== 'past' ? buildFeed(scores, snakes, ctp, sideBets) : [];
  // Match events by their real-name text so a nickname switching doesn't look like news
  nicknamesOff = true;
  const ids = ready && TRIP.status !== 'past' ? buildFeed(scores, snakes, ctp, sideBets).map((e) => e.text) : [];
  nicknamesOff = false;
  const live = ev.map((e, i) => ({ ...e, key: ids[i] })).filter((e) => !e.waiting);
  const liveRef = useRef(live);
  liveRef.current = live;
  const sig = live.map((e) => e.key).join('|');
  useEffect(() => {
    if (!ready) return;
    // Wait for the scores to stop moving, then show the best new thing once
    const t = setTimeout(() => {
      // First time through, everything loaded so far is old news
      if (!seen.current) { seen.current = new Set(liveRef.current.map((e) => e.key)); return; }
      const fresh = liveRef.current.filter((e) => !seen.current.has(e.key));
      fresh.forEach((e) => seen.current.add(e.key));
      if (!fresh.length || Date.now() - lastLocalCelebration <= 3000) return;
      const top = fresh.reduce((x, y) => (momentRank(y.icon) > momentRank(x.icon) ? y : x));
      setToast({ ...top, id: Date.now() });
      if (['🐦', '🦅', '🚨'].includes(top.icon)) SFX.play('birdie');
    }, 3000);
    return () => clearTimeout(t);
  }, [sig, ready]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), ['🕺', '🙈'].includes(toast.icon) || duoByIcon(toast.icon) ? 7000 : 4200); return () => clearTimeout(t); }, [toast?.id]);
  if (!toast) return null;
  return (
    <div onClick={() => setToast(null)} className="fade-in" style={{ position: 'fixed', top: 'calc(env(safe-area-inset-top) + 10px)', left: '12px', right: '12px', zIndex: 1250, maxWidth: '476px', margin: '0 auto', background: 'rgba(16, 41, 26, 0.97)', border: '1px solid #d4a574', borderRadius: '16px', padding: '12px 14px', display: 'flex', gap: '10px', alignItems: 'center', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}>
      {toast.icon === '⚫' && TRIP.pledgeFail ? <img src={TRIP.pledgeFail.photo} alt="" style={{ width: '54px', height: '72px', objectFit: 'cover', borderRadius: '10px' }} /> : toast.icon === '🙈' && shamePlayers().some((q) => toast.text.includes(lbName(q))) ? <CelebrationVideo src={TRIP.shame[shamePlayers().find((q) => toast.text.includes(lbName(q)))].video} small /> : hypeCfg() && ['🐦', '🦅', '🚨', '📍', '🧹'].includes(toast.icon) && hypePlayers().some((q) => toast.text.includes(lbName(q))) ? <img src={hypePhotoFor(hypePlayers().find((q) => toast.text.includes(lbName(q))))} alt="" style={{ width: '54px', height: '72px', objectFit: 'cover', borderRadius: '10px' }} /> : duoByIcon(toast.icon) ? (duoByIcon(toast.icon).video ? <CelebrationVideo src={duoByIcon(toast.icon).video} small /> : <img src={duoByIcon(toast.icon).photos[0]} alt="" style={{ width: '72px', height: '72px', objectFit: 'cover', borderRadius: '10px' }} />) : toast.icon === '🕺' && bragCfg()?.gif ? <img src={bragCfg().gif} alt="" style={{ width: '96px', borderRadius: '10px' }} /> : <span style={{ fontSize: '24px' }}>{toast.icon}</span>}
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: '13px', fontWeight: 600 }}>{toast.text}</div>
        <div style={{ fontSize: '10px', opacity: 0.55 }}>{toast.where} · just now</div>
      </div>
    </div>
  );
}

// ---------- nightly awards ----------
const dayOf = (r) => (r.day || '').split(' ')[0];
const tripDays = () => [...new Set(ROUNDS.map(dayOf))];
const VOTED_AWARDS = [{ id: 'shot', icon: '🎯', label: 'Shot of the Day' }, { id: 'excuse', icon: '🙄', label: 'Worst Excuse' }];
function nightAwards(day, scores, snakes, ctp, sideBets) {
  const rounds = ROUNDS.filter((r) => dayOf(r) === day);
  const money = zeroMap(), snakesN = zeroMap();
  let lowNet = null, blowup = null;
  rounds.forEach((round) => {
    const { r, money: m } = roundMoney(round, scores, snakes, ctp, sideBets);
    PLAYERS.forEach((p) => {
      money[p] += m[p];
      snakesN[p] += r.snakesByPlayer?.[p]?.count || 0;
      if (r.netStrokes[p] != null && (!lowNet || r.netStrokes[p] < lowNet.v)) lowNet = { p, v: r.netStrokes[p], where: round.name };
      for (let h = 0; h < round.holes; h++) {
        const g = parseInt(scores[round.id]?.[h]?.[p], 10);
        if (!isNaN(g) && (!blowup || g - round.pars[h] > blowup.d)) blowup = { p, d: g - round.pars[h], g, hole: h + 1, where: shortCourse(round) };
      }
    });
  });
  const order = [...PLAYERS].sort((a, b) => money[b] - money[a]);
  const snakeKing = [...PLAYERS].sort((a, b) => snakesN[b] - snakesN[a])[0];
  const swings = rounds.flatMap((r) => Object.values(EXTRAS.swings?.[r.id] || {}));
  const slowest = swings.length ? Math.max(...swings.map((s) => s.secs)) : null;
  const bragDay = bragCfg() ? bragStats(rounds.flatMap((r) => bragShots(r.id))) : null;
  let dart = null;
  rounds.forEach((r) => Object.entries(EXTRAS.ctpFeet?.[r.id] || {}).forEach(([h, byP]) => Object.entries(byP || {}).forEach(([q, v]) => {
    if (typeof v === 'number' && PLAYERS.includes(q) && (!dart || v < dart.v)) dart = { p: q, v, hole: Number(h) + 1, where: shortCourse(r) };
  })));
  const quote = seededPick(quotesFor(TRIP.pledge || PLAYERS[0]), 'night-' + day);
  return { rounds, money, bragDay, dart, mvp: order[0], goat: order[order.length - 1], lowNet, blowup, snakeKing: snakesN[snakeKing] ? { p: snakeKing, n: snakesN[snakeKing] } : null, slowest, quote };
}
const dayDone = (day, scores) => ROUNDS.filter((r) => dayOf(r) === day).every((r) => roundFinished(r, scores));

function AwardsCeremony({ day, scores, snakes, ctp, sideBets }) {
  const me = useMe();
  const [open, setOpen] = useState(true);
  const a = nightAwards(day, scores, snakes, ctp, sideBets);
  const votes = EXTRAS.awards?.[day] || {};
  const vote = (award, p) => {
    if (!me) { alert('Pick who you are on the home screen first.'); return; }
    EXTRAS.patch('awards', [day, award, me], votes[award]?.[me] === p ? null : p);
  };
  const row = (icon, label, who, detail) => who && (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '7px 0', borderTop: '1px solid rgba(212, 165, 116, 0.12)' }}>
      <span style={{ fontSize: '20px', width: '26px', textAlign: 'center' }}>{icon}</span>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: '9px', letterSpacing: '0.8px', opacity: 0.6 }}>{label}</div>
        <div style={{ fontSize: '14px', fontWeight: 600 }}>{lbName(who)} <span style={{ fontSize: '11px', opacity: 0.65, fontWeight: 400 }}>{detail}</span></div>
      </div>
      <PlayerAvatar player={who} size={28} />
    </div>
  );
  return (
    <div style={{ ...cardStyle('#e0c060'), background: 'linear-gradient(180deg, rgba(224, 192, 96, 0.14), rgba(244, 234, 213, 0.03))' }}>
      <button onClick={() => setOpen(!open)} style={{ width: '100%', background: 'transparent', border: 'none', color: '#f4ead5', padding: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={cardTitle('#e0c060')}>🏆 {day.toUpperCase()} NIGHT AWARDS</span>
        <span style={{ fontSize: '10px', opacity: 0.6 }}>{a.rounds.map(shortCourse).join(' + ')} {open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div style={{ marginTop: '8px' }}>
          {row('👑', 'MVP · MOST MONEY', a.mvp, fmtMoney(a.money[a.mvp]))}
          {row('🐐', 'THE GOAT (NOT THAT KIND)', a.goat, fmtMoney(a.money[a.goat]))}
          {a.lowNet && row('🎯', 'LOW NET', a.lowNet.p, `${a.lowNet.v} at ${shortCourse({ name: a.lowNet.where })}`)}
          {a.blowup && a.blowup.d >= 2 && row('💥', 'BLOW-UP OF THE DAY', a.blowup.p, `${a.blowup.g} on #${a.blowup.hole} ${a.blowup.where}`)}
          {a.snakeKing && row('🐍', 'SNAKE KING', a.snakeKing.p, `${a.snakeKing.n} snakes`)}
          {a.slowest && TRIP.swingTimer && row('⏱', 'SLOWEST SWING', TRIP.swingTimer.player, `${a.slowest}s`)}
          {a.dart && row('📍', 'DART OF THE DAY', a.dart.p, `${a.dart.v} ft on #${a.dart.hole} ${a.dart.where}`)}
          {a.bragDay?.n > 0 && row('📏', `${bragCfg().club.toUpperCase()} REALITY CHECK`, bragCfg().player, `avg ${a.bragDay.avg} yds · claimed ${bragCfg().claim}`)}
          {VOTED_AWARDS.map((aw) => {
            const v = votes[aw.id] || {};
            const tally = zeroMap();
            Object.values(v).forEach((p) => { if (tally[p] != null) tally[p] += 1; });
            const top = Math.max(...PLAYERS.map((p) => tally[p]));
            return (
              <div key={aw.id} style={{ padding: '8px 0', borderTop: '1px solid rgba(212, 165, 116, 0.12)' }}>
                <div style={{ fontSize: '9px', letterSpacing: '0.8px', opacity: 0.6, marginBottom: '5px' }}>{aw.icon} {aw.label.toUpperCase()} · VOTE{me ? ` AS ${lbName(me).toUpperCase()}` : ''}</div>
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                  {PLAYERS.map((p) => (
                    <button key={p} onClick={() => vote(aw.id, p)} style={{ ...pillBtn(me && v[me] === p, '#e0c060'), padding: '5px 8px', boxShadow: top > 0 && tally[p] === top ? '0 0 0 2px rgba(224,192,96,0.5)' : 'none' }}>
                      {lbName(p)}{tally[p] ? ` · ${tally[p]}` : ''}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {a.quote && (
            <div style={{ paddingTop: '10px', borderTop: '1px solid rgba(212, 165, 116, 0.12)', textAlign: 'center' }}>
              <div style={{ fontSize: '9px', letterSpacing: '0.8px', opacity: 0.6 }}>💬 QUOTE OF THE NIGHT</div>
              <div style={{ fontFamily: '"Fraunces", Georgia, serif', fontStyle: 'italic', fontSize: '15px', color: '#d4a574', marginTop: '4px' }}>"{a.quote}"</div>
              <div style={{ fontSize: '10px', opacity: 0.55 }}>— {lbName(TRIP.pledge || PLAYERS[0])}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
function LatestAwards({ scores, snakes, ctp, sideBets }) {
  const days = tripDays().filter((d) => dayDone(d, scores) && ROUNDS.some((r) => dayOf(r) === d && Object.keys(scores[r.id] || {}).length));
  if (!days.length) return null;
  return <AwardsCeremony day={days[days.length - 1]} scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} />;
}
function AllAwards({ scores, snakes, ctp, sideBets }) {
  const days = tripDays().filter((d) => dayDone(d, scores) && ROUNDS.some((r) => dayOf(r) === d && Object.keys(scores[r.id] || {}).length));
  if (!days.length) return null;
  return <div style={{ marginTop: '24px' }}>{days.map((d) => <AwardsCeremony key={d} day={d} scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} />)}</div>;
}

// ---------- power rankings (all-time Elo on net score, every round since 2024) ----------
function powerRankings(roundsChrono) {
  const rating = {}, before = {};
  const lastTrip = roundsChrono.length ? roundsChrono[roundsChrono.length - 1].trip : null;
  let snapped = false;
  roundsChrono.forEach(({ trip, nets }) => {
    if (trip === lastTrip && !snapped) { snapped = true; Object.keys(rating).forEach((p) => { before[p] = rating[p]; }); }
    const ps = Object.keys(nets);
    ps.forEach((p) => { if (rating[p] == null) rating[p] = 1500; });
    const delta = {};
    ps.forEach((a) => {
      delta[a] = 0;
      ps.forEach((b) => {
        if (a === b) return;
        const exp = 1 / (1 + 10 ** ((rating[b] - rating[a]) / 400));
        const res = nets[a] < nets[b] ? 1 : nets[a] === nets[b] ? 0.5 : 0;
        delta[a] += 12 * (res - exp);
      });
    });
    ps.forEach((p) => { rating[p] += delta[p]; });
  });
  return Object.entries(rating).map(([p, r]) => ({ p, r: Math.round(r), ch: before[p] != null ? Math.round(r - before[p]) : null })).sort((a, b) => b.r - a.r);
}

// ---------- trip wrap-up video ----------
async function loadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
async function buildWrapSlides(scores, snakes, ctp, sideBets, locks, predictions) {
  const W = 1080, H = 1350;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const bg = (x) => { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#14361d'); g.addColorStop(1, '#06140a'); x.fillStyle = g; x.fillRect(0, 0, W, H); };
  const SERIF = '"Fraunces", Georgia, serif', SANS = 'Inter, -apple-system, sans-serif';
  const slides = [];
  // Title
  {
    const c = mk(), x = c.getContext('2d'); bg(x);
    try { const logo = await loadImg(TRIP.logo); x.drawImage(logo, (W - 760) / 2, 150, 760, 760 * (logo.height / logo.width)); } catch (e) { /* no logo */ }
    x.textAlign = 'center'; x.fillStyle = '#d4a574'; x.font = `700 30px ${SANS}`; x.fillText('THE WRAP-UP', W / 2, 1020);
    x.fillStyle = '#f4ead5'; x.font = `700 64px ${SERIF}`; x.fillText(TRIP.name, W / 2, 1100);
    x.font = `500 30px ${SANS}`; x.fillStyle = 'rgba(244,234,213,0.7)'; x.fillText(TRIP.dates, W / 2, 1150);
    slides.push(c);
  }
  // Each finished round's recap card, with its photos after it
  for (const round of ROUNDS) {
    if (!roundFinished(round, scores)) continue;
    const blob = await makeRecapImage(round, scores, snakes, ctp, sideBets);
    const url = URL.createObjectURL(blob);
    try { const img = await loadImg(url); const c = mk(); c.getContext('2d').drawImage(img, 0, 0, W, H); slides.push(c); } finally { URL.revokeObjectURL(url); }
    const photos = Object.entries(EXTRAS.photos?.[round.id] || {}).flatMap(([h, list]) => Object.values(list || {}).map((ph) => ({ h: Number(h), ph })));
    for (const { h, ph } of photos.slice(0, 4)) {
      try {
        const img = await loadImg(ph.d);
        const c = mk(), x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
        const s = Math.max(W / img.width, H / img.height);
        x.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
        const g = x.createLinearGradient(0, H - 300, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.85)'); x.fillStyle = g; x.fillRect(0, H - 300, W, 300);
        x.textAlign = 'left'; x.fillStyle = '#d4a574'; x.font = `700 26px ${SANS}`; x.fillText('📸 EVIDENCE', 70, H - 130);
        x.fillStyle = '#f4ead5'; x.font = `700 48px ${SERIF}`; x.fillText(`Hole ${h + 1} · ${round.name}`, 70, H - 70);
        slides.push(c);
      } catch (e) { /* skip a bad photo */ }
    }
  }
  // The 4-iron files
  if (bragCfg() && bragShots().length) {
    const cfg = bragCfg(), t = bragStats(bragShots());
    const c = mk(), x = c.getContext('2d'); bg(x);
    x.textAlign = 'center'; x.fillStyle = '#e0c060'; x.font = `700 30px ${SANS}`; x.fillText(`THE ${cfg.club.toUpperCase()} FILES`, W / 2, 230);
    x.fillStyle = '#f4ead5'; x.font = `italic 600 46px ${SERIF}`;
    wrapText(x, `"${cfg.quote}"`, W - 200).forEach((ln, i) => x.fillText(ln, W / 2, 340 + i * 58));
    x.fillStyle = 'rgba(244,234,213,0.6)'; x.font = `500 30px ${SANS}`; x.fillText(`— ${lbName(cfg.player)}`, W / 2, 500);
    x.fillStyle = '#e07070'; x.font = `800 220px ${SERIF}`; x.fillText(String(t.avg), W / 2, 820);
    x.fillStyle = '#f4ead5'; x.font = `600 40px ${SANS}`; x.fillText('ACTUAL AVERAGE', W / 2, 890);
    x.fillStyle = '#d4a574'; x.font = `500 34px ${SANS}`; x.fillText(`${t.made} of ${t.n} made it to ${cfg.claim} · longest ${t.best}`, W / 2, 980);
    slides.push(c);
  }
  // Final standings
  {
    const { totals } = computeTripTotals(scores, snakes, ctp, sideBets, locks, predictions);
    const order = [...PLAYERS].sort((a, b) => totals[b].total - totals[a].total);
    const c = mk(), x = c.getContext('2d'); bg(x);
    x.textAlign = 'center'; x.fillStyle = '#d4a574'; x.font = `700 30px ${SANS}`; x.fillText('FINAL STANDINGS', W / 2, 220);
    x.fillStyle = '#f4ead5'; x.font = `700 72px ${SERIF}`; x.fillText(`${lbName(order[0])} wins`, W / 2, 320);
    order.forEach((p, i) => {
      const y = 480 + i * 140;
      x.fillStyle = i === 0 ? 'rgba(212,165,116,0.16)' : 'rgba(244,234,213,0.05)'; x.fillRect(110, y - 80, W - 220, 115);
      x.textAlign = 'left'; x.fillStyle = '#f4ead5'; x.font = `600 50px ${SANS}`; x.fillText(`${i + 1}. ${lbName(p)}`, 150, y);
      x.textAlign = 'right'; x.font = `700 52px ${SANS}`; x.fillStyle = totals[p].total >= 0 ? '#8fc06e' : '#e07070'; x.fillText(fmtMoney(totals[p].total), W - 150, y);
    });
    slides.push(c);
  }
  // Pledge verdict
  if (TRIP.pledge) {
    const st = pledgeStatus();
    const c = mk(), x = c.getContext('2d'); bg(x);
    try { const face = await loadImg('/marshall.png'); x.drawImage(face, (W - 600) / 2, 180, 600, 600 * (face.height / face.width)); } catch (e) { /* no photo */ }
    x.textAlign = 'center'; x.fillStyle = '#c090d0'; x.font = `700 30px ${SANS}`; x.fillText('THE PLEDGE VERDICT', W / 2, 920);
    const verdict = st.status === 'passed' ? 'WELCOME TO HERBTOWN' : st.status === 'failed' ? 'BLACKBALLED' : st.status === 'hung' ? 'HUNG JURY' : 'STILL PLEDGING';
    x.fillStyle = st.status === 'passed' ? '#8fc06e' : st.status === 'failed' ? '#e07070' : '#d4a574'; x.font = `800 74px ${SERIF}`; x.fillText(verdict, W / 2, 1020);
    x.fillStyle = '#f4ead5'; x.font = `500 34px ${SANS}`; x.fillText(`${lbName(TRIP.pledge)} · ${st.passed} pass · ${st.balled} blackball`, W / 2, 1090);
    slides.push(c);
  }
  // Sign-off
  {
    const c = mk(), x = c.getContext('2d'); bg(x);
    x.textAlign = 'center'; x.fillStyle = '#f4ead5'; x.font = `700 70px ${SERIF}`;
    wrapText(x, TRIP.wrap?.signoff || 'See you next year, gents.', W - 200).forEach((ln, i) => x.fillText(ln, W / 2, 620 + i * 86));
    x.fillStyle = '#d4a574'; x.font = `700 28px ${SANS}`; x.fillText('HERBTOWN CLASSIC', W / 2, 860);
    slides.push(c);
  }
  return slides;
}

function TripVideoCard({ scores, snakes, ctp, sideBets, locks, predictions }) {
  const canvasRef = useRef(null);
  const [state, setState] = useState({ phase: 'idle' });
  const anyDone = ROUNDS.some((r) => roundFinished(r, scores) && Object.keys(scores[r.id] || {}).length);
  if (TRIP.status === 'past' && !anyDone) return null;
  const supported = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;
  const make = async () => {
    setState({ phase: 'building' });
    try {
      await Promise.all(['700 64px Fraunces', '600 30px Inter'].map((f) => document.fonts.load(f))).catch(() => {});
      const slides = await buildWrapSlides(scores, snakes, ctp, sideBets, locks, predictions);
      const c = canvasRef.current;
      const x = c.getContext('2d');
      const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const rec = new MediaRecorder(c.captureStream(30), mime ? { mimeType: mime, videoBitsPerSecond: 6e6 } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((res) => { rec.onstop = res; });
      const per = 2.6, fade = 0.5, total = slides.length * per;
      setState({ phase: 'recording', total });
      rec.start(250);
      const t0 = performance.now();
      await new Promise((res) => {
        const frame = () => {
          const t = (performance.now() - t0) / 1000;
          if (t >= total) { res(); return; }
          const i = Math.min(slides.length - 1, Math.floor(t / per));
          const local = (t - i * per) / per;
          const drawS = (s, k, alpha) => { const z = 1 + 0.06 * k; x.globalAlpha = alpha; x.drawImage(s, (c.width - c.width * z) / 2, (c.height - c.height * z) / 2, c.width * z, c.height * z); };
          x.globalAlpha = 1; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
          drawS(slides[i], local, 1);
          const into = t - i * per - (per - fade);
          if (into > 0 && slides[i + 1]) drawS(slides[i + 1], 0, into / fade);
          x.globalAlpha = 1;
          setState((st) => (st.phase === 'recording' ? { ...st, t } : st));
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      rec.stop();
      await done;
      const blob = new Blob(chunks, { type: (mime || 'video/webm').split(';')[0] });
      setState({ phase: 'ready', blob, url: URL.createObjectURL(blob), ext: blob.type.includes('mp4') ? 'mp4' : 'webm' });
    } catch (e) {
      console.error('wrap video', e);
      setState({ phase: 'error' });
    }
  };
  const share = async () => {
    const file = new File([state.blob], `herbtown-${TRIP.id}.${state.ext}`, { type: state.blob.type });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: `${TRIP.name} wrap-up` }); } catch (e) { /* cancelled */ } }
    else { const a = document.createElement('a'); a.href = state.url; a.download = file.name; a.click(); }
  };
  return (
    <div style={{ ...cardStyle('rgba(192, 144, 208, 0.5)'), marginTop: '24px' }}>
      <div style={{ ...cardTitle('#c090d0'), marginBottom: '6px' }}>🎬 TRIP WRAP-UP VIDEO</div>
      <div style={{ fontSize: '11px', opacity: 0.7, marginBottom: '10px' }}>Every round recap, the evidence photos, the final standings and the pledge verdict, cut into one video for the group chat.</div>
      <canvas ref={canvasRef} width={1080} height={1350} style={{ width: '100%', borderRadius: '10px', display: state.phase === 'recording' ? 'block' : 'none' }} />
      {state.phase === 'recording' && <div style={{ fontSize: '10px', opacity: 0.6, marginTop: '6px', textAlign: 'center' }}>Recording… {Math.round(((state.t || 0) / state.total) * 100)}%</div>}
      {state.phase === 'ready' && (
        <>
          <video src={state.url} controls playsInline style={{ width: '100%', borderRadius: '10px' }} />
          <button onClick={share} style={{ ...pillBtn(true, '#c090d0'), width: '100%', padding: '12px', marginTop: '8px' }}>SEND TO THE GROUP CHAT</button>
        </>
      )}
      {(state.phase === 'idle' || state.phase === 'error' || state.phase === 'ready') && (
        <button onClick={make} disabled={!supported || !anyDone} style={{ ...pillBtn(state.phase !== 'ready', '#c090d0'), width: '100%', padding: '12px', marginTop: '8px', opacity: supported && anyDone ? 1 : 0.4 }}>
          {state.phase === 'ready' ? '↻ REMAKE IT' : '🎬 MAKE THE VIDEO'}
        </button>
      )}
      {state.phase === 'building' && <div style={{ fontSize: '11px', opacity: 0.7, textAlign: 'center' }}>Cutting the tape…</div>}
      {state.phase === 'error' && <div style={{ fontSize: '10px', color: '#e07070', marginTop: '6px' }}>Couldn't make the video on this phone. Try another browser.</div>}
      {!supported && <div style={{ fontSize: '10px', opacity: 0.6, marginTop: '6px' }}>This browser can't record video. Try Safari or Chrome.</div>}
      {supported && !anyDone && <div style={{ fontSize: '10px', opacity: 0.6, marginTop: '6px' }}>Unlocks after the first round is finished.</div>}
    </div>
  );
}

// ============= POST TO GHIN =============
// GHIN has no public API for posting, so this card lays everything out to type into the GHIN app.
// Only for live trips (Big Cedar data lives at the db root, which is archived).
const ghinEnabled = () => TRIP.status !== 'past';
const holesIn = (round, scores, p) =>
  Array.from({ length: round.holes || 18 }, (_, h) => parseInt(scores[round.id]?.[h]?.[p], 10)).filter((n) => !isNaN(n)).length;

// GHIN tee to select, with a hint for combo tees
function ghinTeeHint(round, tee) {
  if (!tee || !tee.includes('/')) return null;
  const fwd = round.comboForwardHoles?.[tee] ?? round.forwardTeeHoles;
  if (fwd) return 'Pick the "' + tee + '" combo in GHIN';
  const [back, front] = tee.split('/');
  return 'No rated ' + tee + ' combo here: ask the shop, or post from the tee you played most (' + back + ' vs ' + front + ')';
}

// Players who finished a round of this trip but haven't ticked "posted"
function ghinPending(scores) {
  if (!ghinEnabled()) return [];
  const out = [];
  ROUNDS.forEach((round) => {
    PLAYERS.forEach((p) => {
      if (holesIn(round, scores, p) === (round.holes || 18) && !EXTRAS.ghin?.[round.id]?.[p]) out.push({ round, player: p });
    });
  });
  return out;
}

function GhinCard({ round, scores }) {
  const [open, setOpen] = useState(false);
  const n = round.holes || 18;
  const posted = EXTRAS.ghin?.[round.id] || {};
  const ready = PLAYERS.filter((p) => holesIn(round, scores, p) === n);
  if (ready.length === 0) return null;
  const left = ready.filter((p) => !posted[p]).length;
  const toggle = (p) => EXTRAS.patch('ghin', [round.id, p], posted[p] ? null : true);
  const cell = { textAlign: 'center', padding: '3px 0', fontSize: '11px' };

  return (
    <div style={{ marginTop: '12px', border: '1px solid rgba(107, 158, 78, 0.55)', background: 'rgba(107, 158, 78, 0.06)', borderRadius: '14px' }}>
      <button
        onClick={() => setOpen(!open)}
        style={{ width: '100%', padding: '10px', background: 'transparent', border: 'none', color: '#8fc06e', fontSize: '10px', letterSpacing: '0.8px', fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}
      >
        <span>📲 POST TO GHIN</span>
        <span style={{ fontWeight: 400, opacity: 0.8 }}>
          {left === 0 ? 'all posted ✓' : left + ' to post'} {open ? '▲' : '▼'}
        </span>
      </button>
      {open && (
        <div style={{ padding: '0 12px 12px' }}>
          <div style={{ fontSize: '10px', opacity: 0.7, marginBottom: '10px', lineHeight: 1.5 }}>
            GHIN app → <b>Post Score</b> → <b>Hole-by-Hole</b> → course <b style={{ color: '#d4a574' }}>{round.name}</b>, 18 holes, played {round.day.split(' ')[0]}.
            Type in your gross scores below; GHIN applies the net double bogey limit itself.
          </div>
          {ready.map((p) => {
            const g = Array.from({ length: n }, (_, h) => parseInt(scores[round.id]?.[h]?.[p], 10));
            const front = g.slice(0, 9).reduce((a, b) => a + b, 0);
            const back = g.slice(9).reduce((a, b) => a + b, 0);
            const tee = round.tees?.[p];
            const hint = ghinTeeHint(round, tee);
            return (
              <div key={p} style={{ padding: '10px 0', borderTop: '1px solid rgba(212, 165, 116, 0.2)', opacity: posted[p] ? 0.55 : 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <div>
                    <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '15px' }}>{lbName(p)}</span>
                    {tee && <span style={{ marginLeft: '8px' }}><TeeBadge tee={tee} /></span>}
                  </div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#d4a574' }}>
                    {front + back} <span style={{ fontSize: '10px', opacity: 0.6, fontWeight: 400 }}>({front}/{back})</span>
                  </div>
                </div>
                {hint && <div style={{ fontSize: '9px', color: '#c090d0', marginBottom: '6px' }}>{hint}</div>}
                {[0, 9].map((start) => (
                  <div key={start} style={{ display: 'grid', gridTemplateColumns: '28px repeat(9, 1fr)', marginBottom: '2px' }}>
                    <div style={{ ...cell, fontSize: '8px', opacity: 0.5 }}>{start === 0 ? 'OUT' : 'IN'}</div>
                    {g.slice(start, start + 9).map((sc, i) => {
                      const par = round.pars[start + i];
                      return (
                        <div key={i} style={{ ...cell, background: 'rgba(0,0,0,0.2)', margin: '0 1px', borderRadius: '14px' }}>
                          <div style={{ fontSize: '7px', opacity: 0.45 }}>{start + i + 1}</div>
                          <div style={{ fontWeight: 700, color: sc < par ? '#6b9e4e' : sc > par + 1 ? '#c44b4b' : '#f4ead5' }}>{sc}</div>
                        </div>
                      );
                    })}
                  </div>
                ))}
                <button
                  onClick={() => toggle(p)}
                  style={{
                    width: '100%', marginTop: '6px', padding: '8px', borderRadius: '14px', fontSize: '10px', letterSpacing: '0.8px', fontWeight: 700,
                    background: posted[p] ? '#6b9e4e' : 'transparent', border: '1px solid rgba(107, 158, 78, 0.7)',
                    color: posted[p] ? '#0a1f0f' : '#8fc06e',
                  }}
                >{posted[p] ? '✓ POSTED · TAP TO UNDO' : 'I POSTED MINE'}</button>
              </div>
            );
          })}
          <a
            href="https://www.ghin.com/login"
            target="_blank"
            rel="noreferrer"
            style={{ display: 'block', textAlign: 'center', marginTop: '10px', padding: '12px', background: '#8fc06e', color: '#0a1f0f', borderRadius: '14px', fontSize: '11px', letterSpacing: '1.2px', fontWeight: 700, textDecoration: 'none' }}
          >OPEN GHIN ↗</a>
          <div style={{ fontSize: '9px', opacity: 0.5, textAlign: 'center', marginTop: '6px', fontStyle: 'italic' }}>
            Post the same day. Or open the GHIN app on your phone.
          </div>
        </div>
      )}
    </div>
  );
}

// Home-screen nag until everyone has posted
function GhinReminder({ scores, setRoundIdx, setView }) {
  const pending = ghinPending(scores);
  if (pending.length === 0) return null;
  const byRound = {};
  pending.forEach(({ round, player }) => { (byRound[round.id] = byRound[round.id] || { round, players: [] }).players.push(player); });
  return (
    <div style={{ marginBottom: '16px', padding: '10px 12px', border: '1px solid rgba(107, 158, 78, 0.6)', background: 'rgba(107, 158, 78, 0.08)', borderRadius: '14px' }}>
      <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#8fc06e', fontWeight: 700, marginBottom: '6px' }}>📲 POST YOUR SCORES TO GHIN</div>
      {Object.values(byRound).map(({ round, players }) => (
        <button
          key={round.id}
          onClick={() => { setRoundIdx(ROUNDS.findIndex((r) => r.id === round.id)); setView('round'); }}
          style={{ display: 'flex', justifyContent: 'space-between', width: '100%', padding: '4px 0', background: 'transparent', border: 'none', color: '#f4ead5', fontSize: '12px', textAlign: 'left' }}
        >
          <span>{round.name} <span style={{ opacity: 0.55, fontSize: '10px' }}>· {round.day}</span></span>
          <span style={{ color: '#d4a574', fontSize: '11px' }}>{players.map(lbName).join(', ')} ›</span>
        </button>
      ))}
    </div>
  );
}

// ============= SIDE BET MODAL =============
function SideBetModal({ holeIdx, onAdd, onClose, round, roundScores, initialType }) {
  const [betType, setBetType] = useState(initialType || '1v1'); // '1v1' | 'everyone' | 'ou' (pledge double-bogey O/U)
  const [player1, setPlayer1] = useState(PLAYERS[0]);
  const [player2, setPlayer2] = useState(PLAYERS[1]);
  const [amount, setAmount] = useState('5');
  const [comment, setComment] = useState('');

  const handleAdd = () => {
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) { alert('Enter a valid amount'); return; }
    if (betType === '1v1') {
      if (player1 === player2) { alert('Pick two different players'); return; }
      onAdd({
        type: '1v1',
        player1, player2,
        amount: amt,
        comment: comment.trim() || null,
        winner: null,
      });
    } else {
      // Everyone in: all 3 players, comment recommended
      onAdd({
        type: 'everyone',
        players: [...PLAYERS],
        amount: amt,
        comment: comment.trim() || null,
        winner: null,
      });
    }
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(0,0,0,0.75)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 1000, padding: '20px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#0d2818',
          border: '2px solid #c090d0',
          borderRadius: '10px',
          padding: '24px 20px',
          maxWidth: '340px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#c090d0', marginBottom: '4px' }}>⚡ SIDE BET · HOLE {holeIdx + 1} ⚡</div>
          <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '24px', color: '#f4ead5' }}>Double or Nothing</div>
        </div>

        {/* Bet Type Selector */}
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '6px' }}>BET TYPE</div>
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              onClick={() => setBetType('1v1')}
              style={{
                flex: 1, padding: '10px',
                background: betType === '1v1' ? '#c090d0' : 'transparent',
                border: `1px solid ${betType === '1v1' ? '#c090d0' : 'rgba(192, 144, 208, 0.4)'}`,
                color: betType === '1v1' ? '#0a1f0f' : '#f4ead5',
                borderRadius: '14px',
                fontSize: '11px',
                letterSpacing: '0.4px',
                fontWeight: betType === '1v1' ? 700 : 400,
              }}
            >HEAD TO HEAD</button>
            <button
              onClick={() => setBetType('everyone')}
              style={{
                flex: 1, padding: '10px',
                background: betType === 'everyone' ? '#c090d0' : 'transparent',
                border: `1px solid ${betType === 'everyone' ? '#c090d0' : 'rgba(192, 144, 208, 0.4)'}`,
                color: betType === 'everyone' ? '#0a1f0f' : '#f4ead5',
                borderRadius: '14px',
                fontSize: '11px',
                letterSpacing: '0.4px',
                fontWeight: betType === 'everyone' ? 700 : 400,
              }}
            >EVERYONE IN</button>
          </div>
          {ouConfig() && round && (
            <button
              onClick={() => setBetType('ou')}
              style={{
                width: '100%', marginTop: '4px', padding: '10px',
                background: betType === 'ou' ? '#c44b4b' : 'transparent',
                border: `1px solid ${betType === 'ou' ? '#c44b4b' : 'rgba(196, 75, 75, 0.5)'}`,
                color: betType === 'ou' ? '#0a1f0f' : '#e07a5f',
                borderRadius: '14px', fontSize: '11px', letterSpacing: '0.4px', fontWeight: betType === 'ou' ? 700 : 400,
              }}
            >🎰 {lbName(ouConfig().player).toUpperCase()} DOUBLE BOGEY O/U</button>
          )}
        </div>

        {betType === 'ou' && (
          <>
            <MarshOUCard round={round} holeIdx={holeIdx} roundScores={roundScores} />
            <button
              onClick={onClose}
              style={{ width: '100%', marginTop: '14px', padding: '12px', background: '#c090d0', border: 'none', color: '#0a1f0f', borderRadius: '14px', fontSize: '12px', letterSpacing: '0.8px', fontWeight: 700 }}
            >DONE</button>
          </>
        )}

        {betType === 'ou' ? null : betType === '1v1' ? (
          <>
            {/* Player 1 */}
            <div style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '6px' }}>PLAYER 1</div>
              <div style={{ display: 'flex', gap: '4px' }}>
                {PLAYERS.map((p) => (
                  <button
                    key={p}
                    onClick={() => setPlayer1(p)}
                    style={{
                      flex: 1, padding: '10px',
                      background: player1 === p ? '#d4a574' : 'transparent',
                      border: `1px solid ${player1 === p ? '#d4a574' : 'rgba(212, 165, 116, 0.3)'}`,
                      color: player1 === p ? '#0a1f0f' : '#f4ead5',
                      borderRadius: '14px',
                      fontSize: '12px',
                      fontFamily: 'inherit', letterSpacing: '-0.1px',
                      fontWeight: player1 === p ? 700 : 400,
                    }}
                  >{lbName(p)}</button>
                ))}
              </div>
            </div>

            <div style={{ textAlign: 'center', color: '#c090d0', fontSize: '12px', letterSpacing: '0.8px', marginBottom: '14px' }}>VS</div>

            {/* Player 2 */}
            <div style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '6px' }}>PLAYER 2</div>
              <div style={{ display: 'flex', gap: '4px' }}>
                {PLAYERS.map((p) => (
                  <button
                    key={p}
                    onClick={() => setPlayer2(p)}
                    style={{
                      flex: 1, padding: '10px',
                      background: player2 === p ? '#d4a574' : 'transparent',
                      border: `1px solid ${player2 === p ? '#d4a574' : 'rgba(212, 165, 116, 0.3)'}`,
                      color: player2 === p ? '#0a1f0f' : '#f4ead5',
                      borderRadius: '14px',
                      fontSize: '12px',
                      fontFamily: 'inherit', letterSpacing: '-0.1px',
                      fontWeight: player2 === p ? 700 : 400,
                      opacity: p === player1 ? 0.3 : 1,
                    }}
                    disabled={p === player1}
                  >{lbName(p)}</button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div style={{
            marginBottom: '16px',
            padding: '12px',
            background: 'rgba(192, 144, 208, 0.1)',
            border: '1px solid rgba(192, 144, 208, 0.4)',
            borderRadius: '14px',
            textAlign: 'center',
          }}>
            <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '14px', color: '#f4ead5', marginBottom: '4px' }}>
              All 3 players
            </div>
            <div style={{ fontSize: '10px', opacity: 0.7, lineHeight: 1.4 }}>
              Each player puts in the amount. Winner takes the pot.<br/>
              Winner: <span style={{ color: '#6b9e4e' }}>+${amount && !isNaN(parseFloat(amount)) ? parseFloat(amount) * 2 : 0}</span> ·
              Losers: <span style={{ color: '#c44b4b' }}>−${amount || 0}</span> each
            </div>
          </div>
        )}

        {betType !== 'ou' && (<>
        {/* Comment */}
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '6px' }}>WHAT'S THE BET? <span style={{ opacity: 0.5 }}>(optional)</span></div>
          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="closest to pin, longest drive, no 3-putt..."
            maxLength={80}
            style={{
              width: '100%', padding: '10px',
              background: '#0a1f0f',
              border: '1px solid rgba(212, 165, 116, 0.4)',
              color: '#f4ead5',
              fontSize: '13px',
              borderRadius: '14px',
              fontFamily: 'inherit', letterSpacing: '-0.1px',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Amount */}
        <div style={{ marginBottom: '20px' }}>
          <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '6px' }}>
            AMOUNT ($){betType === 'everyone' ? ' · per player' : ''}
          </div>
          <div style={{ display: 'flex', gap: '4px', marginBottom: '6px' }}>
            {[5, 10, 20, 50].map((v) => (
              <button
                key={v}
                onClick={() => setAmount(String(v))}
                style={{
                  flex: 1, padding: '8px',
                  background: amount === String(v) ? 'rgba(212, 165, 116, 0.3)' : 'transparent',
                  border: `1px solid rgba(212, 165, 116, 0.3)`,
                  color: '#f4ead5',
                  borderRadius: '14px',
                  fontSize: '11px',
                }}
              >${v}</button>
            ))}
          </div>
          <input
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Custom"
            style={{
              width: '100%', padding: '10px',
              background: '#0a1f0f',
              border: '1px solid rgba(212, 165, 116, 0.4)',
              color: '#f4ead5',
              fontSize: '16px',
              borderRadius: '14px',
              fontFamily: 'inherit',
              textAlign: 'center',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={onClose}
            style={{
              flex: 1, padding: '12px',
              background: 'transparent',
              border: '1px solid rgba(244, 234, 213, 0.3)',
              color: '#f4ead5',
              borderRadius: '14px',
              fontSize: '11px',
              letterSpacing: '0.8px',
            }}
          >CANCEL</button>
          <button
            onClick={handleAdd}
            style={{
              flex: 1, padding: '12px',
              background: '#c090d0',
              border: '1px solid #c090d0',
              color: '#0a1f0f',
              borderRadius: '14px',
              fontSize: '11px',
              letterSpacing: '0.8px',
              fontWeight: 700,
            }}
          >LOCK IT IN</button>
        </div>
        </>)}
      </div>
    </div>
  );
}

// ============= PREDICTION MODAL =============
// Hole 1 of every standard round: Herby asks each player to predict their gross score
// $20 per player; closest-to-actual at the end of the round wins
function PredictionModal({ round, existing, onSubmit, onClose }) {
  const [preds, setPreds] = useState(() => Object.fromEntries(
    PLAYERS.map((p) => [p, existing?.[p] != null ? String(existing[p]) : ''])
  ));

  // Compute course par as a default suggestion baseline
  const coursePar = round.pars.reduce((s, p) => s + p, 0);

  const handleSubmit = () => {
    const out = {};
    for (const p of PLAYERS) {
      const v = parseInt(preds[p], 10);
      if (isNaN(v) || v < 50 || v > 150) {
        alert(`Enter a valid score for ${lbName(p)} (50-150)`);
        return;
      }
      out[p] = v;
    }
    onSubmit(out);
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(0,0,0,0.85)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 1100, padding: '20px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#0d2818',
          border: '2px solid #d4a574',
          borderRadius: '10px',
          padding: '20px 18px',
          maxWidth: '360px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
        }}
      >
        {/* Herby photo + speech */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '16px' }}>
          <img
            src="/herby.png"
            alt="Herby"
            style={{ width: '70px', height: '70px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0, boxShadow: '0 2px 8px rgba(0,0,0,0.5)' }}
          />
          <div style={{
            flex: 1,
            position: 'relative',
            background: 'rgba(244, 234, 213, 0.92)',
            color: '#0a1f0f',
            padding: '10px 12px',
            borderRadius: '8px',
            fontFamily: 'inherit', letterSpacing: '-0.1px',
            fontSize: '14px',
            lineHeight: 1.3,
          }}>
            "What are we shooting today bro?"
            <div style={{
              position: 'absolute',
              left: '-8px',
              top: '14px',
              width: 0, height: 0,
              borderTop: '8px solid transparent',
              borderBottom: '8px solid transparent',
              borderRight: '10px solid rgba(244, 234, 213, 0.92)',
            }}></div>
          </div>
        </div>

        <div style={{ textAlign: 'center', marginBottom: '14px' }}>
          <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '4px' }}>⚡ HOLE 1 PREDICTION ⚡</div>
          <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '22px', color: '#f4ead5' }}>$20 per player</div>
          <div style={{ fontSize: '10px', opacity: 0.7, marginTop: '4px', fontStyle: 'italic' }}>
            closest gross score guess wins · {round.name} · par {coursePar}
          </div>
        </div>

        {/* Per-player input */}
        {PLAYERS.map((p) => (
          <div key={p} style={{ marginBottom: '12px' }}>
            <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '4px' }}>{lbName(p).toUpperCase()}'S GUESS</div>
            <input
              type="number"
              inputMode="numeric"
              value={preds[p]}
              onChange={(e) => setPreds({ ...preds, [p]: e.target.value })}
              placeholder={String(coursePar + Math.round(round.strokes?.[p] ?? 8) + 5)}
              style={{
                width: '100%', padding: '10px',
                background: '#0a1f0f',
                border: '1px solid rgba(212, 165, 116, 0.4)',
                color: '#f4ead5',
                fontSize: '18px',
                borderRadius: '14px',
                fontFamily: 'inherit',
                textAlign: 'center',
                boxSizing: 'border-box',
              }}
            />
          </div>
        ))}

        {/* Actions */}
        <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
          <button
            onClick={onClose}
            style={{
              flex: 1, padding: '12px',
              background: 'transparent',
              border: '1px solid rgba(244, 234, 213, 0.3)',
              color: '#f4ead5',
              borderRadius: '14px',
              fontSize: '11px',
              letterSpacing: '0.8px',
            }}
          >LATER</button>
          <button
            onClick={handleSubmit}
            style={{
              flex: 1, padding: '12px',
              background: '#d4a574',
              border: '1px solid #d4a574',
              color: '#0a1f0f',
              borderRadius: '14px',
              fontSize: '11px',
              letterSpacing: '0.8px',
              fontWeight: 700,
            }}
          >LOCK IT IN</button>
        </div>
      </div>
    </div>
  );
}

// ============= SCORECARD MODAL =============
function ScorecardModal({ round, roundScores, roundSnakes, roundCtp, results, onJumpToHole, onClose }) {
  // Build per-player running totals; split into Front 9 and Back 9 (for 18-hole rounds)
  const is18 = round.holes === 18;
  const frontHoles = is18 ? 9 : round.holes;
  const backHoles = is18 ? 9 : 0;

  const getScoreForHole = (p, h) => {
    const raw = roundScores[h]?.[p];
    if (raw == null || raw === '') return null;
    const n = parseInt(raw, 10);
    return isNaN(n) ? null : n;
  };

  const getScoreStyle = (gross, par) => {
    if (gross == null) return { color: '#f4ead5', bg: 'transparent' };
    const diff = gross - par;
    // Eagle or better: bright gold double circle feel
    if (diff <= -2) return { color: '#f4ead5', bg: '#d4a574', ring: true };
    // Birdie: gold circle
    if (diff === -1) return { color: '#0a1f0f', bg: '#d4a574' };
    // Par: no decoration
    if (diff === 0) return { color: '#f4ead5', bg: 'transparent' };
    // Bogey: subtle outline
    if (diff === 1) return { color: '#f4ead5', bg: 'transparent', border: true };
    // Double+: red-ish outline
    return { color: '#c44b4b', bg: 'transparent', border: true, doubleBorder: true };
  };

  const computeSubTotal = (p, startHole, count) => {
    let total = 0;
    let hasAny = false;
    for (let h = startHole; h < startHole + count; h++) {
      const s = getScoreForHole(p, h);
      if (s != null) { total += s; hasAny = true; }
    }
    return hasAny ? total : null;
  };

  const computePar = (startHole, count) => {
    let total = 0;
    for (let h = startHole; h < startHole + count; h++) {
      total += round.pars[h] || 0;
    }
    return total;
  };

  const renderSection = (label, startHole, holeCount) => {
    if (holeCount === 0) return null;
    const holeNumbers = Array.from({ length: holeCount }, (_, i) => startHole + i);

    return (
      <div style={{ marginBottom: '16px' }}>
        <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '6px', textAlign: 'center' }}>
          {label}
        </div>
        <div style={{
          overflowX: 'auto',
          border: '1px solid rgba(212, 165, 116, 0.3)',
          borderRadius: '14px',
          background: 'rgba(0,0,0,0.2)',
        }}>
          <div style={{ minWidth: `${80 + holeCount * 28 + 50}px` }}>
            {/* Header: Hole numbers */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: `60px repeat(${holeCount}, 28px) 50px`,
              fontSize: '9px',
              fontWeight: 700,
              letterSpacing: '0.4px',
              background: 'rgba(212, 165, 116, 0.15)',
              borderBottom: '1px solid rgba(212, 165, 116, 0.3)',
            }}>
              <div style={{ padding: '6px 4px', color: '#d4a574' }}>HOLE</div>
              {holeNumbers.map((h) => (
                <div key={h} style={{ padding: '6px 0', textAlign: 'center', color: '#f4ead5' }}>
                  {h + 1}
                </div>
              ))}
              <div style={{ padding: '6px 4px', textAlign: 'center', color: '#d4a574' }}>
                {holeCount === 9 ? (startHole === 0 ? 'OUT' : 'IN') : 'TOT'}
              </div>
            </div>
            {/* Par row */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: `60px repeat(${holeCount}, 28px) 50px`,
              fontSize: '10px',
              background: 'rgba(0,0,0,0.3)',
              borderBottom: '1px solid rgba(212, 165, 116, 0.2)',
            }}>
              <div style={{ padding: '5px 4px', color: '#d4a574', letterSpacing: '0.4px', fontSize: '9px', fontWeight: 600 }}>PAR</div>
              {holeNumbers.map((h) => (
                <div key={h} style={{ padding: '5px 0', textAlign: 'center', opacity: 0.7 }}>
                  {round.pars[h]}
                </div>
              ))}
              <div style={{ padding: '5px 4px', textAlign: 'center', color: '#d4a574', fontWeight: 600 }}>
                {computePar(startHole, holeCount)}
              </div>
            </div>
            {/* Handicap index row (only for standard rounds) */}
            {round.type === 'standard' && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: `60px repeat(${holeCount}, 28px) 50px`,
                fontSize: '9px',
                borderBottom: '1px solid rgba(212, 165, 116, 0.3)',
                opacity: 0.55,
              }}>
                <div style={{ padding: '4px', letterSpacing: '0.4px', fontSize: '8px' }}>HCP</div>
                {holeNumbers.map((h) => (
                  <div key={h} style={{ padding: '4px 0', textAlign: 'center' }}>
                    {round.handicapIndex[h]}
                  </div>
                ))}
                <div style={{ padding: '4px' }}></div>
              </div>
            )}
            {/* Player rows */}
            {teamOrder(round).map((p, idx) => {
              const subTotal = computeSubTotal(p, startHole, holeCount);
              return (
                <div key={p} style={{
                  display: 'grid',
                  gridTemplateColumns: `60px repeat(${holeCount}, 28px) 50px`,
                  fontSize: '13px',
                  borderBottom: idx < PLAYERS.length - 1 ? '1px solid rgba(212, 165, 116, 0.15)' : 'none',
                }}>
                  <div style={{
                    padding: '8px 4px',
                    fontFamily: 'inherit', letterSpacing: '-0.1px',
                    fontSize: '12px',
                    color: '#d4a574',
                    display: 'flex',
                    alignItems: 'center',
                  }}>
                    {lbName(p)}
                  </div>
                  {holeNumbers.map((h) => {
                    const score = getScoreForHole(p, h);
                    const par = round.pars[h];
                    const style = getScoreStyle(score, par);
                    const snakers = Array.isArray(roundSnakes[h]) ? roundSnakes[h] : (roundSnakes[h] ? [roundSnakes[h]] : []);
                    const hasSnake = snakers.includes(p);
                    const ctpWinner = roundCtp[h] === p;
                    return (
                      <div key={h} onClick={() => onJumpToHole(h)} style={{
                        padding: '6px 0',
                        textAlign: 'center',
                        position: 'relative',
                        cursor: 'pointer',
                      }}>
                        <div style={{
                          width: '22px',
                          height: '22px',
                          margin: '0 auto',
                          borderRadius: style.bg !== 'transparent' || style.doubleBorder ? '50%' : '2px',
                          background: style.bg,
                          border: style.border ? `1px solid ${style.doubleBorder ? '#c44b4b' : 'rgba(244, 234, 213, 0.5)'}` : (style.ring ? '2px solid #d4a574' : 'none'),
                          boxShadow: style.ring ? 'inset 0 0 0 2px #0a1f0f, 0 0 0 2px #d4a574' : 'none',
                          color: style.color,
                          fontSize: '12px',
                          fontWeight: 600,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          lineHeight: 1,
                        }}>
                          {score != null ? score : '—'}
                        </div>
                        {hasSnake && (
                          <div style={{
                            position: 'absolute',
                            top: '2px',
                            right: '2px',
                            fontSize: '8px',
                            lineHeight: 1,
                          }}>🐍</div>
                        )}
                        {ctpWinner && (round.type === 'cliffhangers' || round.pars[h] === 3) && (
                          <div style={{
                            position: 'absolute',
                            top: '2px',
                            left: '2px',
                            fontSize: '8px',
                            lineHeight: 1,
                          }}>⛳</div>
                        )}
                      </div>
                    );
                  })}
                  <div style={{
                    padding: '8px 4px',
                    textAlign: 'center',
                    fontWeight: 700,
                    color: '#d4a574',
                    fontSize: '14px',
                  }}>
                    {subTotal != null ? subTotal : '—'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(0,0,0,0.85)',
        zIndex: 1000,
        overflowY: 'auto',
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#0d2818',
          border: '2px solid #d4a574',
          borderRadius: '10px',
          padding: '18px 14px',
          maxWidth: '100%',
          margin: '0 auto',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div>
            <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574' }}>SCORECARD</div>
            <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '22px', color: '#f4ead5' }}>
              {round.name}
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              width: '34px', height: '34px',
              background: 'transparent',
              border: '1px solid rgba(212, 165, 116, 0.4)',
              color: '#d4a574',
              borderRadius: '14px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          ><X size={16} /></button>
        </div>

        {/* Scorecard sections */}
        {is18 ? (
          <>
            {renderSection('FRONT NINE', 0, 9)}
            {renderSection('BACK NINE', 9, 9)}
            {/* Grand total */}
            <div style={{
              marginTop: '12px',
              padding: '12px',
              background: 'rgba(212, 165, 116, 0.1)',
              border: '1px solid #d4a574',
              borderRadius: '14px',
            }}>
              <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '8px', textAlign: 'center' }}>
                TOTAL
              </div>
              {teamOrder(round).map((p, idx) => {
                const gross = results.grossStrokes[p];
                const net = results.netStrokes[p];
                return (
                  <div key={p} style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 0.7fr 0.7fr 0.7fr',
                    gap: '6px',
                    padding: '6px 0',
                    borderTop: idx === 0 ? 'none' : '1px solid rgba(212, 165, 116, 0.15)',
                    fontSize: '13px',
                    alignItems: 'center',
                  }}>
                    <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(p)}</span>
                    <span style={{ textAlign: 'right', opacity: 0.7, fontSize: '11px' }}>
                      GROSS <span style={{ color: '#f4ead5', fontWeight: 600, fontSize: '14px', marginLeft: '4px' }}>{gross != null ? gross : '—'}</span>
                    </span>
                    {round.type === 'standard' ? (
                      <>
                        <span style={{ textAlign: 'right', opacity: 0.5, fontSize: '11px' }}>
                          HCP <span style={{ fontSize: '12px' }}>{round.strokes[p]}</span>
                        </span>
                        <span style={{ textAlign: 'right', fontSize: '11px', opacity: 0.7 }}>
                          NET <span style={{ color: '#d4a574', fontWeight: 700, fontSize: '14px', marginLeft: '4px' }}>{net != null ? net : '—'}</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <span></span>
                        <span style={{ textAlign: 'right' }}></span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          renderSection('FULL ROUND', 0, round.holes)
        )}

        {/* Legend */}
        <div style={{ marginTop: '14px', padding: '10px', background: 'rgba(0,0,0,0.25)', borderRadius: '14px', fontSize: '9px', opacity: 0.75 }}>
          <div style={{ letterSpacing: '0.8px', color: '#d4a574', marginBottom: '6px', fontSize: '9px', fontWeight: 600 }}>LEGEND</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', height: '14px', borderRadius: '50%', border: '2px solid #d4a574', display: 'inline-block' }}></span> Eagle
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', height: '14px', borderRadius: '50%', background: '#d4a574', display: 'inline-block' }}></span> Birdie
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', height: '14px', borderRadius: '14px', border: '1px solid rgba(244, 234, 213, 0.5)', display: 'inline-block' }}></span> Bogey
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', height: '14px', borderRadius: '50%', border: '1px solid #c44b4b', display: 'inline-block' }}></span> Dbl+
            </span>
            <span>🐍 Snake</span>
            {(round.type === 'cliffhangers' || round.pars.includes(3)) && <span>⛳ CTP</span>}
          </div>
          <div style={{ marginTop: '6px', opacity: 0.55, fontSize: '9px' }}>Tap any cell to jump to that hole</div>
        </div>
      </div>
    </div>
  );
}

// ============= ROUND SUMMARY =============
function RoundSummary({ round, results, roundSideBets, scores, predictions, onEditPredictions, isLocked }) {
  // Prediction status (only on standard rounds)
  const pred = round.type === 'standard' ? computeRoundPrediction(round, scores, predictions) : null;
  // Compute side bet totals per player (only settled bets with a winner count)
  const sideBetTotals = zeroMap();
  const settledBetCount = { total: 0, pending: 0 };
  if (roundSideBets) {
    Object.values(roundSideBets).forEach((betsOnHole) => {
      (betsOnHole || []).forEach((bet) => {
        if (!bet.winner) { settledBetCount.pending += 1; return; }
        settledBetCount.total += 1;
        const betType = bet.type || '1v1';
        if (betType === 'everyone') {
          // 3-way: each loser pays bet.amount, winner gets sum from losers
          const players = bet.players || PLAYERS;
          const losers = players.filter((p) => p !== bet.winner);
          sideBetTotals[bet.winner] = (sideBetTotals[bet.winner] || 0) + bet.amount * losers.length;
          losers.forEach((l) => {
            sideBetTotals[l] = (sideBetTotals[l] || 0) - bet.amount;
          });
        } else {
          // 1v1: simple winner +amt, loser -amt
          const loser = bet.winner === bet.player1 ? bet.player2 : bet.player1;
          sideBetTotals[bet.winner] = (sideBetTotals[bet.winner] || 0) + bet.amount;
          sideBetTotals[loser] = (sideBetTotals[loser] || 0) - bet.amount;
        }
      });
    });
  }

  computeOUDebts(round, scores).forEach(({ from, to, amount }) => {
    sideBetTotals[from] -= amount;
    sideBetTotals[to] += amount;
  });

  // Running round $ total per player (stroke + snake + ctp + side + prediction; match settles trip-end)
  const runningTotals = {};
  PLAYERS.forEach((p) => {
    runningTotals[p] = Math.round(
      (results.strokePayouts[p] || 0) +
      (results.snakePayouts[p] || 0) +
      (results.ctpPayouts?.[p] || 0) +
      (sideBetTotals[p] || 0) +
      (pred?.settled ? (pred.payouts[p] || 0) : 0)
    );
  });

  return (
    <div style={{
      marginTop: '20px',
      background: 'rgba(10, 31, 15, 0.8)',
      border: '1px solid rgba(212, 165, 116, 0.3)',
      padding: '16px 14px',
      borderRadius: '14px',
    }}>
      <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '12px', textAlign: 'center' }}>
        ROUND SCORECARD
      </div>

      {/* Prediction status (standard rounds only) */}
      {pred && (
        <div style={{
          marginBottom: '12px',
          padding: '10px',
          background: 'rgba(192, 144, 208, 0.08)',
          border: '1px solid rgba(192, 144, 208, 0.4)',
          borderRadius: '14px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <img src="/herby.png" alt="Herby" style={{ width: '24px', height: '24px', borderRadius: '50%', objectFit: 'cover' }} />
              <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#c090d0', fontWeight: 700 }}>
                ⚡ HERBY'S PREDICTION · $20
              </div>
            </div>
            {!isLocked && (
              <button
                onClick={onEditPredictions}
                style={{
                  padding: '4px 10px',
                  background: 'transparent',
                  border: '1px solid rgba(192, 144, 208, 0.5)',
                  color: '#c090d0',
                  borderRadius: '14px',
                  fontSize: '9px',
                  letterSpacing: '0.4px',
                }}
              >
                {pred.allPredicted ? 'EDIT' : 'ENTER'}
              </button>
            )}
          </div>
          {!pred.allPredicted ? (
            <div style={{ fontSize: '11px', opacity: 0.7, fontStyle: 'italic', textAlign: 'center', padding: '4px 0' }}>
              "What are we shooting today bro?" — waiting on guesses
            </div>
          ) : (
            <div>
              {PLAYERS.map((p) => {
                const guess = pred.predictions[p];
                const actual = pred.actuals[p];
                const diff = pred.diffs[p];
                const isWinner = pred.settled && pred.winners.includes(p);
                return (
                  <div key={p} style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 0.5fr 0.5fr 0.5fr',
                    gap: '6px',
                    padding: '4px 0',
                    fontSize: '12px',
                    alignItems: 'center',
                  }}>
                    <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      {isWinner && <Trophy size={11} style={{ color: '#d4a574' }} />}
                      {lbName(p)}
                    </span>
                    <span style={{ textAlign: 'center', fontSize: '11px', opacity: 0.85 }}>
                      <span style={{ opacity: 0.55, fontSize: '9px' }}>guess</span><br/>
                      <span style={{ color: '#c090d0', fontWeight: 600 }}>{guess}</span>
                    </span>
                    <span style={{ textAlign: 'center', fontSize: '11px', opacity: 0.85 }}>
                      <span style={{ opacity: 0.55, fontSize: '9px' }}>actual</span><br/>
                      <span style={{ color: '#d4a574', fontWeight: 600 }}>{pred.roundComplete ? actual : '—'}</span>
                    </span>
                    <span style={{ textAlign: 'right', fontSize: '11px' }}>
                      {pred.settled ? (
                        <>
                          <span style={{ opacity: 0.55, fontSize: '9px' }}>off by {diff}</span><br/>
                          <span style={{ fontWeight: 700, color: pred.payouts[p] >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                            {pred.payouts[p] >= 0 ? '+' : ''}${Math.round(pred.payouts[p])}
                          </span>
                        </>
                      ) : (
                        <span style={{ opacity: 0.4, fontSize: '9px', fontStyle: 'italic' }}>locked in</span>
                      )}
                    </span>
                  </div>
                );
              })}
              {pred.settled && (
                <div style={{ fontSize: '9px', opacity: 0.6, marginTop: '6px', textAlign: 'center', fontStyle: 'italic' }}>
                  {pred.winners.length === 1
                    ? `${pred.winners[0]} called it closest · won $${Math.round(pred.payouts[pred.winners[0]])}`
                    : `Tied · ${pred.winners.map(lbName).join(' & ')} split the pot`}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Round-so-far running totals */}
      <div style={{
        marginBottom: '16px',
        padding: '10px',
        background: 'rgba(212, 165, 116, 0.08)',
        border: '1px solid rgba(212, 165, 116, 0.3)',
        borderRadius: '14px',
      }}>
        <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '8px', fontWeight: 600, textAlign: 'center' }}>
          WHERE THINGS STAND
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.5fr 0.5fr 0.45fr 0.45fr 0.4fr 0.6fr', gap: '3px', fontSize: '9px', opacity: 0.55, letterSpacing: '0.4px', marginBottom: '4px' }}>
          <div>PLAYER</div>
          <div style={{ textAlign: 'center' }}>{RULES.strokeFormat === 'nassau' ? 'NASSAU' : 'STROKE'}</div>
          <div style={{ textAlign: 'center' }}>MATCH</div>
          <div style={{ textAlign: 'center' }}>🐍</div>
          <div style={{ textAlign: 'center' }}>⛳</div>
          <div style={{ textAlign: 'center' }}>⚡</div>
          <div style={{ textAlign: 'right' }}>ROUND</div>
        </div>
        {PLAYERS.map((p) => {
          const stroke = Math.round(results.strokePayouts[p] || 0);
          const matchPts = Math.round(results.matchPoints?.[p] || 0);
          const snake = Math.round(results.snakePayouts[p] || 0);
          const ctpVal = Math.round(results.ctpPayouts?.[p] || 0);
          const side = Math.round(sideBetTotals[p] || 0);
          const total = runningTotals[p];
          return (
            <div key={p} style={{
              display: 'grid',
              gridTemplateColumns: '1fr 0.5fr 0.5fr 0.45fr 0.45fr 0.4fr 0.6fr',
              gap: '3px',
              padding: '5px 0',
              fontSize: '12px',
              alignItems: 'center',
            }}>
              <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '13px' }}>{lbName(p)}</span>
              <span style={{ textAlign: 'center', color: stroke >= 0 ? '#6b9e4e' : '#c44b4b', fontSize: '11px' }}>
                {stroke >= 0 ? '+' : ''}{stroke}
              </span>
              <span style={{ textAlign: 'center', color: matchPts >= 0 ? '#6b9e4e' : '#c44b4b', fontSize: '11px' }}>
                {matchPts >= 0 ? '+' : ''}{matchPts}p
              </span>
              <span style={{ textAlign: 'center', color: snake >= 0 ? '#6b9e4e' : '#c44b4b', fontSize: '11px' }}>
                {snake >= 0 ? '+' : ''}{snake}
              </span>
              <span style={{ textAlign: 'center', color: ctpVal >= 0 ? '#6b9e4e' : '#c44b4b', fontSize: '11px' }}>
                {ctpVal >= 0 ? '+' : ''}{ctpVal}
              </span>
              <span style={{ textAlign: 'center', color: side >= 0 ? '#6b9e4e' : '#c44b4b', fontSize: '11px' }}>
                {side >= 0 ? '+' : ''}{side}
              </span>
              <span style={{ textAlign: 'right', fontWeight: 700, color: total >= 0 ? '#6b9e4e' : '#c44b4b', fontSize: '13px' }}>
                {total >= 0 ? '+' : ''}${total}
              </span>
            </div>
          );
        })}
        {(settledBetCount.total > 0 || settledBetCount.pending > 0) && (
          <div style={{ fontSize: '9px', opacity: 0.55, marginTop: '6px', textAlign: 'center', letterSpacing: '0.4px' }}>
            ⚡ {settledBetCount.total} side bet{settledBetCount.total !== 1 ? 's' : ''} settled
            {settledBetCount.pending > 0 && ` · ${settledBetCount.pending} pending`}
          </div>
        )}
      </div>

      {/* Strokes */}
      <div style={{ marginBottom: '14px' }}>
        <div style={{ fontSize: '10px', opacity: 0.55, letterSpacing: '0.8px', marginBottom: '6px' }}>STROKES</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.55fr 0.55fr 0.55fr 0.6fr', gap: '6px', fontSize: '9px', opacity: 0.5, letterSpacing: '0.4px', marginBottom: '4px' }}>
          <div>PLAYER</div>
          <div style={{ textAlign: 'right' }}>GROSS</div>
          <div style={{ textAlign: 'right' }}>HCP</div>
          <div style={{ textAlign: 'right' }}>NET</div>
          <div style={{ textAlign: 'right' }}>$</div>
        </div>
        {PLAYERS.map((p, i) => (
          <div key={p} style={{
            display: 'grid',
            gridTemplateColumns: '1.2fr 0.55fr 0.55fr 0.55fr 0.6fr',
            gap: '6px',
            padding: '5px 0',
            borderTop: i === 0 ? 'none' : '1px solid rgba(212, 165, 116, 0.1)',
            alignItems: 'center',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '13px' }}>
              {(results.strokePayouts[p] || 0) > 0 && (results.strokePayouts[p] === Math.max(...PLAYERS.map((q) => results.strokePayouts[q] || 0))) && <Crown size={11} style={{ color: '#d4a574' }} />}
              {lbName(p)}
            </div>
            <div style={{ textAlign: 'right', fontSize: '13px' }}>{results.grossStrokes[p] || '—'}</div>
            <div style={{ textAlign: 'right', fontSize: '11px', opacity: 0.6 }}>
              {round.type === 'standard' ? `-${round.strokes[p]}` : '—'}
            </div>
            <div style={{ textAlign: 'right', fontSize: '13px', color: results.strokePayouts[p] > 0 ? '#d4a574' : '#f4ead5', fontWeight: 600 }}>
              {results.netStrokes[p] != null ? results.netStrokes[p] : '—'}
            </div>
            <div style={{ textAlign: 'right', fontSize: '12px', fontWeight: 600, color: (results.strokePayouts[p] || 0) >= 0 ? '#6b9e4e' : '#c44b4b' }}>
              {(results.strokePayouts[p] || 0) > 0 ? '+' : ''}{results.strokePayouts[p] || 0}
            </div>
          </div>
        ))}
      </div>

      {/* Nassau: front / back / overall */}
      {results.nassau && (
        <div style={{ marginBottom: '14px', paddingTop: '10px', borderTop: '1px solid rgba(212, 165, 116, 0.2)' }}>
          <div style={{ fontSize: '10px', opacity: 0.55, letterSpacing: '0.8px', marginBottom: '6px' }}>
            NASSAU · NET · WINNER COLLECTS FROM EACH PLAYER
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: `1.1fr repeat(${PLAYERS.length}, 0.6fr)`, gap: '4px', fontSize: '9px', opacity: 0.5, letterSpacing: '0.4px', marginBottom: '4px' }}>
            <div></div>
            {PLAYERS.map((p) => <div key={p} style={{ textAlign: 'center' }}>{lbName(p).toUpperCase().slice(0, 6)}</div>)}
          </div>
          {results.nassau.segments.map((seg) => (
            <div key={seg.key} style={{ display: 'grid', gridTemplateColumns: `1.1fr repeat(${PLAYERS.length}, 0.6fr)`, gap: '4px', padding: '5px 0', alignItems: 'center', borderTop: '1px solid rgba(212, 165, 116, 0.1)' }}>
              <div style={{ fontSize: '10px', letterSpacing: '0.4px' }}>
                {seg.label} <span style={{ color: '#d4a574' }}>${seg.amount}</span>
                <div style={{ fontSize: '8px', opacity: 0.55, marginTop: '1px' }}>
                  {!seg.complete ? 'in progress' : seg.winners.length === PLAYERS.length ? 'all tied · push' : seg.winners.length > 1 ? 'tied · split' : 'settled'}
                </div>
              </div>
              {PLAYERS.map((p) => {
                const won = seg.complete && seg.winners.includes(p) && seg.winners.length < PLAYERS.length;
                return (
                  <div key={p} style={{ textAlign: 'center', fontSize: '13px', fontWeight: won ? 700 : 400, color: won ? '#d4a574' : '#f4ead5' }}>
                    {won && <Crown size={9} style={{ color: '#d4a574', marginRight: '2px' }} />}
                    {seg.nets[p] != null ? seg.nets[p] : '—'}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* Match Play */}
      {round.type === 'standard' && (
        <div style={{ marginBottom: '14px', paddingTop: '10px', borderTop: '1px solid rgba(212, 165, 116, 0.2)' }}>
          <div style={{ fontSize: '10px', opacity: 0.55, letterSpacing: '0.8px', marginBottom: '6px' }}>
            MATCH PLAY{RULES.matchFormat === '2v2' ? (RULES.matchScoring === 'lowHigh' ? ' · 2v2 LOW + HIGH NET' : ' · 2v2 BEST BALL') : ''} · POINTS BANK · ${MATCH_POINT_VALUE}/pt at trip end
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.6fr 0.6fr', gap: '6px', fontSize: '9px', opacity: 0.5, letterSpacing: '0.4px', marginBottom: '4px' }}>
            <div>PLAYER</div>
            <div style={{ textAlign: 'right' }}>POINTS</div>
            <div style={{ textAlign: 'right' }}>$ if trip ended</div>
          </div>
          {PLAYERS.map((p) => (
            <div key={p} style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.6fr 0.6fr', gap: '6px', padding: '4px 0', fontSize: '13px' }}>
              <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(p)}</span>
              <span style={{ textAlign: 'right', color: '#d4a574', fontWeight: 600 }}>
                {results.matchPoints[p] >= 0 ? '+' : ''}{results.matchPoints[p]}
              </span>
              <span style={{ textAlign: 'right', fontWeight: 500, opacity: 0.65, color: results.matchPayouts[p] >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                {results.matchPayouts[p] >= 0 ? '+' : ''}${results.matchPayouts[p]}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Snakes */}
      <div style={{ paddingTop: '10px', borderTop: '1px solid rgba(212, 165, 116, 0.2)' }}>
        <div style={{ fontSize: '10px', opacity: 0.55, letterSpacing: '0.8px', marginBottom: '6px' }}>
          SNAKES · ${SNAKE_VALUE} each
        </div>
        {PLAYERS.map((p) => (
          <div key={p} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', fontSize: '12px' }}>
            <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(p)}</span>
            <span style={{ opacity: 0.7 }}>
              {results.snakesByPlayer[p]?.count || 0} snake{(results.snakesByPlayer[p]?.count || 0) !== 1 ? 's' : ''}
            </span>
          </div>
        ))}
        {results.snakePayment.pending && results.snakePayment.pendingHolders.length > 0 && (
          <div style={{
            marginTop: '10px',
            padding: '16px 12px',
            background: 'rgba(196, 75, 75, 0.08)',
            border: '2px solid rgba(196, 75, 75, 0.5)',
            borderRadius: '10px',
            textAlign: 'center',
          }}>
            <div style={{
              fontSize: '10px',
              letterSpacing: '1.5px',
              color: '#c44b4b',
              fontWeight: 700,
              marginBottom: '14px',
            }}>
              🐍 CURRENTLY HOLDING THE SNAKE 🐍
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: '14px', marginBottom: '12px', flexWrap: 'wrap' }}>
              {results.snakePayment.pendingHolders.map((p) => (
                <ShameSticker key={p} player={p} avatarSize={90} seed={`${round.id}-${results.snakePayment.totalSnakes}`} />
              ))}
            </div>
            <div style={{ fontSize: '10px', opacity: 0.7, letterSpacing: '0.4px', fontStyle: 'italic' }}>
              {results.snakePayment.totalSnakes} snake{results.snakePayment.totalSnakes !== 1 ? 's' : ''} · ${results.snakePayment.amount} pot · finalizes when round ends
            </div>
          </div>
        )}
        {results.snakePayment.wash && (
          <div style={{
            marginTop: '8px',
            padding: '8px',
            background: 'rgba(244, 234, 213, 0.05)',
            border: '1px solid rgba(212, 165, 116, 0.3)',
            borderRadius: '14px',
            fontSize: '11px',
            textAlign: 'center',
            letterSpacing: '0.4px',
          }}>
            🐍 <span style={{ color: '#d4a574', fontWeight: 700 }}>WASH</span> — everyone snaked on the last hole
            <div style={{ fontSize: '9px', opacity: 0.6, marginTop: '2px' }}>
              ({results.snakePayment.totalSnakes} snakes total · no money changes hands)
            </div>
          </div>
        )}
        {results.snakePayment.losers && results.snakePayment.losers.length > 0 && !results.snakePayment.wash && (
          <div style={{
            marginTop: '10px',
            padding: '16px 12px',
            background: 'rgba(196, 75, 75, 0.12)',
            border: '2px solid rgba(196, 75, 75, 0.5)',
            borderRadius: '10px',
            textAlign: 'center',
          }}>
            {/* Shame label */}
            <div style={{
              fontSize: '10px',
              letterSpacing: '1.5px',
              color: '#c44b4b',
              fontWeight: 700,
              marginBottom: '14px',
            }}>
              🐍 SNAKE HOLDER{results.snakePayment.losers.length > 1 ? 'S' : ''} 🐍
            </div>

            {/* Big sticker faces with quotes */}
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: '14px', marginBottom: '12px', flexWrap: 'wrap' }}>
              {results.snakePayment.losers.map((p) => (
                <ShameSticker key={p} player={p} avatarSize={90} seed={`${round.id}-final`} />
              ))}
            </div>

            {/* Payment line */}
            <div style={{ fontSize: '13px', letterSpacing: '0.4px', color: '#f4ead5' }}>
              {results.snakePayment.losers.length > 1 ? 'SPLIT' : 'PAYS'}{' '}
              <span style={{ color: '#c44b4b', fontWeight: 700, fontSize: '22px' }}>${results.snakePayment.amount}</span>
            </div>
            <div style={{ fontSize: '9px', opacity: 0.6, marginTop: '4px', letterSpacing: '0.4px' }}>
              {results.snakePayment.totalSnakes} snake{results.snakePayment.totalSnakes !== 1 ? 's' : ''} · {results.snakePayment.losers.length > 1 ? `last ${results.snakePayment.losers.length} snakers split the pot` : 'last snaker pays'}
            </div>
          </div>
        )}
      </div>

      {/* CTP */}
      {(round.type === 'cliffhangers' || (round.type === 'standard' && round.pars.includes(3))) && (
        <div style={{ marginTop: '14px', paddingTop: '10px', borderTop: '1px solid rgba(212, 165, 116, 0.2)' }}>
          <div style={{ fontSize: '10px', opacity: 0.55, letterSpacing: '0.8px', marginBottom: '6px' }}>
            {round.type === 'cliffhangers'
              ? `CLOSEST TO PIN · $${CTP_VALUE}/hole from each player`
              : `CLOSEST TO PIN · PAR 3s · $${CTP_PAR3_VALUE}/hole from each player`}
          </div>
          {PLAYERS.map((p) => {
            const count = results.ctpCounts[p] || 0;
            const payout = Math.round(results.ctpPayouts?.[p] || 0);
            return (
              <div key={p} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', fontSize: '12px' }}>
                <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(p)}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ opacity: 0.7 }}>{count} CTP</span>
                  <span style={{ color: payout >= 0 ? '#6b9e4e' : '#c44b4b', fontWeight: 700, minWidth: '40px', textAlign: 'right' }}>
                    {payout >= 0 ? '+' : ''}${payout}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}

    </div>
  );
}

// ============= COMPUTATION =============
// ============= AWARDS =============
// Compute who currently holds the Larson ticket (hot streak) and the Rolph book (bad run) for a round
// Larson: 2+ pars (or better) in a row (most recent qualifying streak, gross vs par)
// Rolph: triple bogey OR 2+ double bogeys in a row OR down 7+ match points (most recent qualifying disaster)
// If multiple players qualify simultaneously, the one whose qualifying hole is most recent holds
// Compute who currently holds the various awards for a round.
// Larson (hot streak): 2+ pars (or better) in a row — MUST still be alive on most recently scored hole
// Rolph (cold streak): qualifying bad holes — MUST still be alive (no subsequent recovery)
// Eagle/Ace (positive dinner award): any hole-in-one or eagle — persists until round ends
// Match-play Rolph: down 7+ match points — persists (it's an accumulated stat)
function computeRoundAwards(round, scores, snakes, ctp) {
  const roundScores = scores[round.id] || {};
  const larsonCandidates = []; // {player, lastHole, streakLen}
  const rolphCandidates = []; // {player, lastHole, reason, severity}
  const dinnerCandidates = []; // {player, lastHole, kind, holeNumber}

  PLAYERS.forEach((p) => {
    // Find the last hole this player has scored — if their current streak doesn't reach that hole, it's broken
    let lastScoredHoleForPlayer = -1;
    for (let h = round.holes - 1; h >= 0; h--) {
      const raw = roundScores[h]?.[p];
      if (raw != null && raw !== '' && !isNaN(parseInt(raw, 10))) {
        lastScoredHoleForPlayer = h;
        break;
      }
    }

    let parStreakLen = 0;
    let parStreakEndHole = -1; // last hole of the current streak

    let doubleStreakLen = 0;
    let rolphLastHole = -1;
    let rolphReason = '';
    let rolphSeverity = 'mild';
    let tripleCount = 0;

    // Dinner (eagle/ace) — any eagle or better sighting persists through the round
    let dinnerLastHole = -1;
    let dinnerKind = '';
    let dinnerHoleNumber = -1;

    for (let h = 0; h < round.holes; h++) {
      const raw = roundScores[h]?.[p];
      const par = round.pars[h] || 4;
      const gross = (raw != null && raw !== '') ? parseInt(raw, 10) : null;
      if (gross == null || isNaN(gross)) continue;
      const diff = gross - par;

      // Par tracking: par or better
      if (diff <= 0) {
        parStreakLen += 1;
        parStreakEndHole = h;
      } else {
        // Streak broken — reset
        parStreakLen = 0;
        parStreakEndHole = -1;
      }

      // Dinner: eagle (2 under), ace (hole-in-one = always 1)
      if (gross === 1) {
        dinnerLastHole = h;
        dinnerKind = 'ace';
        dinnerHoleNumber = h + 1;
      } else if (diff <= -2) {
        // Keep the most recent/best — but ace always beats eagle
        if (dinnerKind !== 'ace') {
          dinnerLastHole = h;
          dinnerKind = 'eagle';
          dinnerHoleNumber = h + 1;
        }
      }

      // Rolph tracking
      if (diff >= 4) {
        rolphLastHole = h;
        rolphReason = `${diff === 4 ? 'quad' : diff + '-over'} on hole ${h + 1}`;
        rolphSeverity = 'severe';
        doubleStreakLen = 0;
        tripleCount += 1;
      } else if (diff === 3) {
        rolphLastHole = h;
        rolphReason = `triple on hole ${h + 1}`;
        tripleCount += 1;
        if (tripleCount >= 2) {
          rolphSeverity = 'severe';
          rolphReason = `${tripleCount} triples this round`;
        } else if (rolphSeverity !== 'severe') {
          rolphSeverity = 'mild';
        }
        doubleStreakLen = 0;
      } else if (diff === 2) {
        doubleStreakLen += 1;
        if (doubleStreakLen >= 3) {
          rolphLastHole = h;
          rolphReason = `${doubleStreakLen} doubles in a row`;
          rolphSeverity = 'severe';
        } else if (doubleStreakLen >= 2) {
          rolphLastHole = h;
          rolphReason = `${doubleStreakLen} doubles in a row`;
          if (rolphSeverity !== 'severe') rolphSeverity = 'mild';
        }
      } else {
        // Par or birdie (or eagle/ace already counted above) — breaks the bad streak
        doubleStreakLen = 0;
      }
    }

    // Larson qualifies only if the current par-streak is ≥2 AND reaches the last scored hole
    if (parStreakLen >= 2 && parStreakEndHole === lastScoredHoleForPlayer) {
      larsonCandidates.push({ player: p, lastHole: parStreakEndHole, streakLen: parStreakLen });
    }

    // Rolph (par-based) qualifies only if the last bad-run trigger is the player's most recent scored hole
    // i.e., they haven't "recovered" with a par or birdie since.
    // This means: either (a) the last hole was the trigger itself, OR (b) subsequent holes were also ≥bogey
    // Easiest check: the player's score on lastScoredHoleForPlayer must not be par-or-better
    if (rolphLastHole >= 0) {
      const lastScore = roundScores[lastScoredHoleForPlayer]?.[p];
      const lastGross = lastScore != null ? parseInt(lastScore, 10) : null;
      const lastPar = round.pars[lastScoredHoleForPlayer] || 4;
      const lastDiff = (lastGross != null && !isNaN(lastGross)) ? (lastGross - lastPar) : null;
      // Cold streak is still alive if they haven't posted par-or-better since the trigger
      if (lastDiff != null && lastDiff >= 1) {
        rolphCandidates.push({
          player: p,
          lastHole: lastScoredHoleForPlayer,
          reason: rolphReason,
          severity: rolphSeverity,
        });
      }
    }

    // Dinner persists through the round regardless of subsequent play
    if (dinnerLastHole >= 0) {
      dinnerCandidates.push({
        player: p,
        lastHole: dinnerLastHole,
        kind: dinnerKind,
        holeNumber: dinnerHoleNumber,
      });
    }
  });

  // Match-play Rolph trigger: if a player is down 7+ match points in this round, they qualify too
  if (round.type === 'standard' && snakes !== undefined && ctp !== undefined) {
    try {
      const results = computeRoundResults(round, scores, snakes, ctp);
      const matchPoints = results.matchPoints || {};
      // We want net match points: points won minus points given up.
      // Since matchPayouts is net dollars at $4/pt, matchPayouts / 4 = net points
      const netPoints = {};
      PLAYERS.forEach((p) => {
        netPoints[p] = Math.round((results.matchPayouts[p] || 0) / MATCH_POINT_VALUE);
      });
      // Find the last hole with a completed score (for ordering against par-based candidates)
      let lastScoredHole = -1;
      for (let h = round.holes - 1; h >= 0; h--) {
        const hs = roundScores[h] || {};
        if (PLAYERS.every((pl) => hs[pl] != null && hs[pl] !== '')) {
          lastScoredHole = h;
          break;
        }
      }
      PLAYERS.forEach((p) => {
        const np = netPoints[p];
        if (np <= -7) {
          // Already qualifying for par-based Rolph? if so, mark existing severity as severe
          const existing = rolphCandidates.find((c) => c.player === p);
          if (existing) {
            existing.severity = 'severe';
            existing.reason = `${existing.reason} · down ${Math.abs(np)} in match play`;
            if (lastScoredHole > existing.lastHole) existing.lastHole = lastScoredHole;
          } else {
            rolphCandidates.push({
              player: p,
              lastHole: lastScoredHole >= 0 ? lastScoredHole : 0,
              reason: `down ${Math.abs(np)} points in match play`,
              severity: 'severe',
            });
          }
        }
      });
    } catch (e) {
      // Silent fallback — don't break the award system if match compute fails
    }
  }

  // Winner = whoever has the most recent triggering hole (highest lastHole index)
  larsonCandidates.sort((a, b) => b.lastHole - a.lastHole);
  rolphCandidates.sort((a, b) => b.lastHole - a.lastHole);
  dinnerCandidates.sort((a, b) => b.lastHole - a.lastHole);

  return {
    larson: larsonCandidates[0] || null,
    rolph: rolphCandidates[0] || null,
    dinner: dinnerCandidates[0] || null,
  };
}

// Predictions: $20 per player, closest gross to actual wins.
// Only settles when the round is fully scored. Returns {predictions, actuals, diffs, winners, payouts, settled, roundComplete}
function computeRoundPrediction(round, scores, predictions) {
  const roundScores = scores[round.id] || {};
  const preds = (predictions || {})[round.id] || {};

  const result = {
    predictions: preds,
    actuals: {},
    diffs: {},
    winners: [], // array of player names (could be multiple if tied)
    payouts: zeroMap(),
    settled: false,
    roundComplete: false,
    allPredicted: PLAYERS.every((p) => preds[p] != null),
  };

  // Round complete = all 18 holes scored for all 3 players
  let complete = true;
  for (let h = 0; h < round.holes; h++) {
    const hs = roundScores[h] || {};
    if (!PLAYERS.every((p) => hs[p] != null && hs[p] !== '')) {
      complete = false;
      break;
    }
  }
  result.roundComplete = complete;

  if (!complete || !result.allPredicted) return result;

  // Compute gross totals
  PLAYERS.forEach((p) => {
    let gross = 0;
    for (let h = 0; h < round.holes; h++) {
      const v = roundScores[h]?.[p];
      const n = parseInt(v, 10);
      if (!isNaN(n)) gross += n;
    }
    result.actuals[p] = gross;
    result.diffs[p] = Math.abs(gross - preds[p]);
  });

  // Find minimum diff — winners are everyone tied at it
  const minDiff = Math.min(...PLAYERS.map((p) => result.diffs[p]));
  result.winners = PLAYERS.filter((p) => result.diffs[p] === minDiff);

  // Payouts: each loser pays PREDICTION_VALUE; winners split the pot
  const losers = PLAYERS.filter((p) => !result.winners.includes(p));
  const pot = losers.length * PREDICTION_VALUE;
  losers.forEach((l) => { result.payouts[l] = -PREDICTION_VALUE; });
  if (result.winners.length > 0 && pot > 0) {
    const perWinner = pot / result.winners.length;
    result.winners.forEach((w) => { result.payouts[w] = perWinner; });
  }
  result.settled = true;

  return result;
}

// Net score for one player on one hole (gross capped at triple bogey, minus handicap strokes on standard rounds)
function holeNet(round, holeScores, p, h) {
  const gross = parseInt(holeScores?.[p], 10);
  if (isNaN(gross)) return null;
  const par = round.pars[h] || 4;
  const capped = capAtTripleBogey(gross, par);
  if (round.type !== 'standard') return capped;
  const strokesH = getHandicapStrokesPerHole(round.strokes[p], round.handicapIndex)[h] || 0;
  return capped - strokesH;
}

// Match play pairing for a hole: { sideA: [...], sideB: [...], soloPlayer? }
// 2v1: solo (rotates every 6 holes) vs the other two. 2v2: fixed partners from round.teams.
function getHoleSides(round, h) {
  if (round.type !== 'standard') return null;
  if (RULES.matchFormat === '2v2' && round.teams) {
    return { sideA: round.teams[0], sideB: round.teams[1] };
  }
  if (RULES.matchFormat === '2v1') {
    const solo = generateTeams(round.id)[Math.floor(h / 6)];
    return { sideA: [solo], sideB: PLAYERS.filter((p) => p !== solo), soloPlayer: solo };
  }
  return null;
}

// 2v2 points on a hole, given each player's net. Low+high scoring: one point for the better
// team low net, one for the better team high net. Otherwise one point for the best ball.
// Returns [{ kind: 'low'|'high'|'best', winners, losers }] — halved points are left out —
// and how many points were in play.
function teamHolePoints(sides, net) {
  const kinds = RULES.matchScoring === 'lowHigh' ? ['low', 'high'] : ['best'];
  const pick = (side, kind) => (kind === 'high' ? Math.max : Math.min)(...side.map((p) => net[p]));
  const points = [];
  kinds.forEach((kind) => {
    const a = pick(sides.sideA, kind), b = pick(sides.sideB, kind);
    if (a === b) return;
    points.push(a < b ? { kind, winners: sides.sideA, losers: sides.sideB } : { kind, winners: sides.sideB, losers: sides.sideA });
  });
  return { points, inPlay: kinds.length };
}

// Each loser pays `amount`, split evenly among the winners. Returns debts [{from,to,amount}].
function loserPaysEach(winners, losers, amount) {
  const out = [];
  if (winners.length === 0 || losers.length === 0) return out;
  losers.forEach((from) => winners.forEach((to) => out.push({ from, to, amount: amount / winners.length })));
  return out;
}

const debtsToPayouts = (debtList) => {
  const out = zeroMap();
  debtList.forEach(({ from, to, amount }) => { out[from] -= amount; out[to] += amount; });
  return out;
};

// Classic Big Cedar per-round stroke payout: 1st +$70 ($40 from 3rd, $30 from 2nd), 3rd -$70
function placeStrokeDebts(netStrokes) {
  const sorted = Object.entries(netStrokes).sort((a, b) => a[1] - b[1]);
  if (sorted.length !== 3) return [];
  const [[p1, v1], [p2, v2], [p3, v3]] = sorted;
  if (v1 === v2 && v2 === v3) return [];
  if (v1 === v2) return [{ from: p3, to: p1, amount: 35 }, { from: p3, to: p2, amount: 35 }];
  if (v2 === v3) return [{ from: p2, to: p1, amount: 35 }, { from: p3, to: p1, amount: 35 }];
  return [{ from: p3, to: p1, amount: 40 }, { from: p2, to: p1, amount: 30 }, { from: p3, to: p2, amount: 30 }];
}

// Nassau: individual net stroke play on the front 9, back 9 and full 18.
// Each segment settles as soon as everyone has finished it; low net wins, ties split.
function nassauResults(round, roundScores) {
  const segs = [
    { key: 'front', label: 'FRONT 9', holes: [0, 1, 2, 3, 4, 5, 6, 7, 8] },
    { key: 'back', label: 'BACK 9', holes: [9, 10, 11, 12, 13, 14, 15, 16, 17] },
    { key: 'overall', label: 'OVERALL', holes: Array.from({ length: round.holes }, (_, i) => i) },
  ];
  const debts = [];
  const segments = segs.map((seg) => {
    const amount = RULES.nassau?.[seg.key] || 0;
    const nets = {};
    let complete = true;
    PLAYERS.forEach((p) => {
      let total = 0;
      let played = 0;
      seg.holes.forEach((h) => {
        const n = holeNet(round, roundScores[h], p, h);
        if (n == null) complete = false;
        else { total += n; played += 1; }
      });
      nets[p] = played > 0 ? +total.toFixed(1) : null;
    });
    let winners = [];
    if (complete) {
      const low = Math.min(...PLAYERS.map((p) => nets[p]));
      winners = PLAYERS.filter((p) => nets[p] === low);
      if (winners.length < PLAYERS.length) {
        debts.push(...loserPaysEach(winners, PLAYERS.filter((p) => !winners.includes(p)), amount));
      }
    }
    return { ...seg, amount, nets, complete, winners };
  });
  return { segments, debts };
}

function computeRoundResults(round, scores, snakes, ctp) {
  const roundScores = scores[round.id] || {};
  const roundSnakes = snakes[round.id] || {};
  const roundCtp = ctp[round.id] || {};

  // Gross / Net strokes
  const grossStrokes = {};
  const netStrokes = {};
  let allComplete = true;
  PLAYERS.forEach((p) => {
    let gross = 0;
    let hasAny = false;
    let playerComplete = true;
    for (let h = 0; h < round.holes; h++) {
      const s = roundScores[h]?.[p];
      if (s != null && s !== '') {
        const num = parseInt(s, 10);
        if (!isNaN(num)) {
          const par = round.pars[h] || 4;
          gross += capAtTripleBogey(num, par);
          hasAny = true;
        } else {
          playerComplete = false;
        }
      } else {
        playerComplete = false;
      }
    }
    if (hasAny) {
      grossStrokes[p] = gross;
      netStrokes[p] = round.type === 'standard' ? +(gross - round.strokes[p]).toFixed(1) : gross;
    }
    if (!playerComplete) allComplete = false;
  });

  // Stroke play money
  let strokeDebts = [];
  let nassau = null;
  if (RULES.strokeFormat === 'nassau' && round.type === 'standard') {
    nassau = nassauResults(round, roundScores);
    strokeDebts = nassau.debts;
  } else if (allComplete && Object.keys(netStrokes).length === PLAYERS.length) {
    strokeDebts = placeStrokeDebts(netStrokes);
  }
  const strokePayouts = debtsToPayouts(strokeDebts);

  // Match play: 2v1 — the side with the lowest net ball wins the hole.
  // 2v2 — see teamHolePoints (low + high net = 2 points a hole on Streamsong).
  // Winners +1 point each (a solo 2v1 winner gets +2); money is ${MATCH_POINT_VALUE}/pt.
  const matchPoints = zeroMap();
  const matchDetails = []; // debts [{from,to,amount}] per hole won
  for (let h = 0; h < round.holes; h++) {
    const sides = getHoleSides(round, h);
    if (!sides) break;
    const holeScores = roundScores[h] || {};
    if (!PLAYERS.every((p) => holeScores[p] != null && holeScores[p] !== '')) continue;
    if (!sides.soloPlayer) {
      const net = Object.fromEntries(PLAYERS.map((p) => [p, holeNet(round, holeScores, p, h) ?? 99]));
      teamHolePoints(sides, net).points.forEach(({ winners, losers }) => {
        winners.forEach((w) => { matchPoints[w] += 1; });
        losers.forEach((l) => { matchPoints[l] -= 1; });
        matchDetails.push(...loserPaysEach(winners, losers, MATCH_POINT_VALUE));
      });
      continue;
    }
    const best = (side) => Math.min(...side.map((p) => holeNet(round, holeScores, p, h) ?? 99));
    const a = best(sides.sideA);
    const b = best(sides.sideB);
    if (a === b) continue;
    const [winners, losers] = a < b ? [sides.sideA, sides.sideB] : [sides.sideB, sides.sideA];
    if (sides.soloPlayer) {
      // 2v1: every member of the losing side pays every member of the winning side one point
      winners.forEach((w) => { matchPoints[w] += losers.length; });
      losers.forEach((l) => { matchPoints[l] -= winners.length; });
      losers.forEach((from) => winners.forEach((to) => matchDetails.push({ from, to, amount: MATCH_POINT_VALUE })));
    } else {
      winners.forEach((w) => { matchPoints[w] += 1; });
      losers.forEach((l) => { matchPoints[l] -= 1; });
      matchDetails.push(...loserPaysEach(winners, losers, MATCH_POINT_VALUE));
    }
  }
  // Big Cedar showed points as solo +2 / team +1 each (no negatives)
  if (RULES.matchFormat === '2v1') {
    PLAYERS.forEach((p) => { matchPoints[p] = 0; });
    matchDetails.forEach(({ to }) => { matchPoints[to] += 1; });
  }
  const matchPayouts = debtsToPayouts(matchDetails);

  // Snakes: last holder(s) pay total × SNAKE_VALUE
  // If multiple players snake on the final-snake hole, they split the payout owed to non-snakers
  // If everyone snakes on the last hole → wash (no money changes)
  const snakesByPlayer = {};
  PLAYERS.forEach((p) => { snakesByPlayer[p] = { count: 0 }; });
  let totalSnakes = 0;
  let lastHolders = [];
  let lastHoleIdx = -1;
  const holeKeys = Object.keys(roundSnakes).map(Number).sort((x, y) => x - y);
  holeKeys.forEach((h) => {
    const raw = roundSnakes[h];
    const playersOnHole = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    const validPlayers = playersOnHole.filter((p) => PLAYERS.includes(p));
    if (validPlayers.length === 0) return;
    validPlayers.forEach((p) => { snakesByPlayer[p].count += 1; totalSnakes += 1; });
    if (h > lastHoleIdx) {
      lastHoleIdx = h;
      lastHolders = validPlayers;
    }
  });

  const snakeAmount = totalSnakes * SNAKE_VALUE;
  const snakeDebts = [];
  if (allComplete && lastHolders.length > 0 && totalSnakes > 0) {
    const nonHolders = PLAYERS.filter((p) => !lastHolders.includes(p));
    if (nonHolders.length > 0) {
      // Each last holder pays an equal share of the pot, split among the non-holders
      const perLoser = snakeAmount / lastHolders.length;
      lastHolders.forEach((from) => nonHolders.forEach((to) => snakeDebts.push({ from, to, amount: perLoser / nonHolders.length })));
    }
  }
  const snakePayouts = debtsToPayouts(snakeDebts);

  const snakePayment = {
    losers: allComplete ? lastHolders : [],
    loser: allComplete && lastHolders.length === 1 ? lastHolders[0] : null,
    totalSnakes,
    amount: snakeAmount,
    wash: allComplete && lastHolders.length === PLAYERS.length && totalSnakes > 0,
    pending: !allComplete && totalSnakes > 0,
    pendingHolders: lastHolders,
  };

  // CTP: every hole on a par-3 course, par 3s on standard rounds; winner collects from each player
  const ctpCounts = zeroMap();
  const ctpDebts = [];
  Object.entries(roundCtp).forEach(([holeIdxStr, winner]) => {
    if (!PLAYERS.includes(winner)) return;
    ctpCounts[winner] += 1;
    const holeIdx = parseInt(holeIdxStr, 10);
    const par = round.pars[holeIdx] || 4;
    let value = 0;
    if (round.type === 'cliffhangers') value = CTP_VALUE;
    else if (round.type === 'standard' && par === 3) value = CTP_PAR3_VALUE;
    if (value === 0) return;
    PLAYERS.forEach((from) => { if (from !== winner) ctpDebts.push({ from, to: winner, amount: value }); });
  });
  const ctpPayouts = debtsToPayouts(ctpDebts);

  return {
    grossStrokes,
    netStrokes,
    strokePayouts,
    strokeDebts,
    nassau,
    matchPoints,
    matchPayouts,
    matchDetails,
    snakesByPlayer,
    snakePayment,
    snakePayouts,
    snakeDebts,
    ctpCounts,
    ctpPayouts,
    ctpDebts,
  };
}

// ============= SUMMARY VIEW =============
function SummaryView({ scores, snakes, ctp, sideBets, locks, predictions, setView }) {
  const golf = computeTripTotals(scores, snakes, ctp, sideBets, locks, predictions);
  const { totals, tripComplete } = golf;
  const { debts, netDebts } = withExpenses(golf.debts);
  const maxTotal = Math.max(...PLAYERS.map((p) => totals[p].total));

  return (
    <div className="fade-in safe-top" style={{ paddingLeft: '16px', paddingRight: '16px', paddingBottom: '80px', maxWidth: '500px', margin: '0 auto' }}>
      <button
        onClick={() => setView('home')}
        style={{
          padding: '7px 10px',
          background: 'transparent',
          border: '1px solid rgba(212, 165, 116, 0.3)',
          color: '#d4a574',
          borderRadius: '14px',
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '10px',
          letterSpacing: '0.8px',
          marginBottom: '16px',
        }}
      >
        <ChevronLeft size={13} /> BACK
      </button>

      <div style={{ textAlign: 'center', marginBottom: '24px' }}>
        <Trophy size={36} style={{ color: '#d4a574', marginBottom: '6px' }} />
        <h2 style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '38px', margin: 0 }}>The Ledger</h2>
        <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574', marginTop: '4px' }}>
          {TRIP.title.toUpperCase()}
        </div>
      </div>

      {/* Player cards */}
      {PLAYERS.map((p) => {
        const t = totals[p];
        const leader = t.total === maxTotal && maxTotal > 0;
        return (
          <div key={p} style={{
            background: 'rgba(244, 234, 213, 0.04)',
            border: `1px solid ${leader ? '#d4a574' : 'rgba(212, 165, 116, 0.25)'}`,
            padding: '14px',
            marginBottom: '10px',
            borderRadius: '14px',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '26px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                {leader && <Crown size={18} style={{ color: '#d4a574' }} />}
                <PlayerAvatar player={p} size={36} />
                {lbName(p)}
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '9px', opacity: 0.5, letterSpacing: '0.8px' }}>TOTAL</div>
                <div style={{ fontSize: '24px', fontWeight: 700, color: t.total >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                  {t.total >= 0 ? '+' : ''}${t.total}
                </div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr 1fr', gap: '4px', fontSize: '10px' }}>
              <div style={{ padding: '6px 4px', background: 'rgba(0,0,0,0.2)', borderRadius: '14px' }}>
                <div style={{ opacity: 0.5, letterSpacing: '0.4px', marginBottom: '2px', fontSize: '8px' }}>STROKE</div>
                <div style={{ fontSize: '12px', fontWeight: 600, color: t.stroke >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                  {t.stroke >= 0 ? '+' : ''}${t.stroke}
                </div>
              </div>
              <div style={{ padding: '6px 4px', background: 'rgba(0,0,0,0.2)', borderRadius: '14px' }}>
                <div style={{ opacity: 0.5, letterSpacing: '0.4px', marginBottom: '2px', fontSize: '8px' }}>MATCH</div>
                <div style={{ fontSize: '12px', fontWeight: 600, color: (tripComplete ? t.match : t.matchPoints) >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                  {tripComplete
                    ? `${t.match >= 0 ? '+' : ''}$${t.match}`
                    : `${t.matchPoints >= 0 ? '+' : ''}${t.matchPoints}p`}
                </div>
              </div>
              <div style={{ padding: '6px 4px', background: 'rgba(0,0,0,0.2)', borderRadius: '14px' }}>
                <div style={{ opacity: 0.5, letterSpacing: '0.4px', marginBottom: '2px', fontSize: '8px' }}>🐍 SNK</div>
                <div style={{ fontSize: '12px', fontWeight: 600, color: t.snake >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                  {t.snake >= 0 ? '+' : ''}${t.snake}
                </div>
              </div>
              <div style={{ padding: '6px 4px', background: 'rgba(0,0,0,0.2)', borderRadius: '14px' }}>
                <div style={{ opacity: 0.5, letterSpacing: '0.4px', marginBottom: '2px', fontSize: '8px' }}>⛳ CTP</div>
                <div style={{ fontSize: '12px', fontWeight: 600, color: t.ctp >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                  {t.ctp >= 0 ? '+' : ''}${t.ctp}
                </div>
              </div>
              <div style={{ padding: '6px 4px', background: 'rgba(0,0,0,0.2)', borderRadius: '14px' }}>
                <div style={{ opacity: 0.5, letterSpacing: '0.4px', marginBottom: '2px', fontSize: '8px' }}>⚡ SIDE</div>
                <div style={{ fontSize: '12px', fontWeight: 600, color: t.side >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                  {t.side >= 0 ? '+' : ''}${t.side}
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {TRIP.status !== 'past' && <div style={{ marginTop: '24px' }}><ExpensesCard /></div>}
      <ExpensesLedgerCard />

      {/* Settlements section */}
      <Settlements debts={debts} netDebts={netDebts} />

      <AllAwards scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} />

      <TripVideoCard scores={scores} snakes={snakes} ctp={ctp} sideBets={sideBets} locks={locks} predictions={predictions} />

      {/* Per-round breakdown */}
      <div style={{ marginTop: '24px' }}>
        <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '10px', textAlign: 'center' }}>
          ROUND BY ROUND
        </div>
        {ROUNDS.map((r) => {
          const results = computeRoundResults(r, scores, snakes, ctp);
          const hasData = Object.keys(results.grossStrokes).length > 0;
          if (!hasData) return null;
          return (
            <div key={r.id} style={{
              background: 'rgba(244, 234, 213, 0.03)',
              border: '1px solid rgba(212, 165, 116, 0.15)',
              padding: '10px 12px',
              marginBottom: '8px',
              borderRadius: '14px',
            }}>
              <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '13px', marginBottom: '6px', color: '#d4a574' }}>
                {r.name}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', fontSize: '11px' }}>
                {PLAYERS.map((p) => {
                  const roundTotal = (results.strokePayouts[p] || 0) + (results.snakePayouts[p] || 0) + (results.ctpPayouts?.[p] || 0) + (tripComplete ? (results.matchPayouts[p] || 0) : 0);
                  return (
                    <div key={p} style={{ textAlign: 'center' }}>
                      <div style={{ opacity: 0.55, fontSize: '10px', marginBottom: '1px' }}>{lbName(p)}</div>
                      <div style={{ fontWeight: 600, color: roundTotal >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                        {roundTotal >= 0 ? '+' : ''}${roundTotal}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============= SETTLEMENTS =============
function Settlements({ debts, netDebts }) {
  const rawList = [];
  PLAYERS.forEach((from) => {
    PLAYERS.forEach((to) => {
      if (from === to) return;
      const amt = Math.round(debts[from]?.[to] || 0);
      if (amt > 0) rawList.push({ from, to, amount: amt });
    });
  });

  const netList = [];
  PLAYERS.forEach((from) => {
    PLAYERS.forEach((to) => {
      if (from === to) return;
      const amt = Math.round(netDebts[from]?.[to] || 0);
      if (amt > 0) netList.push({ from, to, amount: amt });
    });
  });

  if (rawList.length === 0 && netList.length === 0) return null;

  return (
    <div style={{ marginTop: '24px' }}>
      <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '10px', textAlign: 'center' }}>
        SETTLEMENTS
      </div>

      <div style={{
        background: 'rgba(107, 158, 78, 0.08)',
        border: '1px solid #6b9e4e',
        padding: '14px',
        borderRadius: '14px',
        marginBottom: '10px',
      }}>
        <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#6b9e4e', marginBottom: '8px', fontWeight: 600 }}>
          NET SETTLEMENT (WHO PAYS WHO)
        </div>
        {netList.length === 0 ? (
          <div style={{ fontSize: '12px', opacity: 0.6, textAlign: 'center', padding: '8px' }}>Everyone's even!</div>
        ) : (
          netList.map((d, i) => (
            <div key={i} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: '8px 4px',
              borderBottom: i < netList.length - 1 ? '1px solid rgba(107, 158, 78, 0.2)' : 'none',
            }}>
              <div style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <PlayerAvatar player={d.from} size={24} />
                <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', color: '#c44b4b' }}>{lbName(d.from)}</span>
                <span style={{ opacity: 0.5, margin: '0 4px' }}>→</span>
                <PlayerAvatar player={d.to} size={24} />
                <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', color: '#6b9e4e' }}>{lbName(d.to)}</span>
              </div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#d4a574' }}>${d.amount}</div>
            </div>
          ))
        )}
      </div>

      <details style={{
        background: 'rgba(244, 234, 213, 0.03)',
        border: '1px solid rgba(212, 165, 116, 0.2)',
        borderRadius: '14px',
        padding: '10px 14px',
      }}>
        <summary style={{
          fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574',
          cursor: 'pointer', fontWeight: 600, listStyle: 'none',
        }}>
          ▸ SHOW RAW DEBTS ({rawList.length} transactions)
        </summary>
        <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid rgba(212, 165, 116, 0.2)' }}>
          {rawList.length === 0 ? (
            <div style={{ fontSize: '11px', opacity: 0.6, textAlign: 'center', padding: '8px' }}>No debts yet</div>
          ) : (
            rawList.map((d, i) => (
              <div key={i} style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                padding: '5px 0', fontSize: '11px', opacity: 0.8,
              }}>
                <div>
                  <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(d.from)}</span>
                  <span style={{ opacity: 0.5, margin: '0 6px' }}>owes</span>
                  <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{lbName(d.to)}</span>
                </div>
                <div style={{ fontWeight: 600, color: '#d4a574' }}>${d.amount}</div>
              </div>
            ))
          )}
        </div>
      </details>
    </div>
  );
}

// ============= PAST TRIPS DATA =============
// Historical trip data — settled, immutable archive of prior years
const PAST_TRIPS = [
  {
    id: '2025_main',
    year: 2025,
    annual: '2nd Annual',
    name: 'Arcadia Bluffs',
    logo: '/logo_2025_main.png',
    location: 'Arcadia, MI · w/ American Dunes opener',
    dateLabel: 'Summer 2025',
    champion: 'Frosty',
    championAmount: 585.5,
    standings: [
      { player: 'Frosty', total: 585.5, place: 1, gross: 510, net: 510 },
      { player: 'Herby', total: -235, place: 2, gross: 599, net: 551 },
      { player: 'Carlos', total: -351.5, place: 3, gross: 597, net: 549 },
    ],
    settlements: [
      { from: 'Carlos', to: 'Frosty', amount: 351 },
      { from: 'Herby', to: 'Frosty', amount: 235 },
    ],
    rules: [
      '$150 overall stroke winner from each loser',
      '$4 / split sixes per point',
      '$50 from each loser net stroke play per round',
      '$3 snakes per round (OB / Water / 3-putt)',
      '$30 per loser per CTP',
      'Rotating match play — $60 if solo wins, $40 if team wins',
    ],
    rounds: [
      {
        label: 'Thurs 2:20PM',
        course: 'American Dunes — Valor',
        match: 'Herby v Carlos/Frosty',
        scores: [
          { player: 'Frosty', gross: 83, net: 83, snakes: 6, sixes: 42, ctp: -30, match: 20, stroke: 25 },
          { player: 'Herby', gross: 91, net: 83, snakes: 6, sixes: 39, ctp: 15, match: -40, stroke: 25 },
          { player: 'Carlos', gross: 99, net: 91, snakes: -12, sixes: 27, ctp: 15, match: 20, stroke: -50 },
        ],
      },
      {
        label: 'Fri 8:30AM',
        course: 'Arcadia Bluffs — Bluffs',
        match: 'Carlos v Herby/Frosty',
        note: 'Carlos paid $450 for caddie',
        scores: [
          { player: 'Frosty', gross: 86, net: 86, snakes: 13.5, sixes: 43, ctp: 60, match: 20, stroke: 100 },
          { player: 'Herby', gross: 99, net: 91, snakes: -27, sixes: 34, ctp: -30, match: 20, stroke: -50 },
          { player: 'Carlos', gross: 106, net: 98, snakes: 13.5, sixes: 31, ctp: -30, match: -40, stroke: -50 },
        ],
      },
      {
        label: 'Fri 2:45PM',
        course: 'Arcadia Bluffs — South',
        match: 'Frosty v Herby/Carlos · match in middle',
        note: 'Frosty paid $300 to Braydon caddie',
        scores: [
          { player: 'Frosty', gross: 86, net: 86, snakes: 22, sixes: 50, ctp: -30, match: 0, stroke: 100 },
          { player: 'Herby', gross: 99, net: 91, snakes: 22, sixes: 30, ctp: 60, match: 0, stroke: -50 },
          { player: 'Carlos', gross: 104, net: 96, snakes: -45, sixes: 28, ctp: -30, match: 0, stroke: -50 },
        ],
      },
      {
        label: 'Sat 8:42AM',
        course: 'Arcadia Bluffs — South',
        match: 'Carlos v Herby/Frosty',
        scores: [
          { player: 'Frosty', gross: 88, net: 88, snakes: 16, sixes: 44, ctp: -30, match: -40, stroke: 100 },
          { player: 'Herby', gross: 107, net: 99, snakes: -32, sixes: 19, ctp: -30, match: 20, stroke: -50 },
          { player: 'Carlos', gross: 99, net: 91, snakes: 16, sixes: 38, ctp: 60, match: 20, stroke: -50 },
        ],
      },
      {
        label: 'Sat 2:10PM',
        course: 'Arcadia Bluffs — Bluffs',
        match: 'Frosty v Herby/Carlos · match in middle',
        scores: [
          { player: 'Frosty', gross: 80, net: 80, snakes: 15, sixes: 51, ctp: 60, match: 0, stroke: 100 },
          { player: 'Herby', gross: 100, net: 92, snakes: 15, sixes: 24, ctp: -30, match: 0, stroke: -50 },
          { player: 'Carlos', gross: 95, net: 87, snakes: -30, sixes: 33, ctp: -30, match: 0, stroke: -50 },
        ],
      },
      {
        label: 'Sun 7:30AM',
        course: 'Arcadia Bluffs — Bluffs',
        match: 'Herby v Carlos/Frosty',
        scores: [
          { player: 'Frosty', gross: 87, net: 87, snakes: 38, sixes: 41, ctp: 60, match: -40, stroke: 0 },
          { player: 'Herby', gross: 103, net: 95, snakes: -19, sixes: 17, ctp: -30, match: 20, stroke: 0 },
          { player: 'Carlos', gross: 94, net: 86, snakes: -19, sixes: 44, ctp: -30, match: 20, stroke: 0 },
        ],
      },
    ],
    highlights: [
      'Larson was the highlight of the trip — never got a drive past 180 yards',
      'Larson lost a ball on hole 18 (legend has it, never been seen since)',
      'Carlos finished dead last despite playing combo tees + 8 strokes',
      'Frosty cleaned up: +$585.50 net for the weekend',
      'Herby owes Frosty $432 in split sixes alone',
      'Brad fronted $865 for car deposit (Herby + Carlos owe $288)',
      'Weight challenge: whoever lost most % skipped paying Bluffs Round 1 caddie',
    ],
  },
  {
    id: '2025_bonus',
    year: 2025,
    annual: 'Bonus Trip',
    name: 'Black Diamond Ranch',
    logo: '/logo_2025_bonus.png',
    location: 'Lecanto, FL',
    dateLabel: '2025',
    champion: 'Carlos',
    championNote: 'won net stroke play despite torn calf',
    asterisk: 'Carlos played with a torn calf · "asterisk season"',
    standings: [
      { player: 'Carlos', total: 0, place: 1, gross: 365, net: 333, asterisk: 'torn calf' },
      { player: 'Frosty', total: 0, place: 2, gross: 424, net: 424 },
      { player: 'Herby', total: 0, place: 3, gross: 476, net: 455 },
    ],
    settlements: [
      { note: 'Various per-round and personal settlements — see notes below' },
    ],
    rules: [
      '$150 overall stroke winner from each loser',
      '$4 / split sixes per point',
      '$50 from each loser net stroke play per round',
      '$3 snakes per round',
      '$30 per loser per CTP',
      'Daily NET stroke winner does not pay dinner',
    ],
    rounds: [
      {
        label: 'Thurs 8:27AM',
        course: 'Ranch',
        note: '"Herby owes me $90"',
        scores: [
          { player: 'Frosty', gross: 79, net: 79 },
          { player: 'Herby', gross: 92, net: 87 },
          { player: 'Carlos', gross: null, net: -5, dnf: 'sat out (calf)' },
        ],
      },
      {
        label: 'Thurs 2:00PM',
        course: 'Highlands / Back Quarry',
        note: 'Me & Herby owe Carlos $?',
        scores: [
          { player: 'Frosty', gross: 89, net: 89 },
          { player: 'Herby', gross: 94, net: 89 },
          { player: 'Carlos', gross: 93, net: 88 },
        ],
      },
      {
        label: 'Fri 8:09AM',
        course: 'Highland / Back Quarry',
        note: 'Herby owes Brad $50 personal · Herby owes Carlos $60 · Frosty owes Carlos $24',
        scores: [
          { player: 'Frosty', gross: 86, net: 86 },
          { player: 'Herby', gross: 95, net: 92 },
          { player: 'Carlos', gross: 88, net: 80 },
        ],
      },
      {
        label: 'Fri 2:27PM',
        course: 'Ranch',
        note: 'Herby owes Carlos $12 · Frosty owes Carlos $12 · Herby owes Frosty $20',
        scores: [
          { player: 'Frosty', gross: 90, net: 90 },
          { player: 'Herby', gross: 94, net: 91 },
          { player: 'Carlos', gross: 93, net: 85 },
        ],
      },
      {
        label: 'Sat 8:09AM',
        course: 'Quarry',
        note: 'Herby owes Frosty $90 personal · Herby owes Frosty $128 sixes · Carlos owes Frosty $84 sixes',
        scores: [
          { player: 'Frosty', gross: 80, net: 80 },
          { player: 'Herby', gross: 101, net: 96 },
          { player: 'Carlos', gross: 91, net: 85 },
        ],
      },
    ],
    highlights: [
      'Carlos played with a torn calf and still won net stroke play',
      'Side action and personal owings tracked per-round (no headline aggregate)',
      'Bonus mini-trip — slotted in between the main 2024 and 2025 events',
    ],
  },
  {
    id: '2024',
    year: 2024,
    annual: '1st Annual',
    name: 'Streamsong + Innisbrook + Waterlefe',
    logo: '/logo_2024.png',
    location: 'Florida',
    dateLabel: '2024',
    champion: 'Frosty',
    championNote: 'overall match play winner · 55 holes won',
    standings: [
      { player: 'Frosty', total: 0, place: 1, gross: 424, net: 0, matchHoles: 55, snakes: 6 },
      { player: 'Carlos', total: 0, place: 2, gross: 481, net: 426, matchHoles: 54, snakes: -3 },
      { player: 'Herby', total: 0, place: 3, gross: 472, net: 452, matchHoles: 44, snakes: -3 },
    ],
    settlements: [
      { note: 'Round-by-round + match-hole settlements — see rules' },
    ],
    rules: [
      '$4 per hole overall match play',
      '$75 overall stroke winner',
      '$50 to match play winner if solo · $15 to each teammate if team wins',
      'Final 2 rounds: $20 per person to most match holes won',
      '$20 per round winner stroke play',
      '$3 snakes per round',
    ],
    rounds: [
      {
        label: 'Fri 8:50AM',
        course: 'Streamsong Red',
        match: 'Aron vs Carlos/Frosty',
        scores: [
          { player: 'Frosty', gross: 84, net: 84, matchHoles: 14, snakes: -24, matchResult: 'Win' },
          { player: 'Herby', gross: 97, net: 93, matchHoles: 4, snakes: -24 },
          { player: 'Carlos', gross: 94, net: 84, matchHoles: 14, snakes: 48, matchResult: 'Win' },
        ],
      },
      {
        label: 'Fri 2:25PM',
        course: 'Streamsong Blue',
        match: 'Carlos vs Aron/Frosty',
        scores: [
          { player: 'Frosty', gross: 79, net: 79, matchHoles: 15, snakes: 15, matchResult: 'Win' },
          { player: 'Herby', gross: 87, net: 83, matchHoles: 15, snakes: -30, matchResult: 'Win' },
          { player: 'Carlos', gross: 98, net: 87, matchHoles: 3, snakes: 15 },
        ],
      },
      {
        label: 'Sat 8:23AM',
        course: 'Streamsong Black',
        match: 'Brad vs Carlos/Aron',
        scores: [
          { player: 'Frosty', gross: 84, net: 84, matchHoles: 7 },
          { player: 'Herby', gross: 99, net: 95, matchHoles: 11, matchResult: 'Win' },
          { player: 'Carlos', gross: 101, net: 91, matchHoles: 11, matchResult: 'Win' },
        ],
      },
      {
        label: 'Sat 3:24PM',
        course: 'WaterLefe',
        match: 'Aron, Carlos, Frosty every 6 holes',
        scores: [
          { player: 'Frosty', gross: 90, net: 90, matchHoles: 7, snakes: -3 },
          { player: 'Herby', gross: 105, net: 101, matchHoles: 7, snakes: 33 },
          { player: 'Carlos', gross: 98, net: 85, matchHoles: 17, snakes: -30 },
        ],
      },
      {
        label: 'Sun 8:04AM',
        course: 'Innisbrook Island',
        match: 'Aron, Carlos, Frosty every 6 holes',
        scores: [
          { player: 'Frosty', gross: 87, net: 87, snakes: 18 },
          { player: 'Herby', gross: 84, net: 80, snakes: 18 },
          { player: 'Carlos', gross: 90, net: 79, snakes: -36 },
        ],
      },
    ],
    highlights: [
      'The original. The trip that started it all.',
      'Frosty narrowly edged out Carlos by 1 match hole (55 vs 54) for overall match play',
      'Carlos shot the lowest net round of the trip — 79 at Innisbrook',
      'Herby played his best round at Innisbrook (84 gross, 80 net) — the only time his ball stayed dry',
    ],
  },
];

// Placeholder year crest — gold + green badge with year prominent
function YearCrestPlaceholder({ year, size = 100 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={`crest-bg-${year}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#1a3a1f" />
          <stop offset="100%" stopColor="#0a1f0f" />
        </linearGradient>
      </defs>
      {/* Shield shape */}
      <path d="M 50 5 L 90 18 L 90 55 Q 90 80 50 95 Q 10 80 10 55 L 10 18 Z"
            fill={`url(#crest-bg-${year})`}
            stroke="#d4a574" strokeWidth="2" />
      {/* Inner border */}
      <path d="M 50 12 L 83 22 L 83 53 Q 83 75 50 88 Q 17 75 17 53 L 17 22 Z"
            fill="none" stroke="#d4a574" strokeWidth="0.6" opacity="0.5" />
      {/* HERBTOWN tiny */}
      <text x="50" y="32" textAnchor="middle" fill="#d4a574" fontSize="6" fontFamily="Georgia, serif" letterSpacing="1">HERBTOWN</text>
      <text x="50" y="40" textAnchor="middle" fill="#d4a574" fontSize="4" fontFamily="Georgia, serif" letterSpacing="2" opacity="0.7">CLASSIC</text>
      {/* Year - big */}
      <text x="50" y="65" textAnchor="middle" fill="#f4ead5" fontSize="20" fontFamily="Georgia, serif" fontWeight="bold">{year}</text>
      {/* Decorative line */}
      <line x1="20" y1="72" x2="80" y2="72" stroke="#d4a574" strokeWidth="0.5" opacity="0.4" />
      <text x="50" y="82" textAnchor="middle" fill="#d4a574" fontSize="4" fontFamily="Georgia, serif" letterSpacing="1.5">ARCHIVED</text>
    </svg>
  );
}

// ============= PAST TRIPS VIEW =============
// ============= FUTURE TRIPS =============
function FutureTripsView({ setView }) {
  const upcoming = TRIPS.filter((t) => t.status === 'upcoming');
  return (
    <div className="fade-in safe-top" style={{ paddingLeft: '18px', paddingRight: '18px', paddingBottom: '100px', maxWidth: '500px', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
        <button
          onClick={() => setView('home')}
          style={{ padding: '8px 14px', background: 'transparent', border: '1px solid rgba(212, 165, 116, 0.4)', borderRadius: '14px', color: '#d4a574', fontSize: '10px', letterSpacing: '0.8px', display: 'flex', alignItems: 'center', gap: '4px' }}
        >
          <ChevronLeft size={12} /> HOME
        </button>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#8fc06e', fontWeight: 700 }}>FUTURE TRIPS</div>
          <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '24px', color: '#f4ead5', lineHeight: 1, marginTop: '2px' }}>
            On the Horizon
          </div>
        </div>
        <div style={{ width: '60px' }} />
      </div>

      {upcoming.length === 0 && (
        <div style={{ textAlign: 'center', opacity: 0.6, fontStyle: 'italic', fontSize: '12px' }}>Nothing booked yet. Get on it, Brad.</div>
      )}

      {upcoming.map((t) => (
        <div key={t.id} style={{ marginBottom: '18px', padding: '16px 14px', background: 'rgba(244, 234, 213, 0.04)', border: '1px solid rgba(107, 158, 78, 0.5)', borderRadius: '14px' }}>
          {t.logo && (
            <img src={t.logo} alt={t.title} style={{ width: '100%', maxWidth: '280px', display: 'block', margin: '0 auto 10px', filter: 'drop-shadow(0 4px 12px rgba(0, 0, 0, 0.5))' }} />
          )}
          <div style={{ textAlign: 'center', marginBottom: '12px' }}>
            <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '26px' }}>{t.name}</div>
            <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginTop: '2px' }}>
              {t.annual.toUpperCase()} · {t.dates.toUpperCase()}
            </div>
            {t.location && <div style={{ fontSize: '10px', opacity: 0.6, marginTop: '2px' }}>{t.location}</div>}
          </div>

          {t.schedule && (
            <div style={{ marginBottom: '12px' }}>
              <div style={{ fontSize: '9px', letterSpacing: '1.2px', color: '#8fc06e', marginBottom: '6px', fontWeight: 700 }}>TENTATIVE SCHEDULE</div>
              {t.schedule.map((d) => (
                <div key={d.day} style={{ display: 'grid', gridTemplateColumns: '82px 1fr', gap: '8px', padding: '6px 0', borderTop: '1px solid rgba(212, 165, 116, 0.15)' }}>
                  <div style={{ fontSize: '10px', letterSpacing: '0.4px', color: '#d4a574', fontWeight: 600 }}>{d.day.toUpperCase()}</div>
                  <div style={{ fontSize: '12px', lineHeight: 1.5 }}>
                    {d.items.map((it) => <div key={it}>{it}</div>)}
                  </div>
                </div>
              ))}
            </div>
          )}

          {t.notes && (
            <div>
              <div style={{ fontSize: '9px', letterSpacing: '1.2px', color: '#8fc06e', marginBottom: '6px', fontWeight: 700 }}>NOTES</div>
              {t.notes.map((n) => (
                <div key={n} style={{ fontSize: '11px', opacity: 0.8, lineHeight: 1.5 }}>· {n}</div>
              ))}
            </div>
          )}
          <div style={{ fontSize: '9px', opacity: 0.5, marginTop: '12px', textAlign: 'center', fontStyle: 'italic' }}>
            Live scorecard opens once tee times are locked in
          </div>
        </div>
      ))}
    </div>
  );
}

function PastTripsView({ setView, switchTrip }) {
  const [expandedId, setExpandedId] = useState(null);

  return (
    <div className="fade-in safe-top" style={{ paddingLeft: '18px', paddingRight: '18px', paddingBottom: '100px', maxWidth: '500px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
        <button
          onClick={() => setView('home')}
          style={{
            padding: '8px 14px',
            background: 'transparent',
            border: '1px solid rgba(212, 165, 116, 0.4)',
            borderRadius: '14px',
            color: '#d4a574',
            fontSize: '10px',
            letterSpacing: '0.8px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          <ChevronLeft size={12} /> HOME
        </button>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ fontSize: '10px', letterSpacing: '1.2px', color: '#c090d0', fontWeight: 700 }}>PAST TRIPS</div>
          <div style={{ fontFamily: '"Fraunces", Georgia, serif', letterSpacing: '-0.3px', fontSize: '24px', color: '#f4ead5', lineHeight: 1, marginTop: '2px' }}>
            The Archives
          </div>
        </div>
        <div style={{ width: '60px' }} />
      </div>

      {/* Full scorecards for trips tracked in the app */}
      <div style={{ marginBottom: '18px' }}>
        <div style={{ fontSize: '9px', letterSpacing: '1.2px', color: '#d4a574', marginBottom: '8px', textAlign: 'center' }}>
          FULL SCORECARDS · TAP TO OPEN
        </div>
        {TRIPS.filter((t) => t.status === 'past').map((t) => (
          <button
            key={t.id}
            onClick={() => switchTrip(t.id)}
            style={{
              width: '100%', marginBottom: '6px', padding: '10px 12px',
              background: 'rgba(244, 234, 213, 0.04)', border: '1px solid rgba(212, 165, 116, 0.3)',
              borderRadius: '14px', color: '#f4ead5', textAlign: 'left',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            }}
          >
            <span>
              <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '15px' }}>{t.name}</span>
              <span style={{ fontSize: '9px', letterSpacing: '0.6px', color: '#d4a574', marginLeft: '8px' }}>{t.annual.toUpperCase()} · {t.dates.toUpperCase()}</span>
            </span>
            <ChevronRight size={16} style={{ opacity: 0.5 }} />
          </button>
        ))}
      </div>

      <div style={{ fontSize: '11px', opacity: 0.6, textAlign: 'center', marginBottom: '20px', fontStyle: 'italic', lineHeight: 1.4 }}>
        Settled history. Locked in time.<br/>Tap a trip to revisit.
      </div>

      {/* Trip cards */}
      {PAST_TRIPS.map((trip) => {
        const expanded = expandedId === trip.id;
        return (
          <div
            key={trip.id}
            style={{
              marginBottom: '14px',
              background: 'rgba(244, 234, 213, 0.04)',
              border: `1px solid ${expanded ? '#c090d0' : 'rgba(192, 144, 208, 0.3)'}`,
              borderRadius: '10px',
              overflow: 'hidden',
              transition: 'border-color 0.2s',
            }}
          >
            {/* Card header — always visible */}
            <button
              onClick={() => setExpandedId(expanded ? null : trip.id)}
              style={{
                width: '100%',
                padding: '14px 12px',
                background: 'transparent',
                border: 'none',
                color: '#f4ead5',
                cursor: 'pointer',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              {/* Logo */}
              <div style={{ flexShrink: 0 }}>
                {trip.logo ? (
                  <img
                    src={trip.logo}
                    alt={`${trip.year} ${trip.name}`}
                    style={{
                      width: '70px',
                      height: '70px',
                      objectFit: 'contain',
                      filter: 'drop-shadow(0 2px 6px rgba(0, 0, 0, 0.4))',
                    }}
                  />
                ) : (
                  <YearCrestPlaceholder year={trip.year} size={70} />
                )}
              </div>
              {/* Info */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '9px', letterSpacing: '0.8px', color: '#c090d0', marginBottom: '2px' }}>
                  {trip.annual}
                </div>
                <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '15px', marginBottom: '2px', lineHeight: 1.2 }}>
                  {trip.name}
                </div>
                <div style={{ fontSize: '10px', opacity: 0.65, marginBottom: '6px' }}>
                  {trip.location} · {trip.dateLabel}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>
                  <Trophy size={11} style={{ color: '#d4a574' }} />
                  <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', color: '#d4a574', fontWeight: 600 }}>{trip.champion}</span>
                  {trip.championAmount != null && (
                    <span style={{ color: '#6b9e4e', fontWeight: 700, marginLeft: '4px' }}>
                      +${trip.championAmount}
                    </span>
                  )}
                  {trip.championNote && (
                    <span style={{ opacity: 0.55, fontSize: '10px', fontStyle: 'italic', marginLeft: '4px' }}>
                      · {trip.championNote}
                    </span>
                  )}
                </div>
              </div>
              <div style={{ flexShrink: 0, color: '#c090d0', fontSize: '10px', letterSpacing: '0.4px' }}>
                {expanded ? '▲' : '▼'}
              </div>
            </button>

            {/* Expanded detail */}
            {expanded && (
              <div style={{ padding: '0 12px 14px', borderTop: '1px solid rgba(192, 144, 208, 0.3)', paddingTop: '14px' }}>
                {/* Hero logo display */}
                {trip.logo && (
                  <div style={{ textAlign: 'center', marginBottom: '14px' }}>
                    <img
                      src={trip.logo}
                      alt={`${trip.year} ${trip.name}`}
                      style={{
                        width: '100%',
                        maxWidth: '260px',
                        display: 'block',
                        margin: '0 auto',
                        filter: 'drop-shadow(0 4px 12px rgba(0, 0, 0, 0.45))',
                      }}
                    />
                  </div>
                )}

                {/* Asterisk note if any */}
                {trip.asterisk && (
                  <div style={{
                    padding: '8px 10px',
                    background: 'rgba(196, 75, 75, 0.1)',
                    border: '1px solid rgba(196, 75, 75, 0.3)',
                    borderRadius: '14px',
                    fontSize: '11px',
                    fontStyle: 'italic',
                    marginBottom: '12px',
                    textAlign: 'center',
                  }}>
                    ⚠ {trip.asterisk}
                  </div>
                )}

                {/* Final standings */}
                <div style={{ marginBottom: '14px' }}>
                  <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '8px', fontWeight: 600 }}>
                    FINAL STANDINGS
                  </div>
                  {trip.standings.map((s) => (
                    <div key={s.player} style={{
                      display: 'grid',
                      gridTemplateColumns: '0.4fr 1fr 0.7fr 0.7fr',
                      gap: '6px',
                      padding: '5px 0',
                      fontSize: '12px',
                      alignItems: 'center',
                      borderBottom: '1px solid rgba(212, 165, 116, 0.1)',
                    }}>
                      <span style={{ color: s.place === 1 ? '#d4a574' : 'rgba(244, 234, 213, 0.5)', fontWeight: 700 }}>
                        {s.place === 1 ? '🏆' : `${s.place}.`}
                      </span>
                      <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>
                        {s.player}
                        {s.asterisk && <span style={{ color: '#c44b4b', fontSize: '9px', marginLeft: '4px' }}>*</span>}
                      </span>
                      <span style={{ textAlign: 'right', fontSize: '10px', opacity: 0.7 }}>
                        gross <span style={{ color: '#d4a574', fontWeight: 600 }}>{s.gross}</span>
                      </span>
                      <span style={{ textAlign: 'right', fontSize: '10px', opacity: 0.7 }}>
                        net <span style={{ color: '#d4a574', fontWeight: 600 }}>{s.net || '—'}</span>
                      </span>
                    </div>
                  ))}
                  {trip.standings[0].total !== 0 && (
                    <div style={{ marginTop: '8px', padding: '8px', background: 'rgba(212, 165, 116, 0.08)', borderRadius: '14px' }}>
                      {trip.standings.map((s) => (
                        <div key={s.player} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', padding: '2px 0' }}>
                          <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{s.player}</span>
                          <span style={{ color: s.total >= 0 ? '#6b9e4e' : '#c44b4b', fontWeight: 700 }}>
                            {s.total >= 0 ? '+' : ''}${s.total}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Settlements */}
                {trip.settlements && trip.settlements.length > 0 && (
                  <div style={{ marginBottom: '14px' }}>
                    <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '6px', fontWeight: 600 }}>
                      SETTLEMENTS
                    </div>
                    {trip.settlements.map((s, i) => (
                      <div key={i} style={{ fontSize: '11px', padding: '3px 0', opacity: 0.85 }}>
                        {s.note ? (
                          <span style={{ fontStyle: 'italic', opacity: 0.75 }}>{s.note}</span>
                        ) : (
                          <>
                            <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{s.from}</span>
                            <span style={{ opacity: 0.5, margin: '0 6px' }}>owes</span>
                            <span style={{ fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{s.to}</span>
                            <span style={{ float: 'right', color: '#d4a574', fontWeight: 600 }}>${s.amount}</span>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Rounds */}
                <div style={{ marginBottom: '14px' }}>
                  <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', marginBottom: '8px', fontWeight: 600 }}>
                    ROUND BY ROUND
                  </div>
                  {trip.rounds.map((r, i) => (
                    <div key={i} style={{
                      marginBottom: '10px',
                      padding: '10px',
                      background: 'rgba(0,0,0,0.2)',
                      border: '1px solid rgba(212, 165, 116, 0.15)',
                      borderRadius: '14px',
                    }}>
                      <div style={{ fontSize: '10px', color: '#d4a574', letterSpacing: '0.4px', marginBottom: '2px' }}>
                        {r.label}
                      </div>
                      <div style={{ fontFamily: 'inherit', letterSpacing: '-0.1px', fontSize: '13px', marginBottom: '4px' }}>
                        {r.course}
                      </div>
                      {r.match && (
                        <div style={{ fontSize: '10px', opacity: 0.7, marginBottom: '6px' }}>
                          {r.match}
                        </div>
                      )}
                      {r.note && (
                        <div style={{ fontSize: '10px', opacity: 0.65, fontStyle: 'italic', color: '#c090d0', marginBottom: '6px' }}>
                          {r.note}
                        </div>
                      )}
                      <div style={{ marginTop: '4px' }}>
                        {r.scores.map((s) => (
                          <div key={s.player} style={{
                            display: 'flex',
                            alignItems: 'center',
                            padding: '3px 0',
                            fontSize: '11px',
                            borderBottom: '1px solid rgba(212, 165, 116, 0.08)',
                          }}>
                            <span style={{ flex: 1, fontFamily: 'inherit', letterSpacing: '-0.1px' }}>{s.player}</span>
                            {s.dnf ? (
                              <span style={{ fontSize: '10px', opacity: 0.55, fontStyle: 'italic' }}>{s.dnf}</span>
                            ) : (
                              <>
                                <span style={{ width: '40px', textAlign: 'right', color: '#d4a574', fontWeight: 600 }}>{s.gross}</span>
                                {s.net != null && s.net !== s.gross && (
                                  <span style={{ width: '40px', textAlign: 'right', fontSize: '10px', opacity: 0.7 }}>
                                    /{s.net}
                                  </span>
                                )}
                                {s.matchResult && (
                                  <span style={{ marginLeft: '6px', fontSize: '9px', color: '#6b9e4e', fontWeight: 700, letterSpacing: '0.4px' }}>
                                    ✓{s.matchResult.toUpperCase()}
                                  </span>
                                )}
                                {s.matchHoles != null && (
                                  <span style={{ marginLeft: '6px', fontSize: '9px', opacity: 0.55 }}>
                                    {s.matchHoles}h
                                  </span>
                                )}
                                {s.snakes != null && (
                                  <span style={{ marginLeft: '6px', fontSize: '9px', color: s.snakes >= 0 ? '#6b9e4e' : '#c44b4b' }}>
                                    🐍{s.snakes >= 0 ? '+' : ''}{s.snakes}
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Rules */}
                {trip.rules && trip.rules.length > 0 && (
                  <details style={{ marginBottom: '14px' }}>
                    <summary style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#d4a574', cursor: 'pointer', padding: '4px 0', fontWeight: 600 }}>
                      THE RULES
                    </summary>
                    <div style={{ paddingTop: '6px' }}>
                      {trip.rules.map((rule, i) => (
                        <div key={i} style={{ fontSize: '10px', padding: '3px 0', opacity: 0.8, paddingLeft: '8px' }}>
                          • {rule}
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {/* Highlights */}
                {trip.highlights && trip.highlights.length > 0 && (
                  <div style={{
                    padding: '10px',
                    background: 'rgba(192, 144, 208, 0.06)',
                    border: '1px solid rgba(192, 144, 208, 0.3)',
                    borderRadius: '14px',
                  }}>
                    <div style={{ fontSize: '10px', letterSpacing: '0.8px', color: '#c090d0', marginBottom: '8px', fontWeight: 700 }}>
                      ⚡ HIGHLIGHTS ⚡
                    </div>
                    {trip.highlights.map((h, i) => (
                      <div key={i} style={{ fontSize: '11px', padding: '4px 0', lineHeight: 1.4 }}>
                        <span style={{ opacity: 0.9 }}>{h}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Footer */}
      <div style={{ marginTop: '24px', textAlign: 'center', fontSize: '10px', opacity: 0.4, fontStyle: 'italic' }}>
        Three years deep · all logged · all settled
      </div>
    </div>
  );
}
