// ============================================================
// RideFlow — App Logic
// ============================================================

// ---- PERSISTENCE ----
const STORAGE_KEY = 'rideflow_state';

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* ignore */ }
  return null;
}

function defaultState() {
  return {
    xp: 0,
    level: 1,
    totalMinsToday: 0,
    sessionsToday: 0,
    totalMinsAllTime: 0,
    totalSessionsAllTime: 0,
    lastActiveDate: todayStr(),
    exerciseDates: [],       // array of date strings when exercises were completed
    selectedPattern: 'box',
  };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function initState() {
  let s = loadState() || defaultState();
  // Daily reset: if last active date is not today, reset daily counters
  const today = todayStr();
  if (s.lastActiveDate !== today) {
    s.totalMinsToday = 0;
    s.sessionsToday = 0;
    s.connectionsToday = 0;
    s.lastActiveDate = today;
  }
  return s;
}

let state = initState();

// ---- STREAK CALCULATION ----
function calculateStreak() {
  const dates = [...new Set(state.exerciseDates)].sort().reverse();
  if (dates.length === 0) return 0;

  const today = todayStr();
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  // Streak must include today or yesterday
  if (dates[0] !== today && dates[0] !== yesterday) return 0;

  let streak = 1;
  for (let i = 0; i < dates.length - 1; i++) {
    const curr = new Date(dates[i]);
    const prev = new Date(dates[i + 1]);
    const diffDays = (curr - prev) / 86400000;
    if (diffDays === 1) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

function recordExerciseDate() {
  const today = todayStr();
  if (!state.exerciseDates.includes(today)) {
    state.exerciseDates.push(today);
  }
  saveState();
}

// ---- BREATHING PATTERNS ----
const PATTERNS = {
  box:      { name: 'Box',      desc: '4-4-4-4', phases: [4, 4, 4, 4] },
  calm:     { name: 'Calm',     desc: '4-7-8',   phases: [4, 7, 8, 0] },
  energize: { name: 'Energize', desc: '2-1-4-1', phases: [2, 1, 4, 1] },
};

const PHASE_LABELS = ['Breathe in', 'Hold', 'Breathe out', 'Hold'];
const PHASE_CLASSES = ['inhale', 'hold', 'exhale', 'hold'];

function getPhases() {
  const p = PATTERNS[state.selectedPattern] || PATTERNS.box;
  return p.phases.map((dur, i) => ({
    label: PHASE_LABELS[i],
    cls: PHASE_CLASSES[i],
    dur: dur,
  })).filter(ph => ph.dur > 0);
}

function getPatternInfo() {
  const p = PATTERNS[state.selectedPattern] || PATTERNS.box;
  const totalSec = p.phases.reduce((a, b) => a + b, 0) * 4;
  const mins = Math.ceil(totalSec / 60);
  return { name: p.name + ' Breathing', sub: `4 cycles \u00b7 ~${mins} min \u00b7 perfect while waiting` };
}

// ---- AUDIO (Web Audio API) ----
let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function playTone(startFreq, endFreq, duration, volume) {
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(endFreq, ctx.currentTime + duration);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + 0.05);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + duration);
  } catch (e) { /* audio not available */ }
}

function playInhaleTone()  { playTone(220, 440, 0.4, 0.08); }
function playExhaleTone()  { playTone(440, 220, 0.4, 0.08); }
function playHoldTone()    { playTone(330, 330, 0.1, 0.05); }
function playCompleteTone() {
  playTone(330, 440, 0.15, 0.1);
  setTimeout(() => playTone(440, 550, 0.2, 0.1), 180);
}

// ---- HAPTICS ----
function vibrate(pattern) {
  if (navigator.vibrate) {
    navigator.vibrate(pattern);
  }
}

function hapticInhale()  { vibrate(30); }
function hapticExhale()  { vibrate(30); }
function hapticHold()    { vibrate([15, 50, 15]); }
function hapticStep()    { vibrate(20); }

