// app.js — all site logic: navigation, flashcards, quiz, localStorage persistence.
// Relies on the global ELEMENTS array defined in data.js (loaded before this file).

(function () {
  "use strict";

  /* ============================================================
     Storage layer
     ============================================================ */

  const STATS_KEY = "chemStats";
  const HISTORY_KEY = "chemHistory";

  function loadStats() {
    try {
      return JSON.parse(localStorage.getItem(STATS_KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  function saveStats(stats) {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  }

  function loadHistory() {
    try {
      return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
    } catch (e) {
      return [];
    }
  }

  function saveHistory(history) {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  }

  function emptyFieldStat() {
    return { correct: 0, wrong: 0 };
  }

  function statFor(stats, elementName) {
    if (!stats[elementName]) {
      stats[elementName] = {
        learnKnow: 0,
        learnDontKnow: 0,
        testCorrect: 0,
        testIncorrect: 0,
        // Per-field breakdown (name / symbol / pronunciation) so the test
        // can favour whichever aspect of an element trips the learner up.
        fields: {
          name: emptyFieldStat(),
          symbol: emptyFieldStat(),
          pronunciation: emptyFieldStat(),
        },
      };
    } else if (!stats[elementName].fields) {
      // Migration: stats saved before per-field tracking existed.
      stats[elementName].fields = {
        name: emptyFieldStat(),
        symbol: emptyFieldStat(),
        pronunciation: emptyFieldStat(),
      };
    }
    return stats[elementName];
  }

  // fields: array of field names ("name" | "symbol" | "pronunciation") that
  // this answer was about — a learn card shows two of them on its back.
  function recordLearn(elementName, knew, fields) {
    const stats = loadStats();
    const s = statFor(stats, elementName);
    if (knew) s.learnKnow++;
    else s.learnDontKnow++;
    fields.forEach((field) => {
      const f = s.fields[field];
      if (knew) f.correct++;
      else f.wrong++;
    });
    saveStats(stats);
  }

  function recordTest(elementName, correct, field) {
    const stats = loadStats();
    const s = statFor(stats, elementName);
    if (correct) s.testCorrect++;
    else s.testIncorrect++;
    const f = s.fields[field];
    if (correct) f.correct++;
    else f.wrong++;
    saveStats(stats);
  }

  // Total wrong answers (learn + test) recorded for one element.
  function elementWrongCount(stats, elementName) {
    const s = stats[elementName];
    if (!s) return 0;
    return s.learnDontKnow + s.testIncorrect;
  }

  // Wrong count for one specific field (name/symbol/pronunciation) of one element.
  function fieldWrongCount(stats, elementName, field) {
    const s = stats[elementName];
    if (!s || !s.fields || !s.fields[field]) return 0;
    return s.fields[field].wrong;
  }

  // Which field trips this element up the most, if any mistakes exist yet.
  function weakestField(stats, elementName) {
    const s = stats[elementName];
    if (!s || !s.fields) return null;
    let best = null;
    Object.keys(s.fields).forEach((field) => {
      const wrong = s.fields[field].wrong;
      if (wrong > 0 && (!best || wrong > best.wrong)) {
        best = { field, wrong };
      }
    });
    return best ? best.field : null;
  }

  function recordSession(mode, score, total) {
    const history = loadHistory();
    history.push({
      date: new Date().toISOString(),
      mode: mode,
      score: score,
      total: total,
    });
    saveHistory(history);
  }

  function resetProgress() {
    localStorage.removeItem(STATS_KEY);
    localStorage.removeItem(HISTORY_KEY);
  }

  /* ============================================================
     Small helpers
     ============================================================ */

  function shuffle(array) {
    const arr = array.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function pickRandom(array, count, exclude) {
    const pool = array.filter((item) => !exclude.includes(item));
    return shuffle(pool).slice(0, count);
  }

  // Picks one item from `items`, with items weighted by weightFn(item).
  // A weight of 1 is the baseline ("never seen wrong"); higher weight = more likely.
  function weightedPick(items, weightFn) {
    const weights = items.map((item) => Math.max(weightFn(item), 0.0001));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }

  // Draws `count` items with replacement (repeats allowed), weighted the
  // same way, but never the same item twice in a row when there's a choice.
  function weightedSample(items, weightFn, count) {
    const result = [];
    for (let i = 0; i < count; i++) {
      let pick = weightedPick(items, weightFn);
      if (items.length > 1 && result.length > 0 && pick === result[result.length - 1]) {
        pick = weightedPick(items, weightFn);
      }
      result.push(pick);
    }
    return result;
  }

  function normalizeAnswer(str) {
    return String(str)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/ё/g, "е");
  }

  function fieldValue(element, field) {
    return element[field];
  }

  const FIELD_LABELS = {
    name: "название",
    symbol: "символ",
    pronunciation: "произношение",
  };

  /* ============================================================
     Navigation
     ============================================================ */

  const views = {
    home: document.getElementById("view-home"),
    learn: document.getElementById("view-learn"),
    test: document.getElementById("view-test"),
  };

  const navButtons = document.querySelectorAll("nav.tabs button");

  function showView(name) {
    Object.keys(views).forEach((key) => {
      views[key].classList.toggle("hidden", key !== name);
    });
    navButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === name);
    });
    if (name === "home") renderHome();
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }

  document.querySelectorAll("[data-view]").forEach((el) => {
    el.addEventListener("click", () => showView(el.dataset.view));
  });

  /* ============================================================
     Home dashboard
     ============================================================ */

  function renderHome() {
    const stats = loadStats();
    let correct = 0;
    let total = 0;
    const weakness = [];

    ELEMENTS.forEach((el) => {
      const s = stats[el.name];
      if (!s) return;
      const elCorrect = s.learnKnow + s.testCorrect;
      const elWrong = elementWrongCount(stats, el.name);
      correct += elCorrect;
      total += elCorrect + elWrong;
      if (elWrong > 0) {
        weakness.push({
          name: el.name,
          symbol: el.symbol,
          wrong: elWrong,
          weakField: weakestField(stats, el.name),
        });
      }
    });

    const accuracyEl = document.getElementById("home-accuracy");
    const totalEl = document.getElementById("home-total");
    if (total === 0) {
      accuracyEl.textContent = "—";
    } else {
      accuracyEl.textContent = Math.round((correct / total) * 100) + "%";
    }
    totalEl.textContent = String(total);

    weakness.sort((a, b) => b.wrong - a.wrong);
    const top = weakness.slice(0, 5);

    const list = document.getElementById("weak-list");
    const empty = document.getElementById("weak-empty");
    list.innerHTML = "";
    if (top.length === 0) {
      empty.classList.remove("hidden");
    } else {
      empty.classList.add("hidden");
      top.forEach((item) => {
        const li = document.createElement("li");
        const weakNote = item.weakField
          ? ` · хуже всего: ${FIELD_LABELS[item.weakField]}`
          : "";
        li.innerHTML =
          `<span>${item.name} (${item.symbol})${weakNote}</span>` +
          `<span class="badge">ошибок: ${item.wrong}</span>`;
        list.appendChild(li);
      });
    }
  }

  document.getElementById("reset-progress").addEventListener("click", () => {
    if (confirm("Точно сбросить весь прогресс? Это действие нельзя отменить.")) {
      resetProgress();
      renderHome();
    }
  });

  /* ============================================================
     Learn mode (flashcards)
     ============================================================ */

  const learnSetup = document.getElementById("learn-setup");
  const learnSession = document.getElementById("learn-session");
  const learnFinished = document.getElementById("learn-finished");

  let learnState = null; // { submode, order, index, flipped }

  const LEARN_CONFIG = {
    symbol: { frontField: "symbol", backMain: "name", backSub: "pronunciation" },
    name: { frontField: "name", backMain: "symbol", backSub: "pronunciation" },
    pronunciation: { frontField: "pronunciation", backMain: "name", backSub: "symbol" },
  };

  document.querySelectorAll(".mode-card").forEach((btn) => {
    btn.addEventListener("click", () => startLearnSession(btn.dataset.submode));
  });

  function startLearnSession(submode) {
    learnState = {
      submode: submode,
      order: shuffle(ELEMENTS),
      index: 0,
      flipped: false,
      knowCount: 0,
      dontKnowCount: 0,
    };
    learnSetup.classList.add("hidden");
    learnFinished.classList.add("hidden");
    learnSession.classList.remove("hidden");
    renderLearnCard();
  }

  function renderLearnCard() {
    const { order, index, submode } = learnState;
    const total = order.length;
    const el = order[index];
    const config = LEARN_CONFIG[submode];

    document.getElementById("learn-progress-label").textContent = `${index + 1} / ${total}`;
    document.getElementById("learn-progress-fill").style.width = `${((index) / total) * 100}%`;

    document.getElementById("card-front-text").textContent = fieldValue(el, config.frontField);
    document.getElementById("card-back-main").textContent = fieldValue(el, config.backMain);
    document.getElementById("card-back-sub").textContent = fieldValue(el, config.backSub);

    const card = document.getElementById("flashcard");
    card.classList.remove("flipped");
    learnState.flipped = false;
  }

  document.getElementById("flashcard").addEventListener("click", () => {
    const card = document.getElementById("flashcard");
    learnState.flipped = !learnState.flipped;
    card.classList.toggle("flipped", learnState.flipped);
  });

  function advanceLearn(knew) {
    const el = learnState.order[learnState.index];
    const config = LEARN_CONFIG[learnState.submode];
    recordLearn(el.name, knew, [config.backMain, config.backSub]);
    if (knew) learnState.knowCount++;
    else learnState.dontKnowCount++;

    learnState.index++;
    if (learnState.index >= learnState.order.length) {
      finishLearnSession();
    } else {
      renderLearnCard();
    }
  }

  document.getElementById("btn-know").addEventListener("click", () => advanceLearn(true));
  document.getElementById("btn-dont-know").addEventListener("click", () => advanceLearn(false));

  function finishLearnSession() {
    learnSession.classList.add("hidden");
    learnFinished.classList.remove("hidden");
    document.getElementById("learn-finished-summary").textContent =
      `Знаю: ${learnState.knowCount} · Не знаю: ${learnState.dontKnowCount} из ${learnState.order.length}`;
  }

  document.getElementById("learn-again").addEventListener("click", () => {
    startLearnSession(learnState.submode);
  });

  document.getElementById("learn-back").addEventListener("click", () => {
    learnSession.classList.add("hidden");
    learnFinished.classList.add("hidden");
    learnSetup.classList.remove("hidden");
  });

  /* ============================================================
     Test mode (quiz)
     ============================================================ */

  const testSetup = document.getElementById("test-setup");
  const testSession = document.getElementById("test-session");
  const testResults = document.getElementById("test-results");

  let answerFormat = "choice"; // "choice" | "text"
  let testMode = "full"; // "full" (one question per element) | "drill" (weak-spot practice)
  let testState = null; // { order, index, mistakes: [], score, question }

  const DRILL_LENGTH = Math.min(15, ELEMENTS.length);

  const DIRECTIONS = [
    {
      from: "name",
      to: "symbol",
      question: (el) => `Какой химический символ у элемента «${el.name}»?`,
    },
    {
      from: "symbol",
      to: "name",
      question: (el) => `Какой элемент обозначается символом «${el.symbol}»?`,
    },
    {
      from: "name",
      to: "pronunciation",
      question: (el) => `Как произносится элемент «${el.name}»?`,
    },
    {
      from: "pronunciation",
      to: "name",
      question: (el) => `Какой элемент произносится как «${el.pronunciation}»?`,
    },
    {
      from: "symbol",
      to: "pronunciation",
      question: (el) => `Как произносится элемент с символом «${el.symbol}»?`,
    },
    {
      from: "pronunciation",
      to: "symbol",
      question: (el) => `Какой символ у элемента, который произносится как «${el.pronunciation}»?`,
    },
  ];

  document.querySelectorAll(".toggle-row button[data-format]").forEach((btn) => {
    btn.addEventListener("click", () => {
      answerFormat = btn.dataset.format;
      document.querySelectorAll(".toggle-row button[data-format]").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
    });
  });

  document.querySelectorAll(".toggle-row button[data-testmode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      testMode = btn.dataset.testmode;
      document.querySelectorAll(".toggle-row button[data-testmode]").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
    });
  });

  document.getElementById("start-test").addEventListener("click", startTestSession);
  document.getElementById("test-retry").addEventListener("click", startTestSession);

  document.getElementById("test-quit").addEventListener("click", () => {
    testSession.classList.add("hidden");
    testSetup.classList.remove("hidden");
  });

  function startTestSession() {
    const stats = loadStats();
    let order;
    if (testMode === "drill") {
      // Weak-spot practice: elements that are wrong more often are sampled
      // more often (with repeats), so mistakes get more repetitions.
      order = weightedSample(ELEMENTS, (el) => 1 + elementWrongCount(stats, el.name), DRILL_LENGTH);
    } else {
      // Full pass: every element exactly once, order shuffled.
      order = shuffle(ELEMENTS);
    }
    testState = {
      order: order,
      index: 0,
      mistakes: [],
      score: 0,
      question: null,
      answered: false,
    };
    testResults.classList.add("hidden");
    testSetup.classList.add("hidden");
    testSession.classList.remove("hidden");
    renderQuestion();
  }

  function renderQuestion() {
    const { order, index } = testState;
    const total = order.length;
    const el = order[index];
    // Bias the direction toward whichever field (name/symbol/pronunciation)
    // this particular element has been getting wrong most — reload stats so
    // even mistakes made earlier in this same session shift later questions.
    const stats = loadStats();
    const direction = weightedPick(DIRECTIONS, (d) => 1 + fieldWrongCount(stats, el.name, d.to));
    testState.question = { el, direction };
    testState.answered = false;

    document.getElementById("test-progress-label").textContent = `${index + 1} / ${total}`;
    document.getElementById("test-progress-fill").style.width = `${(index / total) * 100}%`;
    document.getElementById("question-text").textContent = direction.question(el);

    const feedback = document.getElementById("answer-feedback");
    feedback.classList.add("hidden");
    feedback.textContent = "";

    const choiceBox = document.getElementById("answer-choice");
    const textBox = document.getElementById("answer-text");
    const input = document.getElementById("text-input");
    input.value = "";

    if (answerFormat === "choice") {
      choiceBox.classList.remove("hidden");
      textBox.classList.add("hidden");
      renderChoices(el, direction);
    } else {
      choiceBox.classList.add("hidden");
      textBox.classList.remove("hidden");
      choiceBox.innerHTML = "";
      setTimeout(() => input.focus(), 50);
    }
  }

  function renderChoices(el, direction) {
    const correctValue = fieldValue(el, direction.to);
    const others = ELEMENTS.filter((e) => e !== el);
    const distractorElements = pickRandom(others, 3, []);
    const options = shuffle([
      { value: correctValue, correct: true },
      ...distractorElements.map((d) => ({ value: fieldValue(d, direction.to), correct: false })),
    ]);

    const box = document.getElementById("answer-choice");
    box.innerHTML = "";
    options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.className = "option-btn";
      btn.textContent = opt.value;
      btn.addEventListener("click", () => submitChoiceAnswer(opt.correct, btn));
      box.appendChild(btn);
    });
  }

  function submitChoiceAnswer(isCorrect, btn) {
    if (testState.answered) return;
    testState.answered = true;

    document.querySelectorAll("#answer-choice .option-btn").forEach((b) => {
      b.disabled = true;
    });
    btn.classList.add(isCorrect ? "correct" : "incorrect");

    finishQuestion(isCorrect);
  }

  document.getElementById("text-submit").addEventListener("click", submitTextAnswer);
  document.getElementById("text-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitTextAnswer();
  });

  function submitTextAnswer() {
    if (testState.answered) return;
    testState.answered = true;

    const { el, direction } = testState.question;
    const correctValue = fieldValue(el, direction.to);
    const input = document.getElementById("text-input");
    const isCorrect = normalizeAnswer(input.value) === normalizeAnswer(correctValue);

    const feedback = document.getElementById("answer-feedback");
    feedback.classList.remove("hidden");
    feedback.classList.toggle("correct", isCorrect);
    feedback.classList.toggle("incorrect", !isCorrect);
    feedback.textContent = isCorrect
      ? "Верно!"
      : `Неверно. Правильный ответ: ${correctValue}`;

    finishQuestion(isCorrect);
  }

  function finishQuestion(isCorrect) {
    const { el, direction } = testState.question;
    recordTest(el.name, isCorrect, direction.to);

    if (isCorrect) {
      testState.score++;
    } else {
      testState.mistakes.push({
        name: el.name,
        symbol: el.symbol,
        question: direction.question(el),
        correctAnswer: fieldValue(el, direction.to),
      });
    }

    setTimeout(() => {
      testState.index++;
      if (testState.index >= testState.order.length) {
        finishTestSession();
      } else {
        renderQuestion();
      }
    }, answerFormat === "choice" ? 700 : 900);
  }

  function finishTestSession() {
    testSession.classList.add("hidden");
    testResults.classList.remove("hidden");

    const total = testState.order.length;
    recordSession("test", testState.score, total);

    document.getElementById("score-number").textContent = `${testState.score} / ${total}`;

    const list = document.getElementById("mistake-list");
    const empty = document.getElementById("mistake-empty");
    list.innerHTML = "";
    if (testState.mistakes.length === 0) {
      empty.classList.remove("hidden");
    } else {
      empty.classList.add("hidden");
      testState.mistakes.forEach((m) => {
        const li = document.createElement("li");
        li.innerHTML = `<span>${m.name} (${m.symbol})</span><span>${m.correctAnswer}</span>`;
        list.appendChild(li);
      });
    }
  }

  /* ============================================================
     Init
     ============================================================ */

  renderHome();
})();
