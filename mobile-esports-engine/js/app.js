import { isFirebaseConfigured } from "./firebase.js";
import { watchAuth, registerAccount, loginAccount, logoutAccount, loadUserProfile } from "./auth.js";
import {
  subscribeToCollection, subscribeToLeaderboard, createTournament,
  closeTournamentRegistration, registerTeam, generateBracket, scheduleMatch,
  submitMatchResult, PLACEMENT_POINTS
} from "./services.js";

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

const authScreen = $("#authScreen");
const appShell = $("#appShell");
const viewRoot = $("#viewRoot");
const modalRoot = $("#modalRoot");
const toast = $("#toast");

let currentUser = null;
let userProfile = null;
let activeView = "overview";
let selectedBracketTournament = "";
let selectedLeaderboardTournament = "";
let unsubscribeAuth = null;
let dataSubscriptions = [];
let toastTimer = null;
let cached = { tournaments: [], teams: [], matches: [], leaderboards: [] };

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function toastMessage(message, type = "success") {
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3600);
}

function showAuthMessage(message, type = "error") {
  const element = $("#authMessage");
  element.textContent = message;
  element.className = `inline-message ${type}`;
}

function friendlyError(error) {
  const code = error?.code || "";
  if (code === "auth/invalid-credential") return "Email or password is incorrect.";
  if (code === "auth/email-already-in-use") return "This email already has an account. Please sign in.";
  if (code === "auth/weak-password") return "Choose a password with at least 6 characters.";
  if (code === "auth/invalid-email") return "Enter a valid email address.";
  if (code === "permission-denied" || code === "firestore/permission-denied") return "Firebase blocked this action. Check that the Firestore security rules from the project folder have been published.";
  return error?.message || "Something went wrong. Please try again.";
}

function setAuthMode(mode) {
  const isLogin = mode === "login";
  $("#loginForm").classList.toggle("hidden", !isLogin);
  $("#signupForm").classList.toggle("hidden", isLogin);
  $$("[data-auth-mode]").forEach((button) => button.classList.toggle("active", button.dataset.authMode === mode));
  $("#authTitle").textContent = isLogin ? "Sign in" : "Create your account";
  $("#authDescription").textContent = isLogin ? "Access your tournament workspace." : "Join the arena and manage your team.";
  showAuthMessage("");
}

function updateUserHeader() {
  const displayName = userProfile?.displayName || currentUser?.displayName || "Player";
  const initial = displayName.trim().charAt(0).toUpperCase() || "U";
  const role = (userProfile?.role || "spectator").toUpperCase();
  $("#sidebarName").textContent = displayName;
  $("#sidebarRole").textContent = role;
  $("#sidebarAvatar").textContent = initial;
  $("#topbarUserName").textContent = displayName;
  $("#topbarAvatar").textContent = initial;
}

function stopDataSubscriptions() {
  dataSubscriptions.forEach((unsubscribe) => unsubscribe());
  dataSubscriptions = [];
}

function startDataSubscriptions() {
  stopDataSubscriptions();
  const onDataError = (error) => toastMessage(friendlyError(error), "error");
  dataSubscriptions.push(
    subscribeToCollection("tournaments", (items) => { cached.tournaments = items; renderCurrentView(); }, onDataError),
    subscribeToCollection("teams", (items) => { cached.teams = items; renderCurrentView(); }, onDataError),
    subscribeToCollection("matches", (items) => { cached.matches = items; renderCurrentView(); }, onDataError),
    subscribeToCollection("leaderboards", (items) => { cached.leaderboards = items; renderCurrentView(); }, onDataError)
  );
}

function showApplication(user, profile) {
  currentUser = user;
  userProfile = profile;
  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");
  updateUserHeader();
  startDataSubscriptions();
  renderCurrentView();
}

function showAuthentication() {
  stopDataSubscriptions();
  currentUser = null;
  userProfile = null;
  cached = { tournaments: [], teams: [], matches: [], leaderboards: [] };
  appShell.classList.add("hidden");
  authScreen.classList.remove("hidden");
  setAuthMode("login");
  if (!isFirebaseConfigured) {
    showAuthMessage("Setup required: open js/firebase-config.js and paste your Firebase web app configuration. See README.md.", "error");
  }
}

function isOrganizer() {
  return userProfile?.role === "organizer";
}

function isCaptain() {
  return userProfile?.role === "captain";
}

function getTournament(id) {
  return cached.tournaments.find((item) => item.id === id);
}

function getTeam(id) {
  return cached.teams.find((item) => item.id === id);
}

function getLeaderboard(id) {
  return cached.leaderboards.find((item) => item.id === id);
}