// ---- CONSTANTS ----
const GOAL_MINS = 10;
let breathActive = false;
let breathTimer = null;

// ---- UI UPDATE ----
function updateUI() {
  const streak = calculateStreak();

  // Header — streak with fire
  const streakBadge = document.getElementById('streakBadge');
  if (streak > 0) {
    streakBadge.textContent = streak + ' day' + (streak !== 1 ? 's' : '');
  } else {
    streakBadge.textContent = '';
  }

  // Level pill + XP bar
  const xpForCurrentLevel = state.level * 100;
  const xpForNextLevel = (state.level + 1) * 100;
  const xpInLevel = state.xp - xpForCurrentLevel;
  const xpNeeded = xpForNextLevel - xpForCurrentLevel;
  const xpPct = Math.min(Math.max(xpInLevel / xpNeeded * 100, 0), 100);

  // Update level pill — rebuild to preserve XP bar
  document.getElementById('levelPill').innerHTML =
    `Lvl ${state.level} &middot; <span id="xpNum">${state.xp}</span> XP` +
    `<div class="xp-bar-wrap"><div class="xp-bar-fill" id="xpBarFill" style="width:${xpPct}%"></div></div>`;

  // Progress ring
  const ring = document.getElementById('progressRing');
  const circumference = 314;
  const pct = Math.min(state.totalMinsToday / GOAL_MINS, 1);
  ring.setAttribute('stroke-dashoffset', circumference - (circumference * pct));
  document.getElementById('totalMins').textContent = state.totalMinsToday;
  document.getElementById('sessionsCount').textContent = state.sessionsToday;
  document.getElementById('streakDays').textContent = streak;

  // Goal reached banner
  const goalBanner = document.getElementById('goalBanner');
  const goalText = document.getElementById('goalText');
  if (state.totalMinsToday >= GOAL_MINS) {
    goalBanner.classList.add('visible');
    goalText.textContent = 'Daily goal reached! ' + state.totalMinsToday + '/' + GOAL_MINS + ' zen minutes';
  } else {
    goalBanner.classList.remove('visible');
  }

  // Breathing card info
  const info = getPatternInfo();
  document.getElementById('breathTitle').textContent = info.name;
  document.getElementById('breathSub').textContent = info.sub;

  // Pattern buttons
  document.querySelectorAll('.pattern-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.pattern === state.selectedPattern);
  });
}

// ---- XP ----
function addXP(amount) {
  const prevLevel = state.level;
  state.xp += amount;
  const nextLevel = (state.level + 1) * 100;
  if (state.xp >= nextLevel) {
    state.level++;
  }
  recordExerciseDate();
  saveState();
  updateUI();

  // XP toast
  const toast = document.getElementById('xpToast');
  toast.textContent = `+${amount} XP`;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 1800);

  // Level up celebration
  if (state.level > prevLevel) {
    setTimeout(() => showLevelUp(state.level), 600);
  }
}

// ---- LEVEL UP CELEBRATION ----
function showLevelUp(level) {
  const overlay = document.getElementById('levelupOverlay');
  document.getElementById('levelupIcon').textContent = level >= 10 ? '\u{1F451}' : level >= 5 ? '\u{1F31F}' : '\u2B50';
  document.getElementById('levelupText').textContent = 'Level ' + level + '!';
  overlay.classList.add('active');

  playCompleteTone();
  vibrate([50, 100, 50, 100, 80]);
  spawnParticles();

  setTimeout(() => overlay.classList.remove('active'), 2500);
}

function spawnParticles() {
  const colors = ['#00e676', '#00bcd4', '#ffab40', '#dce4e8'];
  for (let i = 0; i < 20; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    p.style.background = colors[Math.floor(Math.random() * colors.length)];
    p.style.left = (50 + (Math.random() - 0.5) * 20) + '%';
    p.style.top = '50%';
    const angle = Math.random() * Math.PI * 2;
    const dist = 80 + Math.random() * 120;
    p.style.setProperty('--dx', Math.cos(angle) * dist + 'px');
    p.style.setProperty('--dy', Math.sin(angle) * dist + 'px');
    p.style.animationDelay = (Math.random() * 0.3) + 's';
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 1500);
  }
}

