(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const screens = ['home-screen', 'warmup-screen', 'strength-intro-screen', 'timer-screen', 'complete-screen'];
  const STORAGE_KEY = 'mair-move-completions-v1';
  const OFF_MS = 20_000;
  const ON_MS = 40_000;
  const state = {
    phase: null,
    warmupIndex: 0,
    rounds: 3,
    exerciseIndex: 0,
    roundIndex: 0,
    interval: 'off',
    deadline: 0,
    remainingMs: OFF_MS,
    intervalDuration: OFF_MS,
    paused: false,
    rafId: null,
    lastCueSecond: null,
    audioContext: null,
    completions: loadCompletions()
  };

  function loadCompletions() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
    catch { return {}; }
  }

  function saveCompletions() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.completions)); }
    catch (error) { console.warn('Could not save workout completion state.', error); }
  }

  function showScreen(id) {
    screens.forEach((screenId) => { $('#' + screenId).hidden = screenId !== id; });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function updateHomeChecks() {
    document.querySelectorAll('[data-phase-row]').forEach((row) => {
      const phase = row.dataset.phaseRow;
      row.querySelector('.completion-check').hidden = !state.completions[phase];
    });
  }

  function goHome() {
    stopAnimation();
    state.phase = null;
    state.paused = false;
    showScreen('home-screen');
    updateHomeChecks();
  }

  function unlockAudio() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      if (!state.audioContext) state.audioContext = new AudioContextClass();
      if (state.audioContext.state === 'suspended') state.audioContext.resume();
    } catch (error) { console.warn('Audio cues are unavailable in this browser.', error); }
  }

  function tone(frequency, duration = 0.085, volume = 0.035) {
    const ctx = state.audioContext;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = 'square';
      oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);
      gain.gain.setValueAtTime(volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + duration);
    } catch (error) { console.warn('Could not play audio cue.', error); }
  }

  function cueForSecond(second) {
    if (second === 3 || second === 2 || second === 1) {
      tone(state.interval === 'off' ? 235 : 610, 0.075, 0.027);
    }
  }

  function transitionTone() {
    tone(state.interval === 'off' ? 740 : 300, 0.16, 0.04);
  }

  function startPhase(phase) {
    state.phase = phase;
    if (phase === 'warmup') {
      state.warmupIndex = 0;
      renderWarmup();
      showScreen('warmup-screen');
      return;
    }
    if (phase === 'strength') {
      $('#round-select').value = String(state.rounds);
      updateDuration();
      showScreen('strength-intro-screen');
      return;
    }
    if (phase === 'yoga') {
      unlockAudio();
      state.rounds = 1;
      beginTimedWorkout();
    }
  }

  function renderWarmup() {
    const exercises = WORKOUTS.warmup.exercises;
    const exercise = exercises[state.warmupIndex];
    $('#warmup-count').textContent = `${String(state.warmupIndex + 1).padStart(2, '0')} / ${String(exercises.length).padStart(2, '0')}`;
    $('#warmup-name').textContent = exercise.name;
    $('#warmup-description').textContent = exercise.description;
    $('#warmup-next').innerHTML = state.warmupIndex === exercises.length - 1 ? 'FINISH <span>✓</span>' : 'NEXT EXERCISE <span>→</span>';
    $('#warmup-dots').innerHTML = exercises.map((_, index) => `<span class="progress-dot ${index < state.warmupIndex ? 'is-done' : ''} ${index === state.warmupIndex ? 'is-current' : ''}"></span>`).join('');
    setVisualImage($('#warmup-visual'), exercise.image, exercise.name);
  }

  function finishManualWarmup() {
    state.completions.warmup = true;
    saveCompletions();
    goHome();
  }

  function updateDuration() {
    const rounds = Number($('#round-select').value);
    $('#strength-duration').textContent = `${rounds * 5} MIN`;
  }

  function beginTimedWorkout() {
    state.exerciseIndex = 0;
    state.roundIndex = 0;
    state.interval = 'off';
    state.paused = false;
    state.remainingMs = OFF_MS;
    state.intervalDuration = OFF_MS;
    state.lastCueSecond = null;
    $('#timer-workout-label').textContent = `${WORKOUTS[state.phase].title.toUpperCase()} / INTERVAL`;
    $('#timer-pause').hidden = false;
    $('#paused-actions').hidden = true;
    showScreen('timer-screen');
    renderTimerContent();
    startIntervalClock(OFF_MS);
  }

  function currentExercise() {
    return WORKOUTS[state.phase].exercises[state.exerciseIndex];
  }

  function renderTimerContent() {
    const exercise = currentExercise();
    const totalExercises = WORKOUTS[state.phase].exercises.length;
    $('#timer-round').textContent = state.phase === 'strength'
      ? `ROUND ${String(state.roundIndex + 1).padStart(2, '0')} / ${String(state.rounds).padStart(2, '0')}`
      : 'FLOW / 01';
    $('#timer-exercise-count').textContent = `EXERCISE ${String(state.exerciseIndex + 1).padStart(2, '0')} / ${String(totalExercises).padStart(2, '0')}`;
    $('#timer-exercise-name').textContent = exercise.name;
    $('#timer-state').className = `timer-state state-${state.interval}`;
    $('#timer-state-label').textContent = state.interval === 'off' ? 'GET READY' : 'MOVE';
    $('#timer-phase-hint').textContent = state.interval === 'off' ? 'UP NEXT' : 'ACTIVE';
    $('#timer-total-label').textContent = state.interval === 'off' ? '20 SECOND PREVIEW' : '40 SECOND WORK';
    $('#timer-elapsed-label').textContent = state.interval === 'off' ? 'PREPARE' : 'KEEP GOING';
    setVisualImage($('#timer-visual'), exercise.image, exercise.name);
  }

  function setVisualImage(container, imagePath, alt) {
    container.querySelectorAll('img').forEach((image) => image.remove());
    container.setAttribute('aria-label', imagePath ? `${alt} demonstration` : `Placeholder illustration for ${alt}`);
    if (!imagePath) return;
    const image = document.createElement('img');
    image.src = imagePath;
    image.alt = alt;
    image.className = 'exercise-image';
    image.onerror = () => image.remove();
    container.appendChild(image);
  }

  function startIntervalClock(duration) {
    stopAnimation();
    state.intervalDuration = duration;
    state.remainingMs = duration;
    state.deadline = performance.now() + duration;
    state.lastCueSecond = null;
    state.paused = false;
    tick();
  }

  function stopAnimation() {
    if (state.rafId !== null) cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }

  function tick() {
    if (state.paused || !state.phase || $('#timer-screen').hidden) return;
    const remaining = Math.max(0, state.deadline - performance.now());
    state.remainingMs = remaining;
    const wholeSeconds = Math.ceil(remaining / 1000);
    $('#timer-digits').textContent = formatTime(wholeSeconds);
    $('#timer-progress').style.width = `${Math.max(0, Math.min(1, remaining / state.intervalDuration)) * 100}%`;

    if (wholeSeconds >= 1 && wholeSeconds <= 3 && wholeSeconds !== state.lastCueSecond) {
      cueForSecond(wholeSeconds);
      state.lastCueSecond = wholeSeconds;
    }
    if (remaining <= 0) {
      transitionTone();
      advanceInterval();
      return;
    }
    state.rafId = requestAnimationFrame(tick);
  }

  function formatTime(seconds) {
    const safe = Math.max(0, seconds);
    return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
  }

  function advanceInterval() {
    if (state.interval === 'off') {
      state.interval = 'on';
      renderTimerContent();
      startIntervalClock(ON_MS);
      return;
    }

    const exercises = WORKOUTS[state.phase].exercises;
    if (state.exerciseIndex < exercises.length - 1) {
      state.exerciseIndex += 1;
    } else if (state.phase === 'strength' && state.roundIndex < state.rounds - 1) {
      state.roundIndex += 1;
      state.exerciseIndex = 0;
    } else {
      showCompletion();
      return;
    }
    state.interval = 'off';
    renderTimerContent();
    startIntervalClock(OFF_MS);
  }

  function pauseWorkout() {
    if (state.paused) return;
    state.remainingMs = Math.max(0, state.deadline - performance.now());
    state.paused = true;
    stopAnimation();
    $('#timer-pause').hidden = true;
    $('#paused-actions').hidden = false;
  }

  function resumeWorkout() {
    if (!state.paused) return;
    unlockAudio();
    state.paused = false;
    state.deadline = performance.now() + state.remainingMs;
    $('#timer-pause').hidden = false;
    $('#paused-actions').hidden = true;
    tick();
  }

  function showCompletion() {
    stopAnimation();
    state.paused = false;
    $('#complete-phase').textContent = WORKOUTS[state.phase].title.toUpperCase();
    $('#complete-copy').textContent = state.phase === 'strength'
      ? `You completed ${state.rounds} round${state.rounds === 1 ? '' : 's'} of strength work. Nice effort.`
      : 'You made time to move, breathe, and reset. That counts.';
    showScreen('complete-screen');
  }

  function completeTimedWorkout() {
    if (state.phase) {
      state.completions[state.phase] = true;
      saveCompletions();
    }
    goHome();
  }

  document.querySelectorAll('[data-start-phase]').forEach((button) => {
    button.addEventListener('click', () => startPhase(button.dataset.startPhase));
  });
  document.querySelectorAll('[data-action="home"]').forEach((button) => button.addEventListener('click', goHome));
  $('#warmup-next').addEventListener('click', () => {
    if (state.warmupIndex >= WORKOUTS.warmup.exercises.length - 1) finishManualWarmup();
    else { state.warmupIndex += 1; renderWarmup(); }
  });
  $('#round-select').addEventListener('change', () => { state.rounds = Number($('#round-select').value); updateDuration(); });
  $('#strength-start').addEventListener('click', () => {
    state.rounds = Number($('#round-select').value);
    unlockAudio();
    beginTimedWorkout();
  });
  $('#timer-pause').addEventListener('click', pauseWorkout);
  $('#timer-resume').addEventListener('click', resumeWorkout);
  $('#timer-exit').addEventListener('click', goHome);
  $('#complete-exit').addEventListener('click', completeTimedWorkout);

  updateHomeChecks();
  updateDuration();
  showScreen('home-screen');
})();
