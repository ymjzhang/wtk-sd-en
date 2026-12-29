// Cross-game history: pure record and aggregation logic, no DOM.
// The UI persists the versioned envelope in localStorage and renders
// aggregateHistory output on the home Stats screen. Keeping the math
// here lets tests cover recording, streaks, and tables directly.

export const HISTORY_KEY = "sanguosha.history.v1";
export const HISTORY_VERSION = 1;
export const HISTORY_ROLES = ["Monarch", "Minister", "Turncoat", "Rebel"];

const STAT_FIELDS = ["damageDealt", "damageReceived", "eliminations",
  "hpRecovered", "saves", "attacksPlayed", "attacksLanded",
  "dodgesPlayed", "attacksDodged", "clutchEliminations",
  "firstElimination", "monarchSaves", "negationsForAllies",
  "ownTurns", "finalBlow", "monarchMinisterEliminations"];

function cleanNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function cleanSigned(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

// Jason's scoring rubric. Pure math over one finished game: the
// engine supplies the counters, history supplies the streak length
// including this win. Lines list only what occurred, plus the
// win or loss line and, on a win past a streak of one, the
// streak line. The bonus is (streak minus 1) times 3, so a
// streak of 1 gives 0, 2 gives 3, 3 gives 6. Stored scores in
// old records keep their totals; only new games use this.
export function computeScore(input = {}) {
  const stats = input.stats || {};
  const n = (field) => cleanNumber(stats[field]);
  const won = input.won === true;
  const streak = won ? Math.max(1, cleanNumber(input.streak) || 1) : 0;
  const lines = [];
  const add = (key, label, count, points) => {
    if (points !== 0) lines.push({ key, label, count, points });
  };
  add("result", won ? "Win" : "Loss", 1, won ? 20 : -10);
  if (won && input.role === "Turncoat") {
    add("turncoatWin", "Turncoat win bonus", 1, 10);
  }
  if (won) add("streak", "Winning streak", streak, (streak - 1) * 3);
  const eliminations = n("eliminations");
  add("eliminations", "Eliminations", eliminations, eliminations * 5);
  const clutch = Math.min(n("clutchEliminations"), eliminations);
  add("clutch", "Eliminations at 1 HP", clutch, clutch * 2);
  const first = n("firstElimination") ? 1 : 0;
  add("firstElimination", "First elimination", first, first * 3);
  // Final Blow: game-ending elimination. The Turncoat never
  // earns it; the Turncoat win bonus already covers that role.
  const finalBlow = n("finalBlow") && input.role !== "Turncoat" ? 1 : 0;
  add("finalBlow", "Final blow", finalBlow, finalBlow * 3);
  const allyKills = n("monarchMinisterEliminations");
  add("monarchMinisterEliminations",
    "Monarch/Minister elimination penalty", allyKills, allyKills * -10);
  if (input.eliminated) add("eliminated", "Eliminated", 1, -5);
  const dealt = n("damageDealt");
  add("damageDealt", "Damage dealt", dealt, dealt);
  const lost = n("damageReceived");
  add("hpLost", "HP lost", lost, -lost);
  const recovered = n("hpRecovered");
  add("hpRecovered", "HP recovered", recovered, recovered);
  const monarchSaves = Math.min(n("monarchSaves"), n("saves"));
  const saves = n("saves") - monarchSaves;
  add("saves", "Saves", saves, saves * 2);
  add("monarchSaves", "Monarch saves", monarchSaves, monarchSaves * 4);
  const turnsAlive = Math.min(n("ownTurns"), 10);
  add("turnsAlive", "Turns stayed alive", turnsAlive, turnsAlive);
  const negations = Math.min(n("negationsForAllies"), 10);
  add("negations", "Negations for you or an ally", negations, negations);
  const dodged = Math.min(n("attacksDodged"), 10);
  add("dodges", "Attacks dodged", dodged, dodged);
  const total = lines.reduce((sum, line) => sum + line.points, 0);
  const components = {};
  for (const line of lines) {
    components[line.key] = { count: line.count, points: line.points };
  }
  return { total, streak, lines, components };
}

// Current winning streak length if the next game is won: trailing
// wins in history, plus the win being scored.
export function streakWithWin(gamesInput) {
  const games = parseHistory({ version: HISTORY_VERSION,
    games: Array.isArray(gamesInput) ? gamesInput : [] }).games;
  let streak = 1;
  for (let i = games.length - 1; i >= 0; i--) {
    if (!games[i].won) break;
    streak++;
  }
  return streak;
}

function normalizeScore(record) {
  const raw = record.score;
  if (!raw || typeof raw !== "object") return null;
  const total = cleanSigned(raw.total);
  if (total === null) return null;
  const components = {};
  if (raw.components && typeof raw.components === "object") {
    for (const [key, value] of Object.entries(raw.components)) {
      if (!value || typeof value !== "object") continue;
      const points = cleanSigned(value.points);
      if (points === null) continue;
      components[String(key)] = {
        count: cleanNumber(value.count), points,
      };
    }
  }
  const lines = Array.isArray(raw.lines)
    ? raw.lines.filter((line) => line && typeof line === "object"
        && cleanSigned(line.points) !== null)
      .map((line) => ({
        key: String(line.key || ""),
        label: String(line.label || ""),
        count: cleanNumber(line.count),
        points: cleanSigned(line.points),
      }))
    : Object.entries(components).map(([key, value]) => ({
        key, label: key, count: value.count, points: value.points,
      }));
  return { total, streak: cleanNumber(raw.streak), lines, components };
}

export function humanWon(role, winnerSide) {
  if (winnerSide === "Monarch") {
    return role === "Monarch" || role === "Minister";
  }
  return role === winnerSide;
}

export function normalizeHistoryRecord(record) {
  if (!record || typeof record !== "object") return null;
  const mode = Number(record.mode);
  if (mode !== 5 && mode !== 8) return null;
  if (!HISTORY_ROLES.includes(record.role)) return null;
  const general = String(record.general || "").trim();
  if (!general) return null;
  const stats = {};
  for (const field of STAT_FIELDS) {
    stats[field] = cleanNumber(record.stats && record.stats[field]);
  }
  const turns = Math.max(1, cleanNumber(record.turns) || 1);
  const eliminationTurn = record.eliminationTurn == null
    ? null : Math.max(1, cleanNumber(record.eliminationTurn) || turns);
  return {
    id: String(record.id || ""),
    endedAt: cleanNumber(record.endedAt),
    mode,
    role: record.role,
    general,
    kingdom: String(record.kingdom || ""),
    won: record.won === true,
    turns,
    eliminationTurn,
    takeover: record.takeover === true,
    // Records from before scoring carry no score. They stay valid
    // and simply sit out the points totals and chart.
    score: normalizeScore(record),
    stats,
  };
}

export function parseHistory(raw) {
  const empty = { version: HISTORY_VERSION, games: [] };
  if (!raw) return empty;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || !Array.isArray(parsed.games)) return empty;
    const seen = new Set();
    const games = [];
    for (const item of parsed.games) {
      const record = normalizeHistoryRecord(item);
      if (!record) continue;
      if (record.id && seen.has(record.id)) continue;
      if (record.id) seen.add(record.id);
      games.push(record);
    }
    games.sort((a, b) => a.endedAt - b.endedAt);
    return { version: HISTORY_VERSION, games };
  } catch (e) {
    return empty;
  }
}