// ---- BREATHING ----
function selectPattern(patternKey) {
  if (breathActive) return;
  state.selectedPattern = patternKey;
  saveState();
  updateUI();
}

function toggleBreathing() {
  breathActive ? stopBreathing() : startBreathing();
}

function startBreathing() {
  breathActive = true;
  const btn = document.getElementById('breathBtn');
  btn.textContent = 'Stop';
  btn.classList.add('stop');

  const circle = document.getElementById('breathCircle');
  const phaseText = document.getElementById('phaseText');
  const phaseCount = document.getElementById('phaseCount');
  const dots = document.querySelectorAll('.cycle-dot');

  const phases = getPhases();
  let phaseIdx = 0;
  let cycle = 0;
  const totalCycles = 4;

  function tick() {
    if (!breathActive) return;

    const p = phases[phaseIdx % phases.length];
    // Match CSS transition duration to phase duration
    circle.style.transitionDuration = p.dur + 's, .6s, .6s';
    circle.className = 'breath-circle ' + p.cls;
    phaseText.textContent = p.label;

    // Audio + haptic feedback on phase transition
    if (p.cls === 'inhale') { playInhaleTone(); hapticInhale(); }
    else if (p.cls === 'exhale') { playExhaleTone(); hapticExhale(); }
    else if (p.cls === 'hold') { playHoldTone(); hapticHold(); }

    let sec = p.dur;
    phaseCount.textContent = sec;
    phaseCount.classList.add('visible');

    // Dot tracking
    dots.forEach((d, i) => {
      d.className = 'cycle-dot';
      if (i < cycle) d.classList.add('done');
      if (i === cycle) d.classList.add('active');
    });

    const countDown = setInterval(() => {
      sec--;
      if (!breathActive) { clearInterval(countDown); return; }
      if (sec > 0) {
        phaseCount.textContent = sec;
      } else {
        clearInterval(countDown);
      }
    }, 1000);

    phaseIdx++;
    if (phaseIdx % phases.length === 0) cycle++;

    if (cycle >= totalCycles) {
      breathTimer = setTimeout(() => finishBreathing(), p.dur * 1000);
    } else {
      breathTimer = setTimeout(tick, p.dur * 1000);
    }
  }
  tick();
}

function finishBreathing() {
  breathActive = false;
  clearTimeout(breathTimer);
  const circle = document.getElementById('breathCircle');
  circle.style.transitionDuration = '';
  circle.className = 'breath-circle done';
  document.getElementById('phaseText').textContent = 'Well done';
  document.getElementById('phaseCount').textContent = '';
  document.getElementById('phaseCount').classList.remove('visible');
  document.querySelectorAll('.cycle-dot').forEach(d => { d.className = 'cycle-dot done'; });

  playCompleteTone();
  vibrate([30, 80, 30, 80, 30]);

  const btn = document.getElementById('breathBtn');
  btn.textContent = 'Again';
  btn.classList.remove('stop');

  addXP(15);
  state.totalMinsToday += 1;
  state.totalMinsAllTime += 1;
  state.sessionsToday++;
  state.totalSessionsAllTime++;
  saveState();
  updateUI();

  setTimeout(() => {
    circle.className = 'breath-circle ready';
    document.getElementById('phaseText').textContent = 'Tap to begin';
    btn.textContent = 'Begin';
  }, 3000);
}

