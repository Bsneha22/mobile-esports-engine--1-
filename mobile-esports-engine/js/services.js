import {
  db, doc, collection, addDoc, getDoc, getDocs, query, where,
  onSnapshot, updateDoc, writeBatch, serverTimestamp, setDoc
} from "./firebase.js";

export const PLACEMENT_POINTS = { 1: 15, 2: 12, 3: 10, 4: 8, 5: 6, 6: 4, 7: 2, 8: 1 };

function requireDb() {
  if (!db) throw new Error("Firebase is not configured. Add the web app settings first.");
}

export function subscribeToCollection(name, callback, onError = () => {}) {
  requireDb();
  return onSnapshot(collection(db, name), (snapshot) => {
    callback(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
  }, onError);
}

export function subscribeToLeaderboard(tournamentId, callback, onError = () => {}) {
  requireDb();
  return onSnapshot(doc(db, "leaderboards", tournamentId), (snapshot) => {
    callback(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null);
  }, onError);
}

export async function createTournament({ title, gameTitle, maxTeams, organizerUid, organizerName }) {
  requireDb();
  return addDoc(collection(db, "tournaments"), {
    title: title.trim(),
    gameTitle: gameTitle.trim(),
    maxTeams: Number(maxTeams),
    format: "single_elimination",
    status: "registration_open",
    bracketGenerated: false,
    organizerUid,
    organizerName,
    createdAt: serverTimestamp()
  });
}

export async function closeTournamentRegistration(tournamentId) {
  requireDb();
  await updateDoc(doc(db, "tournaments", tournamentId), { status: "registration_closed" });
}

export async function registerTeam({ teamName, captainName, contactEmail, tournamentId, tournamentName, players, captainUid }) {
  requireDb();
  return addDoc(collection(db, "teams"), {
    teamName: teamName.trim(),
    captainName: captainName.trim(),
    contactEmail: contactEmail.trim(),
    tournamentId,
    tournamentName,
    captainUid,
    players: players.map((player) => ({
      playerId: crypto.randomUUID(),
      inGameName: player.inGameName.trim(),
      role: player.role.trim(),
      kills: 0
    })),
    createdAt: serverTimestamp()
  });
}

function nextPowerOfTwo(number) {
  let value = 1;
  while (value < number) value *= 2;
  return value;
}

function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function matchStateFromSources(match, matchMap) {
  const sourceA = matchMap.get(match.sourceMatchAId);
  const sourceB = matchMap.get(match.sourceMatchBId);
  const aResolved = sourceA && ["completed", "void"].includes(sourceA.status);
  const bResolved = sourceB && ["completed", "void"].includes(sourceB.status);
  const teamAId = sourceA?.winnerTeamId || null;
  const teamBId = sourceB?.winnerTeamId || null;

  match.teamAId = teamAId;
  match.teamBId = teamBId;
  match.teamAName = teamAId ? (sourceA.winnerTeamName || "Team") : null;
  match.teamBName = teamBId ? (sourceB.winnerTeamName || "Team") : null;

  if (aResolved && bResolved) {
    if (teamAId && teamBId) {
      match.status = "scheduled";
      match.winnerTeamId = null;
      match.winnerTeamName = null;
    } else if (teamAId || teamBId) {
      match.status = "completed";
      match.winnerTeamId = teamAId || teamBId;
      match.winnerTeamName = teamAId ? match.teamAName : match.teamBName;
      match.isBye = true;
    } else {
      match.status = "void";
      match.winnerTeamId = null;
      match.winnerTeamName = null;
    }
  } else if (teamAId && teamBId) {
    match.status = "scheduled";
    match.winnerTeamId = null;
    match.winnerTeamName = null;
  } else {
    match.status = "waiting";
    match.winnerTeamId = null;
    match.winnerTeamName = null;
  }
}

export async function generateBracket(tournamentId) {
  requireDb();
  const tournamentRef = doc(db, "tournaments", tournamentId);
  const tournamentSnapshot = await getDoc(tournamentRef);
  if (!tournamentSnapshot.exists()) throw new Error("Tournament not found.");
  const tournament = tournamentSnapshot.data();
  if (tournament.bracketGenerated) throw new Error("A bracket has already been generated for this tournament.");

  const teamSnapshot = await getDocs(query(collection(db, "teams"), where("tournamentId", "==", tournamentId)));
  const teams = teamSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  if (teams.length < 2) throw new Error("Register at least two teams before generating a bracket.");
  if (tournament.maxTeams && teams.length > tournament.maxTeams) throw new Error("The registered team count exceeds the tournament limit.");

  const seededTeams = shuffled(teams);
  const capacity = nextPowerOfTwo(seededTeams.length);
  const rounds = [];
  let matchCount = capacity / 2;
  let roundNumber = 1;
  while (matchCount >= 1) {
    const round = [];
    for (let index = 0; index < matchCount; index += 1) {
      const reference = doc(collection(db, "matches"));
      round.push({
        id: reference.id,
        tournamentId,
        tournamentTitle: tournament.title,
        roundNumber,
        matchNumber: index + 1,
        teamAId: null,
        teamAName: null,
        teamBId: null,
        teamBName: null,
        sourceMatchAId: null,
        sourceMatchBId: null,
        nextMatchId: null,
        nextSlot: null,
        status: "waiting",
        winnerTeamId: null,
        winnerTeamName: null,
        results: null,
        scheduledAt: null,
        createdAt: serverTimestamp()
      });
    }
    rounds.push(round);
    if (matchCount === 1) break;
    matchCount = matchCount / 2;
    roundNumber += 1;
  }

  const firstRound = rounds[0];
  const slots = [...seededTeams, ...Array(capacity - seededTeams.length).fill(null)];
  firstRound.forEach((match, index) => {
    const teamA = slots[index * 2];
    const teamB = slots[index * 2 + 1];
    match.teamAId = teamA?.id || null;
    match.teamAName = teamA?.teamName || null;
    match.teamBId = teamB?.id || null;
    match.teamBName = teamB?.teamName || null;
    if (teamA && teamB) {
      match.status = "scheduled";
    } else if (teamA || teamB) {
      match.status = "completed";
      match.winnerTeamId = (teamA || teamB).id;
      match.winnerTeamName = (teamA || teamB).teamName;
      match.isBye = true;
    } else {
      match.status = "void";
    }
  });

  for (let r = 1; r < rounds.length; r += 1) {
    const previousRound = rounds[r - 1];
    const currentRound = rounds[r];
    currentRound.forEach((match, index) => {
      const sourceA = previousRound[index * 2];
      const sourceB = previousRound[index * 2 + 1];
      match.sourceMatchAId = sourceA.id;
      match.sourceMatchBId = sourceB.id;
      sourceA.nextMatchId = match.id;
      sourceA.nextSlot = "A";
      sourceB.nextMatchId = match.id;
      sourceB.nextSlot = "B";
    });
  }

  const matchMap = new Map(rounds.flat().map((match) => [match.id, match]));
  for (let r = 1; r < rounds.length; r += 1) {
    rounds[r].forEach((match) => matchStateFromSources(match, matchMap));
  }

  const batch = writeBatch(db);
  rounds.flat().forEach((match) => {
    const { id, ...data } = match;
    batch.set(doc(db, "matches", id), data);
  });
  batch.update(tournamentRef, {
    status: "in_progress",
    bracketGenerated: true,
    totalRounds: rounds.length,
    bracketGeneratedAt: serverTimestamp()
  });
  await batch.commit();
  await refreshLeaderboard(tournamentId);
  return rounds.flat();
}

export async function scheduleMatch(matchId, dateTime) {
  requireDb();
  const date = new Date(dateTime);
  if (Number.isNaN(date.getTime())) throw new Error("Choose a valid match date and time.");
  await updateDoc(doc(db, "matches", matchId), { scheduledAt: date, updatedAt: serverTimestamp() });
}

async function addPlayerKillsToRoster(teamId, playerKills) {
  if (!teamId || !playerKills.length) return;
  const teamRef = doc(db, "teams", teamId);
  const teamSnapshot = await getDoc(teamRef);
  if (!teamSnapshot.exists()) return;
  const additions = new Map(playerKills.filter((entry) => entry.playerId).map((entry) => [entry.playerId, Number(entry.kills)]));
  if (!additions.size) return;
  const players = (teamSnapshot.data().players || []).map((player) => ({
    ...player,
    kills: Number(player.kills || 0) + Number(additions.get(player.playerId) || 0)
  }));
  await updateDoc(teamRef, { players, statsUpdatedAt: serverTimestamp() });
}

async function replacePlayerKillsOnRoster(teamId, previousEntries = [], nextEntries = []) {
  if (!teamId) return;
  const previousById = new Map(previousEntries.filter((entry) => entry.playerId).map((entry) => [entry.playerId, Number(entry.kills || 0)]));
  const nextById = new Map(nextEntries.filter((entry) => entry.playerId).map((entry) => [entry.playerId, Number(entry.kills || 0)]));
  const playerIds = new Set([...previousById.keys(), ...nextById.keys()]);
  if (!playerIds.size) return;

  const teamRef = doc(db, "teams", teamId);
  const teamSnapshot = await getDoc(teamRef);
  if (!teamSnapshot.exists()) return;
  const players = (teamSnapshot.data().players || []).map((player) => {
    if (!playerIds.has(player.playerId)) return player;
    const previousKills = previousById.get(player.playerId) || 0;
    const nextKills = nextById.get(player.playerId) || 0;
    return { ...player, kills: Math.max(0, Number(player.kills || 0) - previousKills + nextKills) };
  });
  await updateDoc(teamRef, { players, statsUpdatedAt: serverTimestamp() });
}

export async function submitMatchResult({ matchId, tournamentId, playerKillsA = [], playerKillsB = [], placementA, placementB, manualWinnerId, editExisting = false }) {
  requireDb();
  const matchRef = doc(db, "matches", matchId);
  const matchSnapshot = await getDoc(matchRef);
  if (!matchSnapshot.exists()) throw new Error("Match not found.");
  const match = { id: matchSnapshot.id, ...matchSnapshot.data() };
  if (editExisting) {
    if (match.status !== "completed" || !match.results || match.isBye) throw new Error("Only a completed match with a published result can be edited.");
  } else if (match.status !== "scheduled") {
    throw new Error("Only a scheduled match can receive a result.");
  }
  if (!match.teamAId || !match.teamBId) throw new Error("Both teams must be assigned before submitting a result.");
  const aKills = playerKillsA.reduce((sum, player) => sum + Number(player.kills), 0);
  const bKills = playerKillsB.reduce((sum, player) => sum + Number(player.kills), 0);
  const aPlacement = Number(placementA);
  const bPlacement = Number(placementB);
  const allPlayerKills = [...playerKillsA, ...playerKillsB].map((player) => Number(player.kills));
  if (allPlayerKills.some((value) => !Number.isInteger(value) || value < 0)) throw new Error("Player kills must be whole numbers greater than or equal to zero.");
  if (![aPlacement, bPlacement].every((value) => [1, 2].includes(value)) || aPlacement === bPlacement) throw new Error("Assign first place to one team and second place to the other.");

  const pointsA = aKills + PLACEMENT_POINTS[aPlacement];
  const pointsB = bKills + PLACEMENT_POINTS[bPlacement];
  let winnerTeamId = pointsA > pointsB ? match.teamAId : pointsB > pointsA ? match.teamBId : manualWinnerId;
  if (pointsA === pointsB && ![match.teamAId, match.teamBId].includes(winnerTeamId)) {
    throw new Error("The match is tied on points. Select the winner to advance.");
  }
  const results = {
    [match.teamAId]: { kills: aKills, placement: aPlacement, placementPoints: PLACEMENT_POINTS[aPlacement], points: pointsA, playerKills: playerKillsA },
    [match.teamBId]: { kills: bKills, placement: bPlacement, placementPoints: PLACEMENT_POINTS[bPlacement], points: pointsB, playerKills: playerKillsB }
  };
  const winnerTeamName = winnerTeamId === match.teamAId ? match.teamAName : match.teamBName;
  const snapshot = await getDocs(query(collection(db, "matches"), where("tournamentId", "==", tournamentId)));
  const allMatches = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  const updatedMap = new Map(allMatches.map((item) => [item.id, item]));
  updatedMap.set(matchId, {
    ...match,
    status: "completed",
    results,
    winnerTeamId,
    winnerTeamName,
    completedAt: new Date()
  });

  const laterMatches = allMatches
    .filter((item) => item.roundNumber > match.roundNumber)
    .sort((a, b) => a.roundNumber - b.roundNumber || a.matchNumber - b.matchNumber);
  if (editExisting && laterMatches.some((item) => item.status === "completed" && !item.isBye)) {
    throw new Error("This result cannot be edited because a later-round match is already completed. Edit the later-round results first.");
  }
  laterMatches.forEach((item) => {
    const updated = { ...item };
    matchStateFromSources(updated, updatedMap);
    updatedMap.set(item.id, updated);
  });

  const writeBatchRef = writeBatch(db);
  writeBatchRef.update(matchRef, {
    status: "completed",
    results,
    winnerTeamId,
    winnerTeamName,
    completedAt: serverTimestamp()
  });
  laterMatches.forEach((item) => {
    const updated = updatedMap.get(item.id);
    writeBatchRef.update(doc(db, "matches", item.id), {
      teamAId: updated.teamAId,
      teamAName: updated.teamAName,
      teamBId: updated.teamBId,
      teamBName: updated.teamBName,
      status: updated.status,
      winnerTeamId: updated.winnerTeamId || null,
      winnerTeamName: updated.winnerTeamName || null,
      isBye: Boolean(updated.isBye),
      updatedAt: serverTimestamp()
    });
  });
  await writeBatchRef.commit();
  if (editExisting) {
    await Promise.all([
      replacePlayerKillsOnRoster(match.teamAId, match.results?.[match.teamAId]?.playerKills || [], playerKillsA),
      replacePlayerKillsOnRoster(match.teamBId, match.results?.[match.teamBId]?.playerKills || [], playerKillsB)
    ]);
  } else {
    await Promise.all([
      addPlayerKillsToRoster(match.teamAId, playerKillsA),
      addPlayerKillsToRoster(match.teamBId, playerKillsB)
    ]);
  }
  await refreshLeaderboard(tournamentId);

  const tournamentRef = doc(db, "tournaments", tournamentId);
  const tournamentSnapshot = await getDoc(tournamentRef);
  const totalRounds = tournamentSnapshot.data()?.totalRounds || 1;
  if (match.roundNumber === totalRounds) {
    await updateDoc(tournamentRef, { status: "completed", completedAt: serverTimestamp() });
  }
}

export async function refreshLeaderboard(tournamentId) {
  requireDb();
  const [teamSnapshot, matchSnapshot] = await Promise.all([
    getDocs(query(collection(db, "teams"), where("tournamentId", "==", tournamentId))),
    getDocs(query(collection(db, "matches"), where("tournamentId", "==", tournamentId)))
  ]);
  const standings = new Map();
  teamSnapshot.docs.forEach((item) => {
    const team = item.data();
    standings.set(item.id, {
      teamId: item.id,
      teamName: team.teamName,
      kills: 0,
      points: 0,
      wins: 0,
      matchesPlayed: 0
    });
  });
  matchSnapshot.docs.forEach((item) => {
    const match = item.data();
    if (match.status !== "completed" || !match.results) return;
    Object.entries(match.results).forEach(([teamId, result]) => {
      const row = standings.get(teamId);
      if (!row) return;
      row.kills += Number(result.kills || 0);
      row.points += Number(result.points || 0);
      row.matchesPlayed += 1;
      if (match.winnerTeamId === teamId) row.wins += 1;
    });
  });
  const sorted = [...standings.values()].sort((a, b) =>
    b.points - a.points || b.kills - a.kills || b.wins - a.wins || a.teamName.localeCompare(b.teamName)
  ).map((row, index) => ({ rank: index + 1, ...row }));
  await setDoc(doc(db, "leaderboards", tournamentId), {
    tournamentId,
    standings: sorted,
    lastUpdated: serverTimestamp()
  });
  return sorted;
}