// Append once per game id. A re-render, a delayed game-over overlay,
// or Play again can never double-record the same completed game.
export function appendHistoryRecord(history, record) {
  const base = parseHistory(history);
  const clean = normalizeHistoryRecord(record);
  if (!clean) return { history: base, added: false };
  if (clean.id && base.games.some((g) => g.id === clean.id)) {
    return { history: base, added: false };
  }
  base.games.push(clean);
  base.games.sort((a, b) => a.endedAt - b.endedAt);
  return { history: base, added: true };
}

function summarize(games) {
  const wins = games.filter((g) => g.won).length;
  return {
    games: games.length,
    wins,
    losses: games.length - wins,
    winRate: games.length ? wins / games.length : 0,
  };
}

function streaks(games) {
  let bestWin = 0;
  let run = 0;
  for (const game of games) {
    run = game.won ? run + 1 : 0;
    bestWin = Math.max(bestWin, run);
  }
  let current = 0;
  let currentType = null;
  for (let i = games.length - 1; i >= 0; i--) {
    const type = games[i].won ? "W" : "L";
    if (currentType === null) currentType = type;
    if (type !== currentType) break;
    current++;
  }
  return { current, currentType, bestWin };
}

// Rolling win rate over the last 10 games at each point, so the
// trend line shows form over time rather than a flat lifetime rate.
function trendPoints(games) {
  return games.map((game, index) => {
    const windowGames = games.slice(Math.max(0, index - 9), index + 1);
    const wins = windowGames.filter((g) => g.won).length;
    return {
      index: index + 1,
      endedAt: game.endedAt,
      winRate: wins / windowGames.length,
      won: game.won,
    };
  });
}