function stopBreathing() {
  breathActive = false;
  clearTimeout(breathTimer);
  const circle = document.getElementById('breathCircle');
  circle.style.transitionDuration = '';
  circle.className = 'breath-circle ready';
  document.getElementById('phaseText').textContent = 'Tap to begin';
  document.getElementById('phaseCount').textContent = '';
  document.getElementById('phaseCount').classList.remove('visible');
  document.querySelectorAll('.cycle-dot').forEach(d => d.className = 'cycle-dot');

  const btn = document.getElementById('breathBtn');
  btn.textContent = 'Begin';
  btn.classList.remove('stop');
}

// ---- OVERLAY EXERCISES ----
let overlayTimer = null;
let overlayTimerBarAnim = null;

function showOverlay(icon, steps, xpReward, addMins) {
  const overlay = document.getElementById('overlay');
  const content = document.getElementById('overlayContent');
  overlay.classList.add('active');
  let step = 0;

  function show() {
    if (step >= steps.length) {
      closeOverlay();
      addXP(xpReward);
      if (addMins) {
        state.totalMinsToday += addMins;
        state.totalMinsAllTime += addMins;
        state.sessionsToday++;
        state.totalSessionsAllTime++;
        saveState();
        updateUI();
      }
      return;
    }

    // Fade out, swap content, fade in
    if (step > 0) {
      content.classList.add('fading');
      setTimeout(() => {
        setStepContent(steps[step], icon, step, steps.length);
        content.classList.remove('fading');
        step++;
        overlayTimer = setTimeout(show, (steps[step - 1].dur || 5000) - 300);
      }, 300);
    } else {
      setStepContent(steps[step], icon, step, steps.length);
      step++;
      overlayTimer = setTimeout(show, steps[step - 1].dur || 5000);
    }
  }

  function setStepContent(s, defaultIcon, idx, total) {
    document.getElementById('overlayIcon').textContent = s.icon || defaultIcon;
    document.getElementById('overlayText').textContent = s.text;
    document.getElementById('overlaySub').textContent = s.sub || '';
    document.getElementById('overlayProgress').textContent = `${idx + 1} / ${total}`;

    hapticStep();

    // Timer bar animation
    const dur = s.dur || 5000;
    const fill = document.getElementById('overlayTimerFill');
    if (fill) {
      fill.style.transition = 'none';
      fill.style.width = '100%';
      fill.offsetWidth;
      fill.style.transition = `width ${dur}ms linear`;
      fill.style.width = '0%';
    }
  }

  show();
}

function closeOverlay() {
  document.getElementById('overlay').classList.remove('active');
  clearTimeout(overlayTimer);
  // Reset timer bar
  const fill = document.getElementById('overlayTimerFill');
  if (fill) {
    fill.style.transition = 'none';
    fill.style.width = '100%';
  }
}

function startBodyScan() {
  showOverlay('\u{1F9D8}', [
    { text: 'Close your eyes and take a deep breath', sub: 'Let your shoulders drop', dur: 6000 },
    { text: 'Notice your neck and jaw', sub: 'Release any tension from looking at your phone', dur: 6000, icon: '\u{1F610}' },
    { text: 'Roll your shoulders back', sub: 'Feel the weight lift from hours of riding', dur: 6000, icon: '\u{1F4AB}' },
    { text: 'Relax your hands and wrists', sub: 'Unclench from the handlebars', dur: 6000, icon: '\u270B' },
    { text: 'Take one more deep breath', sub: 'You deserve this moment', dur: 5000, icon: '\u{1F33F}' },
    { text: 'You\'re refreshed', sub: 'Back on the road with less tension', dur: 3000, icon: '\u2728' },
  ], 20, 2);
}

function startGratitude() {
  const prompts = [
    'Think of one delivery today\nthat made someone smile',
    'What\'s one thing you\'re\ngrateful for about riding today?',
    'Remember a moment of\nkindness from this week',
  ];
  const pick = prompts[Math.floor(Math.random() * prompts.length)];
  showOverlay('\u2728', [
    { text: 'Take a quiet breath', sub: 'This will only take 30 seconds', dur: 4000 },
    { text: pick, sub: 'Sit with this feeling', dur: 8000, icon: '\u{1F49B}' },
    { text: 'Carry this warmth\nwith you', sub: '', dur: 3000, icon: '\u2600' },
  ], 10, 0);
}