function dateText(value) {
  if (!value) return "Not scheduled";
  const date = typeof value.toDate === "function" ? value.toDate() : value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not scheduled";
  return date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function statusLabel(status = "unknown") {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function pageHeader(eyebrow, title, description, actions = "") {
  return `<div class="page-heading"><div><p class="eyebrow">${escapeHTML(eyebrow)}</p><h1>${escapeHTML(title)}</h1><p class="page-description">${escapeHTML(description)}</p></div><div class="page-actions">${actions}</div></div>`;
}

function statCard(icon, label, value, note) {
  return `<article class="stat-card"><div class="stat-card-top"><span class="stat-icon">${icon}</span><span class="stat-label">${escapeHTML(label)}</span></div><div class="stat-value">${escapeHTML(value)}</div><div class="stat-note">${escapeHTML(note)}</div></article>`;
}

function tournamentOptions(selected = "") {
  const open = cached.tournaments.filter((item) => item.status === "registration_open");
  if (!open.length) return `<option value="">No open tournaments available</option>`;
  return open.map((item) => `<option value="${escapeHTML(item.id)}" ${item.id === selected ? "selected" : ""}>${escapeHTML(item.title)} · ${escapeHTML(item.gameTitle)}</option>`).join("");
}

function renderOverview() {
  const activeTournaments = cached.tournaments.filter((item) => ["registration_open", "registration_closed", "in_progress"].includes(item.status)).length;
  const openMatches = cached.matches.filter((item) => item.status === "scheduled").length;
  const playerCount = cached.teams.reduce((sum, team) => sum + (team.players?.length || 0), 0);
  const activeTourneyList = [...cached.tournaments].sort((a, b) => {
    const da = a.createdAt?.toMillis?.() || 0;
    const db = b.createdAt?.toMillis?.() || 0;
    return db - da;
  }).slice(0, 4);
  const actions = isOrganizer()
    ? `<button class="btn btn-primary" data-action="create-tournament">＋ CREATE TOURNAMENT</button>`
    : isCaptain()
      ? `<button class="btn btn-primary" data-action="register-team">＋ REGISTER A TEAM</button>`
      : `<button class="btn btn-secondary" data-view-jump="leaderboard">VIEW LIVE LEADERBOARD ↗</button>`;
  return `${pageHeader("COMMAND OVERVIEW", "Your arena, at a glance.", "Track tournament activity, team registrations and match-day progress.", actions)}
    <div class="stats-grid">
      ${statCard("◈", "ACTIVE TOURNAMENTS", activeTournaments, `${cached.tournaments.length} total created`)}
      ${statCard("♧", "REGISTERED TEAMS", cached.teams.length, `${playerCount} players on rosters`)}
      ${statCard("⚔", "UPCOMING MATCHES", openMatches, "Ready for match-day results")}
      ${statCard("▤", "LIVE LEADERBOARDS", cached.leaderboards.length, "Standings synced from results")}
    </div>
    <div class="dashboard-grid">
      <section class="panel panel-large"><div class="panel-heading"><div><p class="eyebrow">TOURNAMENT PIPELINE</p><h2>Recent tournaments</h2></div><button class="text-button" data-view-jump="tournaments">VIEW ALL ↗</button></div>
        ${activeTourneyList.length ? `<div class="tournament-list">${activeTourneyList.map(tournamentRow).join("")}</div>` : emptyState("◈", "No tournaments yet", isOrganizer() ? "Create your first tournament to get started." : "Your organizer has not published a tournament yet.")}
      </section>
      <section class="panel"><div class="panel-heading"><div><p class="eyebrow">QUICK ACCESS</p><h2>Operations</h2></div><span class="panel-live"><i></i> LIVE</span></div>
        <div class="quick-links">
          ${isOrganizer() ? `<button data-action="create-tournament"><span class="quick-icon">＋</span><span><b>Launch a tournament</b><small>Set up a new competition</small></span><em>↗</em></button>` : ""}
          ${isCaptain() ? `<button data-action="register-team"><span class="quick-icon">♧</span><span><b>Register your team</b><small>Add a roster to an open event</small></span><em>↗</em></button>` : ""}
          <button data-view-jump="brackets"><span class="quick-icon">⌘</span><span><b>Explore brackets</b><small>Follow the knockout path</small></span><em>↗</em></button>
          <button data-view-jump="leaderboard"><span class="quick-icon">▤</span><span><b>Check standings</b><small>See kills, points and wins</small></span><em>↗</em></button>
        </div>
        <div class="dashboard-tip"><span>✦</span><p><b>Match-day tip</b><br>Submit both teams' kills and placements to calculate match points and advance the bracket.</p></div>
      </section>
    </div>`;
}

function tournamentRow(item) {
  const teamCount = cached.teams.filter((team) => team.tournamentId === item.id).length;
  return `<div class="tournament-row"><div class="game-tile">${gameInitials(item.gameTitle)}</div><div class="tournament-row-main"><b>${escapeHTML(item.title)}</b><small>${escapeHTML(item.gameTitle)} · ${teamCount}/${escapeHTML(item.maxTeams || "—")} teams</small></div><span class="status-badge status-${escapeHTML(item.status)}">${escapeHTML(statusLabel(item.status))}</span></div>`;
}

function gameInitials(game = "ESPORTS") {
  return escapeHTML(game.split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase());
}

function emptyState(icon, title, detail) {
  return `<div class="empty-state"><span>${icon}</span><b>${escapeHTML(title)}</b><p>${escapeHTML(detail)}</p></div>`;
}

function renderTournaments() {
  const action = isOrganizer() ? `<button class="btn btn-primary" data-action="create-tournament">＋ CREATE TOURNAMENT</button>` : "";
  const cards = cached.tournaments.map((item) => {
    const teams = cached.teams.filter((team) => team.tournamentId === item.id);
    const ownTeam = teams.some((team) => team.captainUid === currentUser.uid);
    const registeredFull = item.maxTeams && teams.length >= item.maxTeams;
    let controls = "";
    if (isCaptain() && item.status === "registration_open" && !ownTeam && !registeredFull) controls += `<button class="btn btn-primary btn-small" data-action="register-team" data-tournament-id="${escapeHTML(item.id)}">REGISTER TEAM</button>`;
    if (isOrganizer() && item.organizerUid === currentUser.uid && item.status === "registration_open") controls += `<button class="btn btn-secondary btn-small" data-action="close-registration" data-id="${escapeHTML(item.id)}">CLOSE REGISTRATION</button>`;
    if (isOrganizer() && item.organizerUid === currentUser.uid && item.status === "registration_closed" && !item.bracketGenerated) controls += `<button class="btn btn-primary btn-small" data-action="generate-bracket" data-id="${escapeHTML(item.id)}">GENERATE BRACKET ↗</button>`;
    if (item.bracketGenerated) controls += `<button class="btn btn-secondary btn-small" data-action="open-bracket" data-id="${escapeHTML(item.id)}">VIEW BRACKET</button>`;
    return `<article class="tournament-card"><div class="tournament-card-top"><div class="game-tile game-tile-large">${gameInitials(item.gameTitle)}</div><span class="status-badge status-${escapeHTML(item.status)}">${escapeHTML(statusLabel(item.status))}</span></div><p class="eyebrow">${escapeHTML(item.gameTitle)}</p><h3>${escapeHTML(item.title)}</h3><div class="tournament-meta"><span>♧ ${teams.length} / ${escapeHTML(item.maxTeams || "—")} teams</span><span>⌘ Single elimination</span></div><div class="tournament-card-footer"><span>BY ${escapeHTML(item.organizerName || "ORGANIZER")}</span><div class="card-actions">${controls}</div></div></article>`;
  }).join("");
  return `${pageHeader("EVENT MANAGEMENT", "Tournaments", "Create competitions, manage registration and publish brackets.", action)}
    <div class="section-caption"><span>${cached.tournaments.length} EVENTS FOUND</span><span>SYNCED IN REAL TIME</span></div>
    ${cards ? `<div class="tournament-grid">${cards}</div>` : emptyState("◈", "No tournaments found", isOrganizer() ? "Create a tournament and invite teams to register." : "Check back when an organizer publishes an event.")}`;
}

function renderTeams() {
  const action = isCaptain() ? `<button class="btn btn-primary" data-action="register-team">＋ REGISTER TEAM</button>` : "";
  const cards = cached.teams.map((team) => {
    const tournament = getTournament(team.tournamentId);
    const players = (team.players || []).map((player) => `<span class="player-chip"><i>${escapeHTML((player.inGameName || "P").charAt(0).toUpperCase())}</i>${escapeHTML(player.inGameName)}<small>${escapeHTML(player.role || "PLAYER")} · ${Number(player.kills || 0)} K</small></span>`).join("");
    return `<article class="team-card"><div class="team-card-heading"><div class="team-emblem">${gameInitials(team.teamName)}</div><div><h3>${escapeHTML(team.teamName)}</h3><p>${escapeHTML(tournament?.title || team.tournamentName || "Tournament")}</p></div><span class="team-count">${team.players?.length || 0} PLAYERS</span></div><div class="team-captain"><span>CAPTAIN</span><b>${escapeHTML(team.captainName)}</b></div><div class="player-list">${players || "<span class='muted'>No player roster</span>"}</div></article>`;
  }).join("");
  return `${pageHeader("ROSTER CONTROL", "Teams & players", "Every squad, captain and player roster in your competition network.", action)}
    <div class="section-caption"><span>${cached.teams.length} REGISTERED TEAMS</span><span>${cached.teams.reduce((sum, team) => sum + (team.players?.length || 0), 0)} PLAYER SLOTS</span></div>
    ${cards ? `<div class="team-grid">${cards}</div>` : emptyState("♧", "No registered teams", isCaptain() ? "Join an open tournament by registering your team." : "Teams will appear here after captains register.")}`;
}

function matchCard(match, organizerControls = true) {
  const status = match.status || "waiting";
  const resultA = match.results && match.teamAId ? match.results[match.teamAId] : null;
  const resultB = match.results && match.teamBId ? match.results[match.teamBId] : null;
  const canManage = isOrganizer() && organizerControls && status === "scheduled";
  const canEditResult = isOrganizer() && organizerControls && status === "completed" && Boolean(match.results) && !match.isBye;
  const teamLine = (teamId, name, result) => `<div class="match-team ${match.winnerTeamId === teamId ? "winner" : ""}"><span class="team-dot"></span><b>${escapeHTML(name || (status === "waiting" ? "Awaiting winner" : "BYE"))}</b><span class="match-score">${result ? `${result.points} PTS` : "—"}</span></div>`;
  const controls = canManage
    ? `<button class="btn btn-ghost btn-small" data-action="schedule-match" data-id="${escapeHTML(match.id)}">SCHEDULE</button><button class="btn btn-primary btn-small" data-action="submit-result" data-id="${escapeHTML(match.id)}">ENTER RESULT</button>`
    : canEditResult
      ? `<button class="btn btn-secondary btn-small" data-action="edit-result" data-id="${escapeHTML(match.id)}">EDIT RESULT</button>`
      : "";
  return `<article class="match-card"><div class="match-card-top"><span>ROUND ${escapeHTML(match.roundNumber)} · MATCH ${escapeHTML(match.matchNumber)}</span><span class="status-badge status-${escapeHTML(status)}">${escapeHTML(statusLabel(status))}</span></div><div class="match-teams">${teamLine(match.teamAId, match.teamAName, resultA)}${teamLine(match.teamBId, match.teamBName, resultB)}</div><div class="match-card-bottom"><span>◷ ${escapeHTML(dateText(match.scheduledAt))}</span><div class="card-actions">${controls}</div></div>${match.isBye ? `<div class="bye-note">BYE ADVANCEMENT · ${escapeHTML(match.winnerTeamName || "Team")} advances automatically</div>` : ""}</article>`;
}

function renderBrackets() {
  const tournaments = cached.tournaments.filter((item) => item.bracketGenerated);
  if (!tournaments.length) return `${pageHeader("KNOCKOUT TREE", "Tournament brackets", "Auto-generated single-elimination paths, with automatic BYE advancement.")}${emptyState("⌘", "No brackets published", "An organizer must close registration and generate a bracket first.")}`;
  if (!tournaments.some((item) => item.id === selectedBracketTournament)) selectedBracketTournament = tournaments[0].id;
  const selected = getTournament(selectedBracketTournament);
  const matches = cached.matches.filter((match) => match.tournamentId === selectedBracketTournament).sort((a, b) => a.roundNumber - b.roundNumber || a.matchNumber - b.matchNumber);
  const rounds = [...new Set(matches.map((match) => match.roundNumber))];
  const select = `<select id="bracketTournamentSelect" class="compact-select">${tournaments.map((item) => `<option value="${escapeHTML(item.id)}" ${item.id === selectedBracketTournament ? "selected" : ""}>${escapeHTML(item.title)}</option>`).join("")}</select>`;
  const bracketColumns = rounds.map((round) => {
    const roundMatches = matches.filter((match) => match.roundNumber === round);
    const label = round === rounds.length ? "GRAND FINAL" : round === 1 ? "ROUND 1" : `ROUND ${round}`;
    return `<div class="bracket-round"><div class="bracket-round-title">${label}<span>${roundMatches.length} MATCH${roundMatches.length === 1 ? "" : "ES"}</span></div>${roundMatches.map((match) => matchCard(match)).join("")}</div>`;
  }).join("");
  return `${pageHeader("KNOCKOUT TREE", "Tournament brackets", "Follow each matchup from opening round to the championship.", select)}
    <div class="bracket-summary"><div><span class="eyebrow">SELECTED EVENT</span><b>${escapeHTML(selected?.title || "Tournament")}</b><small>${escapeHTML(selected?.gameTitle || "")} · ${matches.length} bracket matches</small></div><span class="status-badge status-in_progress">${escapeHTML(statusLabel(selected?.status || "in_progress"))}</span></div>
    <div class="bracket-board">${bracketColumns}</div>`;
}

function renderMatches() {
  const matches = [...cached.matches].sort((a, b) => {
    const dateA = a.scheduledAt?.toMillis?.() || 0;
    const dateB = b.scheduledAt?.toMillis?.() || 0;
    return dateA - dateB || a.roundNumber - b.roundNumber;
  });
  const active = matches.filter((match) => ["scheduled", "waiting"].includes(match.status));
  const completed = matches.filter((match) => match.status === "completed");
  return `${pageHeader("MATCH OPERATIONS", "Match center", "Schedule fixtures, enter kills and placements, and advance winners.")}
    <div class="match-overview"><div><span class="eyebrow">READY / WAITING</span><b>${active.length}</b><small>Matches in progress pipeline</small></div><div><span class="eyebrow">RESULTS SUBMITTED</span><b>${completed.length}</b><small>Completed and published</small></div><div><span class="eyebrow">TOTAL FIXTURES</span><b>${matches.length}</b><small>Across all tournaments</small></div></div>
    ${matches.length ? `<div class="match-list">${matches.map((match) => `<div class="match-list-group"><div class="match-list-title"><div><p class="eyebrow">${escapeHTML(match.tournamentTitle || "TOURNAMENT")}</p><h3>Round ${escapeHTML(match.roundNumber)} / Match ${escapeHTML(match.matchNumber)}</h3></div></div>${matchCard(match)}</div>`).join("")}</div>` : emptyState("⚔", "No matches yet", "Generate a tournament bracket to create match fixtures.")}`;
}

function renderLeaderboard() {
  const tournaments = cached.tournaments.filter((item) => item.bracketGenerated || cached.teams.some((team) => team.tournamentId === item.id));
  if (!tournaments.length) return `${pageHeader("LIVE STANDINGS", "Leaderboard", "Points and kill tallies refresh automatically when match results are submitted.")}${emptyState("▤", "No standings available", "Register teams and generate a tournament bracket to begin.")}`;
  if (!tournaments.some((item) => item.id === selectedLeaderboardTournament)) selectedLeaderboardTournament = tournaments[0].id;
  const selected = getTournament(selectedLeaderboardTournament);
  const board = getLeaderboard(selectedLeaderboardTournament);
  const standings = board?.standings || [];
  const select = `<select id="leaderboardTournamentSelect" class="compact-select">${tournaments.map((item) => `<option value="${escapeHTML(item.id)}" ${item.id === selectedLeaderboardTournament ? "selected" : ""}>${escapeHTML(item.title)}</option>`).join("")}</select>`;
  const rows = standings.map((row) => `<tr><td><span class="rank-pill ${row.rank <= 3 ? `rank-${row.rank}` : ""}">${String(row.rank).padStart(2, "0")}</span></td><td><div class="leader-team"><span class="team-emblem team-emblem-small">${gameInitials(row.teamName)}</span><b>${escapeHTML(row.teamName)}</b></div></td><td>${row.matchesPlayed}</td><td>${row.wins}</td><td>${row.kills}</td><td><b class="points-value">${row.points}</b></td></tr>`).join("");
  return `${pageHeader("LIVE STANDINGS", "Leaderboard", "Points and kill tallies refresh automatically when match results are submitted.", select)}
    <div class="leaderboard-banner"><div><span class="eyebrow">CURRENT COMPETITION</span><h2>${escapeHTML(selected?.title || "Tournament")}</h2><p>${escapeHTML(selected?.gameTitle || "")} · ${standings.length} teams on the board</p></div><div class="leaderboard-live"><span class="live-dot"></span> REAL-TIME</div></div>
    <section class="panel leaderboard-panel"><div class="panel-heading"><div><p class="eyebrow">COMPETITIVE RANKINGS</p><h2>Team standings</h2></div><span class="last-updated">UPDATED ${escapeHTML(board?.lastUpdated ? dateText(board.lastUpdated) : "WHEN RESULTS ARRIVE")}</span></div>
      ${rows ? `<div class="table-scroll"><table class="leaderboard-table"><thead><tr><th>RANK</th><th>TEAM</th><th>MATCHES</th><th>WINS</th><th>KILLS</th><th>POINTS</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState("▤", "Waiting for match results", "The leaderboard is ready. It will populate as soon as the first result is submitted.")}
      <div class="scoring-note"><span>✦</span><p><b>Scoring system</b> Match points = kills + placement points. First place earns 15 placement points; second place earns 12. Rankings break ties by kills, then wins.</p></div>
    </section>`;
}

function renderCurrentView() {
  if (!currentUser || !userProfile) return;
  const viewMap = {
    overview: renderOverview,
    tournaments: renderTournaments,
    teams: renderTeams,
    brackets: renderBrackets,
    matches: renderMatches,
    leaderboard: renderLeaderboard
  };
  const titles = { overview: "Overview", tournaments: "Tournaments", teams: "Teams & Players", brackets: "Brackets", matches: "Matches", leaderboard: "Leaderboard" };
  $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === activeView));
  $("#breadcrumb").innerHTML = `${escapeHTML(titles[activeView] || "Overview")} <span>/</span> ${activeView === "overview" ? "Dashboard" : "Management"}`;
  viewRoot.innerHTML = (viewMap[activeView] || renderOverview)();
}

function navigate(view) {
  if (!Object.hasOwn({ overview: 1, tournaments: 1, teams: 1, brackets: 1, matches: 1, leaderboard: 1 }, view)) return;
  activeView = view;
  $("#sidebar").classList.remove("sidebar-open");
  renderCurrentView();
}

function showModal(content) {
  modalRoot.innerHTML = `<div class="modal-backdrop"><section class="modal-card" role="dialog" aria-modal="true">${content}</section></div>`;
  document.body.classList.add("modal-open");
}

function closeModal() {
  modalRoot.innerHTML = "";
  document.body.classList.remove("modal-open");
}

function modalHeader(eyebrow, title, detail) {
  return `<div class="modal-heading"><div><p class="eyebrow">${escapeHTML(eyebrow)}</p><h2>${escapeHTML(title)}</h2><p>${escapeHTML(detail)}</p></div><button class="icon-button modal-close" type="button" data-action="close-modal" aria-label="Close dialog">×</button></div>`;
}

function openCreateTournamentModal() {
  showModal(`${modalHeader("NEW EVENT", "Create a tournament", "Set up the competition before teams start registering.")}
    <form id="createTournamentForm" class="modal-form">
      <label>Tournament name<input name="title" placeholder="e.g. Nightfall Championship" maxlength="80" required></label>
      <div class="form-grid"><label>Game title<input name="gameTitle" placeholder="e.g. BGMI / Free Fire" maxlength="50" required></label><label>Maximum teams<input name="maxTeams" type="number" min="2" max="128" value="8" required></label></div>
      <div class="modal-info"><span>⌘</span><p><b>Single-elimination format</b><br>Teams are randomly seeded when you generate the bracket. BYE advancement is handled automatically for non-power-of-two team counts.</p></div>
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">CANCEL</button><button type="submit" class="btn btn-primary">CREATE EVENT ↗</button></div>
    </form>`);
}

function openRegisterTeamModal(preselectedId = "") {
  const openTournaments = cached.tournaments.filter((item) => item.status === "registration_open");
  if (!openTournaments.length) {
    toastMessage("There are no tournaments open for registration right now.", "error");
    return;
  }
  showModal(`${modalHeader("TEAM ENTRY", "Register your squad", "Add the team captain and player roster to an open tournament.")}
    <form id="registerTeamForm" class="modal-form">
      <label>Select tournament<select name="tournamentId" required>${tournamentOptions(preselectedId)}</select></label>
      <label>Team name<input name="teamName" placeholder="e.g. Shadow Reapers" maxlength="50" required></label>
      <div class="form-grid"><label>Captain name<input name="captainName" value="${escapeHTML(userProfile.displayName || "")}" maxlength="60" required></label><label>Contact email<input name="contactEmail" type="email" value="${escapeHTML(userProfile.email || currentUser.email || "")}" required></label></div>
      <label>Player roster <span class="label-hint">One player per line: In-game name, Role</span><textarea name="players" rows="5" placeholder="ShadowAce, Captain\nNova, Assaulter\nViper, Support\nGhost, Scout" required></textarea></label>
      <p class="form-hint">Enter 1–5 players. Example: <b>ShadowAce, Captain</b></p>
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">CANCEL</button><button type="submit" class="btn btn-primary">SUBMIT REGISTRATION ↗</button></div>
    </form>`);
}

function openScheduleModal(matchId) {
  const match = cached.matches.find((item) => item.id === matchId);
  if (!match) return;
  showModal(`${modalHeader("FIXTURE PLANNER", "Schedule match", `${match.teamAName} vs ${match.teamBName}`)}
    <form id="scheduleMatchForm" class="modal-form">
      <input type="hidden" name="matchId" value="${escapeHTML(matchId)}">
      <label>Match date and time<input type="datetime-local" name="scheduledAt" value="${escapeHTML(toLocalDateTime(match.scheduledAt))}" required></label>
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">CANCEL</button><button type="submit" class="btn btn-primary">SAVE SCHEDULE ↗</button></div>
    </form>`);
}

function toLocalDateTime(value) {
  if (!value) return "";
  const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function playerKillInputs(teamId, side, existingResult = null) {
  const team = getTeam(teamId);
  const players = team?.players || [];
  const previousEntries = existingResult?.playerKills || [];
  const previousById = new Map(previousEntries.filter((entry) => entry.playerId).map((entry) => [entry.playerId, Number(entry.kills || 0)]));
  const previousByName = new Map(previousEntries.map((entry) => [entry.inGameName, Number(entry.kills || 0)]));
  if (!players.length) {
    const existingKills = Number(existingResult?.kills || 0);
    return `<label>Team kills<input name="teamKills${side}" type="number" min="0" step="1" value="${existingKills}" required></label>`;
  }
  return `<div class="player-kill-inputs"><span class="player-kill-heading">PLAYER KILLS</span>${players.map((player, index) => {
    const existingKills = previousById.has(player.playerId) ? previousById.get(player.playerId) : Number(previousByName.get(player.inGameName) || 0);
    return `<label class="player-kill-row"><span><b>${escapeHTML(player.inGameName)}</b><small>${escapeHTML(player.role || "PLAYER")}</small></span><input name="playerKills${side}_${index}" type="number" min="0" step="1" value="${existingKills}" aria-label="Kills by ${escapeHTML(player.inGameName)}" required></label>`;
  }).join("")}</div>`;
}

function collectPlayerKills(values, teamId, side) {
  const team = getTeam(teamId);
  const players = team?.players || [];
  if (!players.length) return [{ playerId: null, inGameName: team?.teamName || "Team", kills: Number(values.get(`teamKills${side}`) || 0) }];
  return players.map((player, index) => ({
    playerId: player.playerId,
    inGameName: player.inGameName,
    kills: Number(values.get(`playerKills${side}_${index}`) || 0)
  }));
}

function openResultModal(matchId, editExisting = false) {
  const match = cached.matches.find((item) => item.id === matchId);
  if (!match) return;
  if (editExisting && (match.status !== "completed" || !match.results || match.isBye)) return;
  if (!editExisting && match.status !== "scheduled") return;

  const previousA = editExisting ? match.results?.[match.teamAId] : null;
  const previousB = editExisting ? match.results?.[match.teamBId] : null;
  const placementA = Number(previousA?.placement || 1);
  const placementB = Number(previousB?.placement || 2);
  const manualWinner = match.winnerTeamId || "";
  const title = editExisting ? "Edit match result" : "Submit match result";
  const eyebrow = editExisting ? "RESULT CORRECTION" : "MATCH DAY";
  const submitLabel = editExisting ? "SAVE CHANGES ↗" : "PUBLISH RESULT ↗";

  showModal(`${modalHeader(eyebrow, title, `${match.teamAName} vs ${match.teamBName}`)}
    <form id="resultForm" class="modal-form">
      <input type="hidden" name="matchId" value="${escapeHTML(match.id)}">
      <input type="hidden" name="tournamentId" value="${escapeHTML(match.tournamentId)}">
      <input type="hidden" name="editExisting" value="${editExisting ? "true" : "false"}">
      <div class="result-entry-grid">
        <div class="result-team-entry"><span class="result-team-label">TEAM A</span><h3>${escapeHTML(match.teamAName)}</h3>${playerKillInputs(match.teamAId, "A", previousA)}<label>Placement<select name="placementA"><option value="1" ${placementA === 1 ? "selected" : ""}>1st place (+15)</option><option value="2" ${placementA === 2 ? "selected" : ""}>2nd place (+12)</option></select></label></div>
        <div class="result-vs">VS</div>
        <div class="result-team-entry"><span class="result-team-label">TEAM B</span><h3>${escapeHTML(match.teamBName)}</h3>${playerKillInputs(match.teamBId, "B", previousB)}<label>Placement<select name="placementB"><option value="2" ${placementB === 2 ? "selected" : ""}>2nd place (+12)</option><option value="1" ${placementB === 1 ? "selected" : ""}>1st place (+15)</option></select></label></div>
      </div>
      <div class="modal-info"><span>✦</span><p><b>How match points work</b><br>Team kills are calculated from the player kill entries. Points = team kills + placement points. If both totals tie, select the winner manually.</p></div>
      <div id="resultTiePicker" class="hidden"><label>Match winner (tie-break)<select name="manualWinnerId"><option value="">Select winner</option><option value="${escapeHTML(match.teamAId)}" ${manualWinner === match.teamAId ? "selected" : ""}>${escapeHTML(match.teamAName)}</option><option value="${escapeHTML(match.teamBId)}" ${manualWinner === match.teamBId ? "selected" : ""}>${escapeHTML(match.teamBName)}</option></select></label></div>
      ${editExisting ? `<p class="form-hint">Editing replaces the previous result. Kills and leaderboard points will be recalculated, not added twice.</p>` : ""}
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">CANCEL</button><button type="submit" class="btn btn-primary">${submitLabel}</button></div>
    </form>`);
  const form = $("#resultForm");
  const updateTiePicker = () => {
    const values = new FormData(form);
    const killsA = collectPlayerKills(values, match.teamAId, "A").reduce((sum, player) => sum + player.kills, 0);
    const killsB = collectPlayerKills(values, match.teamBId, "B").reduce((sum, player) => sum + player.kills, 0);
    const a = killsA + PLACEMENT_POINTS[Number(values.get("placementA"))];
    const b = killsB + PLACEMENT_POINTS[Number(values.get("placementB"))];
    $("#resultTiePicker").classList.toggle("hidden", a !== b);
  };
  form.addEventListener("input", updateTiePicker);
  form.addEventListener("change", updateTiePicker);
  updateTiePicker();
}

async function handleModalSubmit(event) {
  const form = event.target;
  if (!form.matches("form")) return;
  event.preventDefault();
  const submitButton = $("button[type='submit']", form);
  if (submitButton) { submitButton.disabled = true; submitButton.classList.add("loading"); }
  const values = new FormData(form);
  try {
    if (form.id === "createTournamentForm") {
      await createTournament({
        title: values.get("title"), gameTitle: values.get("gameTitle"),
        maxTeams: values.get("maxTeams"), organizerUid: currentUser.uid,
        organizerName: userProfile.displayName || currentUser.displayName || "Organizer"
      });
      closeModal();
      toastMessage("Tournament created. Registration is now open.");
      navigate("tournaments");
    } else if (form.id === "registerTeamForm") {
      const tournament = getTournament(values.get("tournamentId"));
      if (!tournament || tournament.status !== "registration_open") throw new Error("This tournament is no longer accepting teams.");
      const lines = String(values.get("players") || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const players = lines.map((line) => {
        const [inGameName, ...roleParts] = line.split(",");
        return { inGameName: inGameName.trim(), role: roleParts.join(",").trim() || "Player" };
      });
      if (!players.length || players.length > 5 || players.some((player) => !player.inGameName)) throw new Error("Enter between 1 and 5 players, one per line, using: In-game name, Role.");
      const existing = cached.teams.filter((team) => team.tournamentId === tournament.id);
      if (tournament.maxTeams && existing.length >= tournament.maxTeams) throw new Error("This tournament has reached its team limit.");
      if (existing.some((team) => team.captainUid === currentUser.uid)) throw new Error("You have already registered a team in this tournament.");
      await registerTeam({
        teamName: values.get("teamName"), captainName: values.get("captainName"),
        contactEmail: values.get("contactEmail"), tournamentId: tournament.id,
        tournamentName: tournament.title, players, captainUid: currentUser.uid
      });
      closeModal();
      toastMessage("Team registration submitted successfully.");
      navigate("teams");
    } else if (form.id === "scheduleMatchForm") {
      await scheduleMatch(values.get("matchId"), values.get("scheduledAt"));
      closeModal();
      toastMessage("Match schedule saved.");
    } else if (form.id === "resultForm") {
      const match = cached.matches.find((item) => item.id === values.get("matchId"));
      if (!match) throw new Error("Match not found. Refresh the page and try again.");
      const playerKillsA = collectPlayerKills(values, match.teamAId, "A");
      const playerKillsB = collectPlayerKills(values, match.teamBId, "B");
      await submitMatchResult({
        matchId: values.get("matchId"), tournamentId: values.get("tournamentId"),
        playerKillsA, playerKillsB,
        placementA: values.get("placementA"), placementB: values.get("placementB"),
        manualWinnerId: values.get("manualWinnerId"),
        editExisting: values.get("editExisting") === "true"
      });
      const wasEdited = values.get("editExisting") === "true";
      closeModal();
      toastMessage(wasEdited ? "Result updated. Kills, bracket and leaderboard have been recalculated." : "Result published. Bracket and leaderboard have been updated.");
      navigate("matches");
    }
  } catch (error) {
    toastMessage(friendlyError(error), "error");
    if (submitButton) { submitButton.disabled = false; submitButton.classList.remove("loading"); }
  }
}

async function handleAction(button) {
  const action = button.dataset.action;
  const id = button.dataset.id;
  try {
    if (action === "create-tournament") openCreateTournamentModal();
    if (action === "register-team") openRegisterTeamModal(button.dataset.tournamentId || "");
    if (action === "close-modal") closeModal();
    if (action === "close-registration") {
      if (!confirm("Close team registration for this tournament?")) return;
      await closeTournamentRegistration(id);
      toastMessage("Registration closed. You can now generate the bracket.");
    }
    if (action === "generate-bracket") {
      if (!confirm("Generate the single-elimination bracket now? Team seeding will be randomized and cannot be repeated.")) return;
      button.disabled = true;
      await generateBracket(id);
      toastMessage("Bracket generated successfully.");
      selectedBracketTournament = id;
      navigate("brackets");
    }
    if (action === "open-bracket") {
      selectedBracketTournament = id;
      navigate("brackets");
    }
    if (action === "schedule-match") openScheduleModal(id);
    if (action === "submit-result") openResultModal(id, false);
    if (action === "edit-result") openResultModal(id, true);
  } catch (error) {
    toastMessage(friendlyError(error), "error");
    button.disabled = false;
  }
}

// Authentication forms
$$("[data-auth-mode]").forEach((button) => button.addEventListener("click", () => setAuthMode(button.dataset.authMode)));
$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const button = $("button[type='submit']", event.currentTarget);
  button.disabled = true;
  try {
    await loginAccount(values.get("email"), values.get("password"));
  } catch (error) {
    showAuthMessage(friendlyError(error));
    button.disabled = false;
  }
});
$("#signupForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const button = $("button[type='submit']", event.currentTarget);
  button.disabled = true;
  try {
    await registerAccount({
      displayName: values.get("displayName").trim(), email: values.get("email").trim(),
      password: values.get("password"), role: values.get("role")
    });
  } catch (error) {
    showAuthMessage(friendlyError(error));
    button.disabled = false;
  }
});

// Main navigation and delegated controls
$$(".nav-item").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.view)));
$("#signOutButton").addEventListener("click", async () => {
  try { await logoutAccount(); } catch (error) { toastMessage(friendlyError(error), "error"); }
});
$("#menuToggle").addEventListener("click", () => $("#sidebar").classList.toggle("sidebar-open"));
viewRoot.addEventListener("click", (event) => {
  const jump = event.target.closest("[data-view-jump]");
  if (jump) return navigate(jump.dataset.viewJump);
  const action = event.target.closest("[data-action]");
  if (action) handleAction(action);
});
viewRoot.addEventListener("change", (event) => {
  if (event.target.id === "bracketTournamentSelect") {
    selectedBracketTournament = event.target.value;
    renderCurrentView();
  }
  if (event.target.id === "leaderboardTournamentSelect") {
    selectedLeaderboardTournament = event.target.value;
    renderCurrentView();
  }
});
modalRoot.addEventListener("click", (event) => {
  if (event.target.classList.contains("modal-backdrop")) closeModal();
  const action = event.target.closest("[data-action='close-modal']");
  if (action) closeModal();
});
modalRoot.addEventListener("submit", handleModalSubmit);

async function loadProfileAfterSignup(user, attempts = 4) {
  try {
    return await loadUserProfile(user.uid);
  } catch (error) {
    if (attempts <= 0) throw error;
    // A new Auth account can become visible a moment before its Firestore profile write completes.
    await new Promise((resolve) => setTimeout(resolve, 250));
    return loadProfileAfterSignup(user, attempts - 1);
  }
}

if (isFirebaseConfigured) {
  unsubscribeAuth = watchAuth(async (user) => {
    if (!user) return showAuthentication();
    try {
      const profile = await loadProfileAfterSignup(user);
      showApplication(user, profile);
    } catch (error) {
      showAuthentication();
      showAuthMessage(friendlyError(error));
    }
  });
} else {
  showAuthentication();
}

window.addEventListener("beforeunload", () => {
  stopDataSubscriptions();
  if (unsubscribeAuth) unsubscribeAuth();
});