function generalRows(games) {
  const byGeneral = new Map();
  for (const game of games) {
    let row = byGeneral.get(game.general);
    if (!row) {
      row = {
        general: game.general,
        kingdom: game.kingdom,
        games: 0,
        wins: 0,
        losses: 0,
        winRate: 0,
        roles: {},
        damageDealt: 0,
        damageReceived: 0,
        hpRecovered: 0,
        eliminations: 0,
        saves: 0,
        turnsTotal: 0,
        avgTurns: 0,
        lastPlayedAt: 0,
      };
      byGeneral.set(game.general, row);
    }
    row.games++;
    if (game.won) row.wins++; else row.losses++;
    row.roles[game.role] = (row.roles[game.role] || 0) + 1;
    row.damageDealt += game.stats.damageDealt;
    row.damageReceived += game.stats.damageReceived;
    row.hpRecovered += game.stats.hpRecovered;
    row.eliminations += game.stats.eliminations;
    row.saves += game.stats.saves;
    row.turnsTotal += game.turns;
    row.lastPlayedAt = Math.max(row.lastPlayedAt, game.endedAt);
    if (game.kingdom) row.kingdom = game.kingdom;
  }
  const rows = [...byGeneral.values()];
  for (const row of rows) {
    row.winRate = row.games ? row.wins / row.games : 0;
    row.avgTurns = row.games ? row.turnsTotal / row.games : 0;
  }
  rows.sort((a, b) => b.games - a.games || b.winRate - a.winRate ||
    a.general.localeCompare(b.general));
  return rows;
}

function personalRecords(games) {
  const best = (pick) => {
    let winner = null;
    for (const game of games) {
      const value = pick(game);
      if (!winner || value > winner.value) {
        winner = { value, general: game.general, role: game.role,
          mode: game.mode, endedAt: game.endedAt, won: game.won };
      }
    }
    return winner;
  };
  return {
    mostDamage: best((g) => g.stats.damageDealt),
    mostEliminations: best((g) => g.stats.eliminations),
    longestSurvival: best((g) => g.turns),
    mostSaves: best((g) => g.stats.saves),
  };
}


// Points over time, one series per mode. The x position is the
// game's place in the full scored sequence, so the two lines share
// one timeline. Unscored records from before scoring are excluded.
function scoreSeries(all) {
  const series = { 5: [], 8: [] };
  let cumulative = { 5: 0, 8: 0 };
  let position = 0;
  let unscored = 0;
  for (const game of all) {
    if (!game.score) { unscored++; continue; }
    position++;
    cumulative[game.mode] += game.score.total;
    series[game.mode].push({
      index: position,
      endedAt: game.endedAt,
      points: game.score.total,
      cumulative: cumulative[game.mode],
      won: game.won,
      general: game.general,
      role: game.role,
    });
  }
  return { series, scoredGames: position, unscoredGames: unscored };
}

function summarizeScores(games) {
  const scored = games.filter((g) => g.score);
  const total = scored.reduce((sum, g) => sum + g.score.total, 0);
  let best = null;
  for (const game of scored) {
    if (!best || game.score.total > best.value) {
      best = { value: game.score.total, general: game.general,
        role: game.role, mode: game.mode, endedAt: game.endedAt,
        won: game.won };
    }
  }
  return {
    scoredGames: scored.length,
    unscoredGames: games.length - scored.length,
    total,
    average: scored.length ? total / scored.length : 0,
    best,
  };
}

export function aggregateHistory(gamesInput, mode = "all") {
  const all = parseHistory({ version: HISTORY_VERSION,
    games: Array.isArray(gamesInput) ? gamesInput : [] }).games;
  const wanted = mode === "all" ? null : Number(mode);
  const games = wanted ? all.filter((g) => g.mode === wanted) : all;
  const generals = generalRows(games);
  const qualified = generals.filter((row) => row.games >= 3);
  const bestPool = qualified.length ? qualified : generals;
  const bestGeneral = bestPool.length
    ? [...bestPool].sort((a, b) => b.winRate - a.winRate ||
        b.games - a.games || a.general.localeCompare(b.general))[0]
    : null;
  return {
    mode: wanted || "all",
    summary: summarize(games),
    byMode: {
      5: summarize(all.filter((g) => g.mode === 5)),
      8: summarize(all.filter((g) => g.mode === 8)),
      all: summarize(all),
    },
    roles: HISTORY_ROLES.map((role) => ({
      role,
      ...summarize(games.filter((g) => g.role === role)),
    })),
    generals,
    streaks: streaks(games),
    recent: games.slice(-10).map((g) => ({
      won: g.won, general: g.general, role: g.role, mode: g.mode,
      endedAt: g.endedAt,
    })),
    trend: trendPoints(games),
    records: personalRecords(games),
    highlights: {
      mostPlayed: generals.length ? generals[0] : null,
      bestGeneral,
      bestGeneralMinGames: qualified.length ? 3 : 1,
    },
    takeoverGames: games.filter((g) => g.takeover).length,
    // Points follow the tab for the cards, while the chart always
    // carries both mode lines over the full timeline.
    scoring: summarizeScores(games),
    scoringByMode: {
      5: summarizeScores(all.filter((g) => g.mode === 5)),
      8: summarizeScores(all.filter((g) => g.mode === 8)),
      all: summarizeScores(all),
    },
    scoreChart: scoreSeries(all),
  };
}