function startStretch() {
  showOverlay('\u{1F4AA}', [
    { text: 'Neck rolls', sub: 'Slowly roll your head in circles \u2014 30 sec each way', dur: 7000, icon: '\u{1F642}' },
    { text: 'Shoulder shrugs', sub: 'Lift shoulders to ears, hold, release \u2014 10 times', dur: 7000, icon: '\u{1F4AA}' },
    { text: 'Wrist circles', sub: 'Rotate each wrist slowly \u2014 20 sec each', dur: 7000, icon: '\u270B' },
    { text: 'Standing back stretch', sub: 'Hands on lower back, lean gently backward', dur: 7000, icon: '\u{1F9CD}' },
    { text: 'Shake it out!', sub: 'Wiggle your whole body for 10 seconds', dur: 5000, icon: '\u{1F3C3}' },
    { text: 'Feeling loose', sub: 'Your body thanks you', dur: 3000, icon: '\u2728' },
  ], 25, 3);
}

function startMicroMeditation() {
  showOverlay('\u{1F300}', [
    { text: 'Notice 3 things\nyou can see right now', sub: 'Really look at them', dur: 5000, icon: '\u{1F440}' },
    { text: 'Notice 2 things\nyou can hear', sub: 'Traffic, wind, birds...', dur: 5000, icon: '\u{1F442}' },
    { text: 'Notice 1 thing\nyou can feel', sub: 'The air on your skin, the ground beneath you', dur: 5000, icon: '\u270B' },
    { text: 'You\'re present', sub: 'Right here, right now', dur: 3000, icon: '\u{1F300}' },
  ], 5, 0);
}

// ---- CONNECTION MODULE ----
const RIDERS = [
  { name: 'Priya', emoji: '\u{1F6F5}' },
  { name: 'Marco', emoji: '\u{1F6B4}' },
  { name: 'Aisha', emoji: '\u{1F3CD}' },
  { name: 'Jun', emoji: '\u{1F6F4}' },
  { name: 'Sofia', emoji: '\u{1F6B2}' },
  { name: 'Kofi', emoji: '\u{1F3C3}' },
  { name: 'Lena', emoji: '\u{1F6F5}' },
  { name: 'Ravi', emoji: '\u{1F6B4}' },
];

const CONVERSATIONS = [
  {
    topic: "What's keeping you calm today?",
    quickReplies: ['The cool breeze between stops', 'Music in my earbuds', 'Just breathing and being present'],
    reactions: ['That\'s beautiful \u2728', 'Same here, it\'s the little things', 'Love that energy \u{1F64F}'],
    followUp: 'Anyone else notice how waiting can actually be peaceful?',
    followUpReplies: ['Totally \u2014 it\'s forced mindfulness', 'I used to hate it, now I welcome it', 'The app helped me see it differently'],
    closing: 'Thanks for sharing, ride safe everyone \u{1F49A}',
  },
  {
    topic: 'Best moment of your shift so far?',
    quickReplies: ['A customer said thank you with a big smile', 'Cruising through empty streets at sunset', 'Finding a perfect parking spot instantly'],
    reactions: ['That made me smile too \u{1F60A}', 'Those moments are everything', 'Yes! It\'s the small wins \u{1F389}'],
    followUp: 'What do you do to keep your energy up?',
    followUpReplies: ['Quick stretches between rides', 'I hum my favorite song', 'Deep breaths at every red light'],
    closing: 'Great vibes here, stay safe out there \u{1F31F}',
  },
  {
    topic: 'What are you grateful for right now?',
    quickReplies: ['That I can work outdoors', 'My bike is running smooth today', 'This quiet moment between orders'],
    reactions: ['Gratitude is powerful \u{1F4AA}', 'I feel that \u{1F49B}', 'Needed to hear that today'],
    followUp: 'One thing I\'ve learned: the ride is the reward, not just the destination.',
    followUpReplies: ['So true, every ride teaches something', 'I\'m starting to feel that way too', 'That\'s a great perspective \u{1F64F}'],
    closing: 'Grateful for this little moment with you all \u2764\uFE0F',
  },
  {
    topic: 'How\'s your body feeling after riding?',
    quickReplies: ['My shoulders are tight but I\'m stretching', 'Actually pretty good today!', 'Tired legs but happy heart'],
    reactions: ['Stretching is key \u{1F9D8}', 'Love that attitude!', 'Your body is stronger than you think \u{1F4AA}'],
    followUp: 'Anyone have a quick tip for staying loose on the bike?',
    followUpReplies: ['Roll your shoulders at every stop', 'I do wrist circles while waiting', 'Stand up on the pedals every few blocks'],
    closing: 'Take care of yourselves, riders \u{1F49A}',
  },
  {
    topic: 'What\'s one kind thing you saw today?',
    quickReplies: ['Someone held a door open for me', 'A kid waved at me from a window', 'A stranger smiled and said hello'],
    reactions: ['The world needs more of that \u2728', 'That\'s so wholesome \u{1F60A}', 'Kindness is contagious \u{1F49B}'],
    followUp: 'Sometimes the smallest gestures mean the most.',
    followUpReplies: ['Absolutely, they stay with you', 'I try to pass kindness along too', 'It\'s what keeps me going on hard days'],
    closing: 'Keep spreading good energy \u2728 ride safe!',
  },
  {
    topic: 'What helps you stay present between deliveries?',
    quickReplies: ['Noticing the sky and clouds', 'Feeling the wind while I ride', 'Counting my breaths at red lights'],
    reactions: ['Nature is the best reset \u{1F33F}', 'That\'s so mindful \u{1F300}', 'Simple but powerful \u{1F64F}'],
    followUp: 'I think we riders have a unique chance to practice mindfulness on the go.',
    followUpReplies: ['We really do \u2014 the road is our meditation', 'Never thought of it that way', 'RideFlow is helping me see that'],
    closing: 'Stay present, stay safe \u{1F49A} catch you next time!',
  },
];

let connectionActive = false;
let connectionTimers = [];
let connectionRiders = [];
let connectionConvo = null;
let connectionBeat = 0;

function pickRandom(arr, count) {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

function chatTimeStr() {
  const d = new Date();
  return d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0');
}

function scrollChat() {
  const el = document.getElementById('chatMessages');
  el.scrollTop = el.scrollHeight;
}

function addSystemMsg(text) {
  const el = document.getElementById('chatMessages');
  const div = document.createElement('div');
  div.className = 'system-msg';
  div.textContent = text;
  el.appendChild(div);
  scrollChat();
}

function addChatMessage(sender, text, type) {
  const el = document.getElementById('chatMessages');

  // Remove typing indicator if present
  const typing = el.querySelector('.typing-indicator');
  if (typing) typing.remove();

  const msg = document.createElement('div');
  msg.className = 'chat-msg ' + type;

  if (type === 'rider') {
    msg.innerHTML =
      '<div class="avatar">' + sender.emoji + '</div>' +
      '<div class="msg-body">' +
        '<div class="name">' + sender.name + '</div>' +
        '<div class="bubble">' + escapeHtml(text) + '</div>' +
        '<div class="time">' + chatTimeStr() + '</div>' +
      '</div>';
  } else {
    msg.innerHTML =
      '<div class="msg-body">' +
        '<div class="name">You</div>' +
        '<div class="bubble">' + escapeHtml(text) + '</div>' +
        '<div class="time">' + chatTimeStr() + '</div>' +
      '</div>';
  }
  el.appendChild(msg);
  hapticStep();
  scrollChat();
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function showTypingIndicator(rider) {
  const el = document.getElementById('chatMessages');
  // Remove existing typing indicator
  const existing = el.querySelector('.typing-indicator');
  if (existing) existing.remove();

  const div = document.createElement('div');
  div.className = 'typing-indicator';
  div.innerHTML =
    '<span>' + rider.emoji + ' ' + rider.name + ' is typing</span>' +
    '<div class="typing-dots"><span></span><span></span><span></span></div>';
  el.appendChild(div);
  scrollChat();
}

function showQuickReplies(replies) {
  const container = document.getElementById('quickReplies');
  container.innerHTML = '';
  replies.forEach(text => {
    const btn = document.createElement('button');
    btn.className = 'quick-reply-btn';
    btn.textContent = text;
    btn.onclick = () => handleQuickReply(text);
    container.appendChild(btn);
  });
}

function clearQuickReplies() {
  document.getElementById('quickReplies').innerHTML = '';
}

function handleQuickReply(text) {
  if (!connectionActive) return;
  clearQuickReplies();
  addChatMessage(null, text, 'user');
  saveConnectionResponse(text);
  advanceConversation();
}

function handleFreeText() {
  if (!connectionActive) return;
  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  clearQuickReplies();
  addChatMessage(null, text, 'user');
  saveConnectionResponse(text);
  advanceConversation();
}

function saveConnectionResponse(text) {
  if (!state.connectionHistory) state.connectionHistory = [];
  const today = todayStr();
  let todayEntry = state.connectionHistory.find(e => e.date === today);
  if (!todayEntry) {
    todayEntry = { date: today, conversations: [] };
    state.connectionHistory.push(todayEntry);
  }
  let currentConvo = todayEntry.conversations[todayEntry.conversations.length - 1];
  if (!currentConvo) {
    currentConvo = { topic: connectionConvo.topic, responses: [] };
    todayEntry.conversations.push(currentConvo);
  }
  currentConvo.responses.push(text);
  saveState();
}

function connectionDelay(fn, ms) {
  const t = setTimeout(fn, ms);
  connectionTimers.push(t);
  return t;
}

function startConnection() {
  connectionActive = true;
  connectionBeat = 0;
  connectionRiders = pickRandom(RIDERS, 2 + Math.floor(Math.random() * 2)); // 2-3 riders
  connectionConvo = CONVERSATIONS[Math.floor(Math.random() * CONVERSATIONS.length)];

  const panel = document.getElementById('connectionPanel');
  document.getElementById('chatMessages').innerHTML = '';
  clearQuickReplies();
  document.getElementById('chatInput').value = '';
  document.getElementById('connectionRiderCount').textContent = connectionRiders.length + 1;
  panel.classList.add('active');

  // Init connection history entry
  if (!state.connectionHistory) state.connectionHistory = [];
  const today = todayStr();
  let todayEntry = state.connectionHistory.find(e => e.date === today);
  if (!todayEntry) {
    todayEntry = { date: today, conversations: [] };
    state.connectionHistory.push(todayEntry);
  }
  todayEntry.conversations.push({ topic: connectionConvo.topic, responses: [] });
  saveState();

  // Enter key to send
  const input = document.getElementById('chatInput');
  input.onkeydown = (e) => {
    if (e.key === 'Enter') handleFreeText();
  };

  runConversation();
}

function runConversation() {
  const r1 = connectionRiders[0];
  const r2 = connectionRiders[1];

  // Beat 0: System message — riders joining
  const names = connectionRiders.map(r => r.emoji + ' ' + r.name).join(', ');
  addSystemMsg(names + ' are nearby');

  // Beat 1: First rider posts the topic question
  connectionDelay(() => {
    if (!connectionActive) return;
    showTypingIndicator(r1);
    connectionDelay(() => {
      if (!connectionActive) return;
      addChatMessage(r1, connectionConvo.topic, 'rider');
      // Beat 2: Show quick replies
      connectionDelay(() => {
        if (!connectionActive) return;
        showQuickReplies(connectionConvo.quickReplies);
        connectionBeat = 1; // waiting for user response (first)
      }, 500);
    }, 1500);
  }, 1000);
}

function advanceConversation() {
  if (!connectionActive) return;

  if (connectionBeat === 1) {
    // User just replied to the first prompt
    const r2 = connectionRiders[1] || connectionRiders[0];
    const reaction = connectionConvo.reactions[Math.floor(Math.random() * connectionConvo.reactions.length)];

    // Beat 4: Typing indicator then reaction
    connectionDelay(() => {
      if (!connectionActive) return;
      showTypingIndicator(r2);
      connectionDelay(() => {
        if (!connectionActive) return;
        addChatMessage(r2, reaction, 'rider');

        // Beat 5: First rider posts follow-up
        const r1 = connectionRiders[0];
        connectionDelay(() => {
          if (!connectionActive) return;
          showTypingIndicator(r1);
          connectionDelay(() => {
            if (!connectionActive) return;
            addChatMessage(r1, connectionConvo.followUp, 'rider');

            // Beat 6: Show follow-up quick replies
            connectionDelay(() => {
              if (!connectionActive) return;
              showQuickReplies(connectionConvo.followUpReplies);
              connectionBeat = 2; // waiting for user response (second)
            }, 500);
          }, 2000);
        }, 1500);
      }, 2000 + Math.random() * 1000);
    }, 1000);

  } else if (connectionBeat === 2) {
    // User replied to follow-up — wrap up
    const closingRider = connectionRiders[Math.floor(Math.random() * connectionRiders.length)];

    connectionDelay(() => {
      if (!connectionActive) return;
      showTypingIndicator(closingRider);
      connectionDelay(() => {
        if (!connectionActive) return;
        addChatMessage(closingRider, connectionConvo.closing, 'rider');

        connectionDelay(() => {
          if (!connectionActive) return;
          addSystemMsg('Connection complete \u2728');

          connectionDelay(() => {
            finishConnection();
          }, 1500);
        }, 1000);
      }, 2000);
    }, 1000);
  }
}

function finishConnection() {
  connectionActive = false;
  connectionTimers.forEach(t => clearTimeout(t));
  connectionTimers = [];

  document.getElementById('connectionPanel').classList.remove('active');

  addXP(15);
  state.totalMinsToday += 2;
  state.totalMinsAllTime += 2;
  state.sessionsToday++;
  state.totalSessionsAllTime++;
  if (!state.connectionsToday) state.connectionsToday = 0;
  state.connectionsToday++;
  saveState();
  updateUI();
}

function closeConnection() {
  connectionActive = false;
  connectionTimers.forEach(t => clearTimeout(t));
  connectionTimers = [];
  clearQuickReplies();
  document.getElementById('connectionPanel').classList.remove('active');
}

// ---- SIMULATED NEARBY COUNT ----
setInterval(() => {
  const el = document.getElementById('nearbyCount');
  const n = parseInt(el.textContent);
  const delta = Math.random() > 0.5 ? 1 : -1;
  const next = Math.max(1, Math.min(8, n + delta));
  el.textContent = next;
}, 20000);

// ---- PWA INSTALL PROMPT ----
let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const dismissed = localStorage.getItem('rideflow_install_dismissed');
  if (!dismissed) {
    document.getElementById('installBanner').classList.add('visible');
  }
});

function installApp() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.then((result) => {
      deferredInstallPrompt = null;
      document.getElementById('installBanner').classList.remove('visible');
    });
  }
}

function dismissInstall() {
  document.getElementById('installBanner').classList.remove('visible');
  localStorage.setItem('rideflow_install_dismissed', '1');
}

// Hide install banner if already installed
window.addEventListener('appinstalled', () => {
  document.getElementById('installBanner').classList.remove('visible');
  deferredInstallPrompt = null;
});

// ---- SERVICE WORKER REGISTRATION ----
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// ---- INIT ----
updateUI();
