import 'core-js/es/array/find-index';
import 'core-js/es/array/from';

import { Howl, Howler } from 'howler';
import { pinyin } from 'pinyin-pro';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'preact/hooks';
import Switch from 'rc-switch';
import { Toaster, toast, useToasterStore } from 'react-hot-toast';
import { Trans, useTranslation } from 'react-i18next';

import idiomsTxt from '../game-data/all-idioms.txt?raw';
import gameIdioms from '../game-data/game-idioms.csv';

import keypressDeleteMp3 from '../sounds/keypress-delete.mp3';
import keypressReturnMp3 from '../sounds/keypress-return.mp3';
import keypressStandardMp3 from '../sounds/keypress-standard.mp3';

import BackspaceIcon from './components/BackspaceIcon';
import CloseIcon from './components/CloseIcon';
import CodeInput from './components/CodeInput';
import Countdown from './components/Countdown';
import CurrentPlaying from './components/CurrentPlaying';
import FacebookIcon from './components/FacebookIcon';
import InfoIcon from './components/InfoIcon';
import KebabIcon from './components/KebabIcon';
import PlayIcon from './components/PlayIcon';
import ShareIcon from './components/ShareIcon';
import ShareImageButton from './components/ShareImageButton';
import Tile from './components/Tile';
import TwitterIcon from './components/TwitterIcon';
import VolumeSlider from './components/VolumeSlider';
import { KEY_PREFIX } from './constants';
import LS from './utils/LS';
import alert from './utils/alert';
import blastConfetti from './utils/blastConfetti';
import compareWords from './utils/compareWords';
import copy from './utils/copy';
import fireEvent from './utils/fireEvent';
import prefersColorSchemeSupported from './utils/prefersColorSchemeSupported';
import usePageVisibility from './utils/usePageVisibility';

const py = pinyin;
window.pinyin = pinyin;

const HARD_MODE = JSON.parse(LS.getItem(`${KEY_PREFIX}hardMode`) || false);
const MAX_GAMES_BEFORE_SHOW_DASHBOARD = 5000;
const MAX_LETTERS = 4;
const MAX_KEYS = HARD_MODE ? 40 : 20;
const MAX_STEPS = 6;
const MIN_IDIOMS = HARD_MODE ? 10 : 6;

if (HARD_MODE) {
  fireEvent('Hard mode');
}

const ALL_IDIOMS = idiomsTxt.split('\n');
const GAMES = gameIdioms.slice(1).map((row) => ({
  id: row[0],
  idiom: row[1],
}));

Howler.volume(JSON.parse(LS.getItem(`${KEY_PREFIX}volume`)) || 0.5);
const keypressStandard = new Howl({
  src: [keypressStandardMp3],
  preload: false,
});
const keypressDelete = new Howl({
  src: [keypressDeleteMp3],
  preload: false,
});
const keypressReturn = new Howl({
  src: [keypressReturnMp3],
  preload: false,
});

window.clearGames = () => {
  try {
    const { length } = localStorage;
    for (let i = 0; i < length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(KEY_PREFIX)) {
        localStorage.removeItem(key);
      }
    }
  } catch (e) {}
};

window.allGames = () => {
  const allGames = new Map();
  const { length } = localStorage;
  for (let i = 0; i < length; i++) {
    const key = localStorage.key(i);
    if (key.startsWith(KEY_PREFIX)) {
      const game = JSON.parse(localStorage.getItem(key));
      allGames.set(key.replace(KEY_PREFIX, ''), game);
    }
  }
  return allGames;
};

const exportGameData = () => {
  try {
    const gameData = Object.entries(localStorage)
      .filter(([k, v]) => {
        const isPrefixed = k.startsWith(KEY_PREFIX);
        if (!isPrefixed) return false;
        const gameID = k.slice(KEY_PREFIX.length);
        return isPrefixed && GAMES.find((g) => g.id === gameID);
      })
      .map(([k, v]) => {
        const id = k.slice(KEY_PREFIX.length);
        const data = JSON.parse(v);
        return {
          id,
          ...data,
        };
      });
    return gameData;
  } catch (e) {}
};
const importGameData = (gameData, overrides = false) => {
  try {
    gameData.forEach((game) => {
      const { id, ...data } = game;
      if (overrides || !localStorage.getItem(`${KEY_PREFIX}${id}`)) {
        LS.setItem(`${KEY_PREFIX}${id}`, JSON.stringify(data));
      }
    });
  } catch (e) {}
};

const getBoardGameState = (boardStates) => {
  const won = boardStates.some(
    (row) => !!row.length && row.every((s) => s === '🟩'),
  );
  if (won) return 'won';
  const lastRow = boardStates[boardStates.length - 1];
  const lost = !!lastRow.length && !lastRow.every((s) => s === '🟩');
  if (lost) return 'lost';
  return null;
};

// v = letter values of the row
// s = submitted state of the row (after user press enter)
const blankBoard = () =>
  Array.from({ length: MAX_STEPS }, () => ({
    v: Array.from({ length: MAX_LETTERS }, () => ''),
    s: false,
  }));

const getIdiomsKeys = (idiom, prevPassedIdioms, prevKeys, depth = 0) => {
  let passedIdioms = prevPassedIdioms || new Set();
  passedIdioms.add(idiom);
  let keys = prevKeys || new Set();
  const idiomLetters = idiom.split('');
  idiomLetters.forEach((letter) => keys.add(letter));
  let consecutiveFailures = 0;
  lettersCycle: for (let i = 0; i < GAMES.length; i++) {
    const letter = idiomLetters[(i + 1) % MAX_LETTERS];
    const anotherIdiom = GAMES.find(
      ({ idiom }) => !passedIdioms.has(idiom) && idiom.includes(letter),
    );
    if (anotherIdiom) {
      for (let j = 0; j < anotherIdiom.idiom.length; j++) {
        keys.add(anotherIdiom.idiom[j]);

        if (keys.size >= MAX_KEYS) {
          break lettersCycle;
        }
      }
      passedIdioms.add(anotherIdiom.idiom);
      consecutiveFailures = 0;
    } else {
      if (consecutiveFailures >= MAX_LETTERS + 1) {
        // Too many failures, stop
        break lettersCycle;
      }
      consecutiveFailures += 1;
    }
  }

  // Try the next idiom
  if (keys.size < MAX_KEYS || passedIdioms.size < MIN_IDIOMS) {
    const nextIdiom = [...passedIdioms][++depth];
    if (nextIdiom) {
      const { passedIdioms: _passedIdioms, keys: _keys } = getIdiomsKeys(
        nextIdiom,
        passedIdioms,
        keys,
        depth,
      );
      passedIdioms = _passedIdioms;
      keys = _keys;
    }
  }

  // Still not enough keys, choose a random idiom
  if (keys.size < MAX_KEYS || passedIdioms.size < MIN_IDIOMS) {
    const randomIdiom = GAMES[Math.floor(Math.random() * GAMES.length)].idiom;
    if (randomIdiom) {
      const { passedIdioms: _passedIdioms, keys: _keys } = getIdiomsKeys(
        randomIdiom,
        passedIdioms,
        keys,
        0,
      );
      passedIdioms = _passedIdioms;
      keys = _keys;
    }
  }

  // Something very wrong happened
  if (keys.size < MAX_KEYS || passedIdioms.size < MIN_IDIOMS) {
    const gameID = GAMES.find((g) => g.idiom === idiom)?.id;
    console.error(gameID, {
      possibleIdioms: passedIdioms.size,
      keySize: keys.size,
      consecutiveFailures,
    });
  }

  return {
    passedIdioms,
    keys,
  };
};

const startDate = new Date(2022, 0, 27); // 27 January 2022
const getTodayGame = () => {
  const today = new Date().setHours(0, 0, 0, 0);
  const diff = today - startDate;
  const dayCount = Math.floor(diff / (1000 * 60 * 60 * 24));
  return GAMES[Math.max(0, dayCount % GAMES.length)];
};

const IdiomsDashboard = () => {
  const { t } = useTranslation();
  let wonCount = 0;
  let lostCount = 0;
  const idioms = GAMES.map((game) => {
    // Get board from localStorage
    const boardGame = JSON.parse(LS.getItem(`${KEY_PREFIX}${game.id}`));
    if (boardGame && boardGame.gameState) {
      const { board, gameState } = boardGame;
      if (gameState === 'won') {
        wonCount++;
      } else if (gameState === 'lost') {
        lostCount++;
      }
      return (
        <a
          href={`/#${game.id}`}
          class={`board ${gameState}`}
          title={`${game.id} (${gameState})`}
        >
          {gameState === 'won' ? '🟩' : '🟧'}
        </a>
      );
    } else {
      return (
        <a href={`/#${game.id}`} class="board" title={`${game.id}`}>
          ⬜
        </a>
      );
    }
  });

  useEffect(() => {
    blastConfetti();
  }, []);

  return (
    <>
      <h2 id="dashboard-title">
        {t('dashboard.heading', {
          gamesCount: MAX_GAMES_BEFORE_SHOW_DASHBOARD,
        })}
      </h2>
      <p>{t('dashboard.subheading')}</p>
      <p>
        <Trans
          i18nKey="dashboard.totalGamesPlayed"
          values={{
            gamesCountOverTotal: `${wonCount + lostCount} / ${GAMES.length}`,
          }}
          components={[<b />]}
        />
        <br />
        <Trans
          i18nKey="dashboard.wonLost"
          values={{
            wonCount,
            lostCount,
          }}
          components={[<b />, <b />]}
        />
      </p>
      <div class="boards">{idioms}</div>
    </>
  );
};

export function App() {
  const { t, i18n } = useTranslation();

  const [showDashboard, setShowDashboard] = useState(false);
  const [showError, setShowError] = useState(false);
  const [showModal, setShowModal] = useState(false); // false | won | lost
  const [showInfoModal, setShowInfoModal] = useState(false);

  const [colorScheme, setColorScheme] = useState(
    LS.getItem(`${KEY_PREFIX}colorScheme`) || 'auto',
  );
  useEffect(() => {
    if (!prefersColorSchemeSupported) return;
    const html = document.querySelector('html');
    if (colorScheme === 'dark') {
      html.classList.add('dark-mode');
      html.classList.remove('light-mode');
    } else if (colorScheme === 'light') {
      html.classList.add('light-mode');
      html.classList.remove('dark-mode');
    } else {
      html.classList.remove('dark-mode', 'light-mode');
    }
  }, [colorScheme]);

  const [skipFirstTime, setSkipFirstTime] = useState(
    LS.getItem(`${KEY_PREFIX}skipFirstTime`) || false,
  );
  const infoModalOpen = showInfoModal || !skipFirstTime;
  const infoDialogRef = useRef(null);
  const infoTriggerRef = useRef(null);
  const gameDialogRef = useRef(null);
  const gameTriggerRef = useRef(null);
  const wasInfoModalOpen = useRef(false);
  const wasGameModalOpen = useRef(false);

  useEffect(() => {
    if (infoModalOpen) {
      wasInfoModalOpen.current = true;
      infoDialogRef.current
        ?.querySelector('.content')
        ?.focus({ preventScroll: true });
    } else if (wasInfoModalOpen.current) {
      wasInfoModalOpen.current = false;
      infoTriggerRef.current?.focus({ preventScroll: true });
    }
  }, [infoModalOpen]);

  useEffect(() => {
    if (showModal) {
      wasGameModalOpen.current = true;
      gameDialogRef.current
        ?.querySelector('.content')
        ?.focus({ preventScroll: true });
    } else if (wasGameModalOpen.current) {
      wasGameModalOpen.current = false;
      gameTriggerRef.current?.focus({ preventScroll: true });
    }
  }, [showModal]);

  const [currentGame, setCurrentGame] = useState(
    GAMES.find((g) => g.id === location.hash.slice(1)) || getTodayGame(),
  );
  useEffect(() => {
    window.addEventListener('hashchange', () => {
      setCurrentGame(
        GAMES.find((g) => g.id === location.hash.slice(1)) || getTodayGame(),
      );
      setShowDashboard(false);
    });
  }, []);

  useEffect(() => {
    keypressStandard.load();
    keypressDelete.load();
    keypressReturn.load();
  }, []);

  const [board, setBoard] = useState(
    JSON.parse(LS.getItem(`${KEY_PREFIX}${currentGame.id}`))?.board ||
      blankBoard(),
  );
  useEffect(() => {
    const cachedGame = LS.getItem(`${KEY_PREFIX}${currentGame.id}`);
    if (cachedGame) {
      setBoard(JSON.parse(cachedGame).board);
    } else {
      setBoard(blankBoard());
    }
  }, [currentGame.id]);

  const boardStates = useMemo(() => {
    return board.map((row, i) => {
      if (row.s) {
        return compareWords(currentGame.idiom, row.v);
      }
      return [];
    });
  }, [board]);

  // Save to localStorage every time board changes
  useEffect(() => {
    // Only store in localStorage if board has some values
    if (board && board.some((row) => row.v.some((v) => v))) {
      LS.setItem(
        `${KEY_PREFIX}${currentGame.id}`,
        JSON.stringify({
          board,
          gameState: getBoardGameState(boardStates),
        }),
      );
    }
  }, [boardStates]);

  const currentStep = board?.findIndex((row) => row.s === false) || 0;

  const [currentGameKeys, currentGameKeysPinyin] = useMemo(() => {
    const { keys } = getIdiomsKeys(currentGame.idiom);
    const allPossibleIdioms = ALL_IDIOMS.filter((idiom) => {
      // check if idiom contains 4 letters from keys
      return idiom.split('').every((letter) => keys.has(letter));
    });

    // Pinyin mappings
    const keysPinyin = new Map();
    allPossibleIdioms.forEach((idiom) => {
      const idiomPinyin = pinyin(idiom, { type: 'array' });
      idiomPinyin.forEach((pinyin, i) => {
        if (keysPinyin.has(idiom[i])) {
          keysPinyin.get(idiom[i]).add(pinyin);
        } else {
          keysPinyin.set(idiom[i], new Set([pinyin]));
        }
      });
    });
    keysPinyin.forEach((pinyinSet, letter) => {
      pinyinSet.add(py(letter)); // Add its own individual-letter pinyin
    });

    // SPOILER inside console.log!
    const possibleIdioms = allPossibleIdioms
      .map((idiom) => {
        return `${idiom} (${py(idiom)})`;
      })
      .sort((a, b) => a.localeCompare(b, 'zh'));
    if (console.groupCollapsed) {
      console.groupCollapsed(
        `${possibleIdioms.length} Possible Idioms [${currentGame.id}] (${keys.size} keys):`,
      );
      console.log(`${possibleIdioms
        .map((idiom, i) => `${i + 1}. ${idiom}`)
        .join('\n')}

🚨SPOILER🚨 Type 'HINTS' to see all hints. Type 'ANSWER' to see the answer.`);
      console.groupEnd();
    }
    window.ANSWER = `${currentGame.idiom} (${py(currentGame.idiom)})`;

    const sortedKeys = [...keys].sort((a, b) => a.localeCompare(b, 'zh'));
    return [sortedKeys, keysPinyin];
  }, [currentGame.idiom]);

  const handleLetter = (letter, overwrite = false) => {
    if (!board[currentStep]) return;
    if (gameState) return;
    setShowError(false);

    const newBoard = [...board];
    let columnIndex = newBoard[currentStep].v.findIndex((v) => v === '');
    if (overwrite) {
      if (columnIndex === -1) {
        columnIndex = 3;
      } else {
        columnIndex--;
      }
    }
    if (columnIndex !== -1) {
      newBoard[currentStep].v[columnIndex] = letter;
      setBoard(newBoard);
    }
  };

  const correctKeys = new Set();
  const presentKeys = new Set();
  const absentKeys = new Set();
  board.forEach((row, i) => {
    if (!row.s) return;
    row.v.forEach((letter, j) => {
      const state = boardStates[i][j];
      if (state === '🟩') {
        correctKeys.add(letter);
      } else if (state === '🟧') {
        presentKeys.add(letter);
      } else if (state === '⬜') {
        absentKeys.add(letter);
      }
    });
  });

  const handleEnter = () => {
    if (gameState) return;
    console.log('handleEnter');
    setShowError(false);

    const row = board[currentStep];
    if (!row) return;
    const currentIdiom = row.v.join('');
    const valid = ALL_IDIOMS.includes(currentIdiom);
    if (valid) {
      row.s = true;
      setBoard([...board]);
    } else {
      setTimeout(() => {
        setShowError(true);
      }, 10);
    }
    console.log({ currentIdiom, valid });
  };

  const gameState = useMemo(() => {
    return getBoardGameState(boardStates);
  }, [boardStates]);

  useEffect(() => {
    let timeout;
    if (gameState === 'won') {
      timeout = setTimeout(() => {
        setShowModal('won');
      }, 600);
    } else if (gameState === 'lost') {
      setShowModal('lost');
    } else {
      setShowModal(false);
    }
    return () => {
      clearTimeout(timeout);
    };
  }, [gameState]);

  const cachedTodayGame = useRef(getTodayGame());
  const pageLoad = useRef(true);
  const isPageVisible = usePageVisibility();
  useEffect(() => {
    let timeout;
    if (isPageVisible) {
      // Only show when NOT on first page load
      if (!pageLoad.current) {
        const todayGame = getTodayGame();
        if (
          todayGame.id !== cachedTodayGame.current?.id &&
          /(won|lost)/i.test(gameState)
        ) {
          timeout = setTimeout(() => {
            setShowModal(gameState);
          }, 600);
        }
      }
      pageLoad.current = false;
    }
    return () => {
      clearTimeout(timeout);
    };
  }, [isPageVisible, gameState]);

  const handleBackspace = () => {
    if (gameState) return;
    const newBoard = [...board];
    // Get last column with value
    const row = newBoard[currentStep];
    if (!row || row.s) return;
    let columnIndex = -1;
    for (let i = row.v.length - 1; i >= 0; i--) {
      if (row.v[i] !== '') {
        columnIndex = i;
        break;
      }
    }
    if (columnIndex !== -1) {
      row.v[columnIndex] = '';
      setBoard(newBoard);
    }
  };

  useEffect(() => {
    const handleKey = (e) => {
      if (gameState) return;
      if (e.metaKey || e.ctrlKey || !e.key) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'enter') {
        e.preventDefault();
        e.stopPropagation();
        handleEnter();
      } else if (key === 'backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (/^arrow(left|right)/i.test(key)) {
        // This will cycle through all letters with same starting pinyin letter
        const row = board[currentStep];
        const value = [...row.v].reverse().find((v) => v !== '');
        if (value) {
          const pinyinLetter = py(value)[0];

          const possibleLettersSet = new Set();
          currentGameKeysPinyin.forEach((pinyins, letter) => {
            pinyins.forEach((pinyin) => {
              const firstPinyinChar = pinyin[0];
              if (
                firstPinyinChar.localeCompare(pinyinLetter, 'en', {
                  sensitivity: 'base',
                }) === 0
              ) {
                possibleLettersSet.add(letter);
              }
            });
          });
          const possibleLetters = [...possibleLettersSet];

          if (possibleLetters.length <= 1) return;
          const letterIndex = possibleLetters.indexOf(value);
          const nextLetter =
            key === 'arrowright'
              ? possibleLetters[(letterIndex + 1) % possibleLetters.length]
              : possibleLetters[
                  (letterIndex + possibleLetters.length - 1) %
                    possibleLetters.length
                ];
          if (nextLetter) {
            handleLetter(nextLetter, true);
          }
        }
      } else if (/[a-z]/i.test(key)) {
        // Type "a" will trigger the first letter pinyin that starts with "ā"
        let breakLoop = false;
        currentGameKeysPinyin.forEach((pinyins, letter) => {
          if (breakLoop) return;
          pinyins.forEach((pinyin) => {
            if (breakLoop) return;
            const firstPinyinChar = pinyin[0];
            if (
              firstPinyinChar.localeCompare(key, 'en', {
                sensitivity: 'base',
              }) === 0
            ) {
              e.preventDefault();
              breakLoop = true;
              handleLetter(letter);
            }
          });
        });
      }

      const $board = document.getElementById('board');
      if ($board?.querySelector) {
        const $currentRow = $board.querySelector(
          `.row:nth-child(${currentStep + 1})`,
        );
        if ($currentRow?.scrollIntoView) {
          $currentRow.scrollIntoView({
            behavior: 'smooth',
          });
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
    };
  }, [currentGameKeys, currentGameKeysPinyin, board, currentStep, gameState]);

  const permalink = location.origin + location.pathname + '#' + currentGame.id;
  const shortPermalink =
    location.host + location.pathname + '#' + currentGame.id;
  const emojiResults = boardStates
    .map((row) => row.join(''))
    .join('\n')
    .trim();
  const attempts = gameState === 'won' ? emojiResults.split('\n').length : 'X';
  const attemptsText = `${attempts}/${MAX_STEPS}`;
  const shareText = `${t('app.title')} [${currentGame.id}]${
    HARD_MODE ? ' 🔥' : ''
  } ${attemptsText}\n\n${emojiResults}`;
  const shareTextWithLink = `${shareText}\n\n${shortPermalink}`;

  const hints = useMemo(() => {
    const hints = [];
    const letters = currentGame.idiom.split('');

    // 1. Absent letters hints
    const absentHints = currentGameKeys
      .filter((k) => {
        return !letters.includes(k) && !absentKeys.has(k);
      })
      .slice(0, -1) // Don't reveal at least one letter
      .slice(0, 3) // But still max 3 letters
      .map((letter) => {
        return t('hints.absentLetter', {
          letter,
          pinyin: py(letter),
        });
      })
      .sort(() => Math.random() - 0.5);
    hints.push(...absentHints);

    // 2. Letter hints
    const letterHints = letters
      .filter((c) => !correctKeys.has(c) && !presentKeys.has(c))
      .slice(0, -1) // Don't reveal at least one letter
      .map((letter) => {
        return t('hints.presentLetter', {
          letter,
          pinyin: py(letter),
        });
      })
      .sort(() => Math.random() - 0.5);
    hints.push(...letterHints);

    // 3. Pinyin hints
    const pinyinHint = py(currentGame.idiom, {
      pattern: 'first',
      type: 'array',
    }).join('');
    hints.push(t('hints.abbreviatedPinyin', { pinyinHint }));

    window.HINTS = hints;

    return hints;
  }, [currentGame.idiom]);
  const hintIndex = useRef(0);
  useEffect(() => {
    hintIndex.current = 0;
  }, [currentGame.idiom]);
  const showHint = () => {
    if (gameState) return;
    const hint = hints[hintIndex.current];
    hintIndex.current = (hintIndex.current + 1) % hints.length;
    alert(hint);
  };

  // Limit number of toasts
  // https://github.com/timolins/react-hot-toast/issues/31#issuecomment-803359550
  const { toasts } = useToasterStore();
  const TOAST_LIMIT = 1;
  useEffect(() => {
    toasts
      .filter((t, i) => t.visible && i >= TOAST_LIMIT)
      .forEach((t) => toast.dismiss(t.id));
  }, [toasts]);

  const gameStats = useMemo(() => {
    const stats = { played: 0, won: 0, lost: 0 };
    // Refresh statistics only when the help dialog is opened.
    if (!showInfoModal) return stats;
    try {
      Object.keys(localStorage).forEach((key) => {
        if (!key.startsWith(KEY_PREFIX)) return;
        const gameID = key.slice(KEY_PREFIX.length);
        if (!GAMES.find((g) => g.id === gameID)) return;
        stats.played++;
        const game = JSON.parse(localStorage.getItem(key));
        if (game?.gameState === 'won') stats.won++;
        if (game?.gameState === 'lost') stats.lost++;
      });
    } catch (e) {}
    return stats;
  }, [showInfoModal]);
  const gamesPlayedCount = gameStats.played;

  useEffect(() => {
    if (!gamesPlayedCount || gamesPlayedCount < 10) return;
    const precision = gamesPlayedCount < 100 ? 1 : 2;
    const count = +gamesPlayedCount.toPrecision(precision);
    fireEvent('Games Played', {
      props: {
        count,
      },
    });
  }, [gamesPlayedCount]);

  const GamesCount = useCallback(
    () => (
      <>
        {gamesPlayedCount}
        {gamesPlayedCount >= MAX_GAMES_BEFORE_SHOW_DASHBOARD && (
          <>
            {' '}
            /{' '}
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                setShowInfoModal(false);
                setShowDashboard(true);
              }}
            >
              {GAMES.length}
            </a>
          </>
        )}
      </>
    ),
    [gamesPlayedCount],
  );

  return (
    <>
      <header class="site-header">
        <nav class="inner" aria-label={t('game.navigation')}>
          <div class="brand">
            <span class="brand-mark" aria-hidden="true">谜</span>
            <div class="brand-copy">
              <h1>{t('app.title')}</h1>
              <span>{t('app.workbench')}</span>
              <CurrentPlaying />
            </div>
          </div>
          <div class="header-actions">
            <div
              class="locale-selector"
              role="group"
              aria-label={t('settings.language')}
            >
              <a
                href="./?lng=en"
                hreflang="en"
                lang="en"
                rel={i18n.resolvedLanguage === 'en' ? undefined : 'alternate'}
                aria-current={i18n.resolvedLanguage === 'en' ? 'page' : undefined}
                class={`${i18n.resolvedLanguage === 'en' ? 'selected' : ''}`}
                onClick={(e) => {
                  e.preventDefault();
                  i18n.changeLanguage('en');
                }}
              >
                EN
              </a>
              <a
                href="./?lng=zh-CN"
                hreflang="zh-CN"
                lang="zh-CN"
                rel={i18n.resolvedLanguage === 'zh' ? undefined : 'alternate'}
                aria-current={i18n.resolvedLanguage === 'zh' ? 'page' : undefined}
                class={`${i18n.resolvedLanguage === 'zh' ? 'selected' : ''}`}
                onClick={(e) => {
                  e.preventDefault();
                  i18n.changeLanguage('zh-CN');
                }}
              >
                中文
              </a>
            </div>
            <button
              ref={infoTriggerRef}
              class="header-action"
              type="button"
              aria-label={t('game.openHelp')}
              aria-controls="info-modal"
              aria-expanded={infoModalOpen}
              aria-haspopup="dialog"
              onClick={() => {
                setShowInfoModal(true);
              }}
            >
              <InfoIcon width="18" height="18" aria-hidden="true" />
              <span class="action-label">{t('common.help')}</span>
            </button>
            <button
              ref={gameTriggerRef}
              class="header-action"
              type="button"
              aria-label={gameState ? t('common.play') : t('game.openMenu')}
              aria-controls="modal"
              aria-expanded={!!showModal}
              aria-haspopup="dialog"
              onClick={() => {
                setShowModal(gameState || 'play');
              }}
            >
              {gameState ? (
                <PlayIcon width="18" height="18" aria-hidden="true" />
              ) : (
                <KebabIcon width="18" height="18" aria-hidden="true" />
              )}
              <span class="action-label">
                {gameState ? t('common.play') : t('common.choose')}
              </span>
            </button>
          </div>
        </nav>
      </header>
      <main id="game-main" aria-labelledby="game-heading">
        <div class="workspace">
          <div class="workspace-heading">
            <div>
              <p class="workspace-context">{t('game.currentPuzzle')}</p>
              <h2 id="game-heading">{t('game.heading')}</h2>
            </div>
            <div class="workspace-status">
              <span class="attempt-status">
                {gameState
                  ? t('game.completed')
                  : t('game.attemptProgress', {
                      number: currentStep + 1,
                      total: MAX_STEPS,
                    })}
              </span>
              {HARD_MODE && (
                <span class="mode-badge">{t('ui.hardMode')}</span>
              )}
              <label class="puzzle-id">
                <span>{t('ui.idiomId')}</span>
                <CodeInput code={currentGame.id} url={permalink} />
              </label>
            </div>
          </div>
          <div class="play-layout">
        <section
          id="board"
          aria-label={t('game.board')}
          class={`${gameState} ${HARD_MODE ? 'hard-mode' : ''}`}
        >
          {board.map((row, index) => {
            const pinyins = pinyin(row.v.join(''), { type: 'array' });
            return (
              <div
                role="group"
                aria-label={t('game.attempt', { number: index + 1 })}
                className={`row ${
                  currentStep === index && showError ? 'error' : ''
                } ${currentStep === index ? 'current' : ''} ${boardStates[
                  index
                ].join('')}`}
                key={index}
              >
                {row.v.map((letter, i) => (
                  <Tile
                    key={i}
                    letter={letter}
                    pinyin={pinyins[i]}
                    state={boardStates[index][i]}
                  />
                ))}
              </div>
            );
          })}
        </section>
        <section
          id="keyboard"
          aria-label={t('game.keyboard')}
          class={`${gameState} ${HARD_MODE ? 'hard-mode' : ''}`}
        >
          <div class="inner">
            <div class="keys">
              {currentGameKeys.map((key, i) => (
                <button
                  class={`${correctKeys.has(key) ? '🟩' : ''} ${
                    presentKeys.has(key) ? '🟧' : ''
                  } ${absentKeys.has(key) ? '⬜' : ''}`}
                  type="button"
                  onPointerDown={() => {
                    keypressStandard.play();
                  }}
                  onClick={() => {
                    handleLetter(key);
                  }}
                >
                  <ruby>
                    {key}
                    <rp>(</rp>
                    <rt>
                      {currentGameKeysPinyin.has(key)
                        ? [...currentGameKeysPinyin.get(key)]
                            .sort((a, b) => a.localeCompare(b, 'zh'))
                            .join(' ⸱ ')
                        : py(key)}
                    </rt>
                    <rp>)</rp>
                  </ruby>
                </button>
              ))}
            </div>
            <div class="row">
              <button
                type="button"
                onPointerDown={() => {
                  keypressReturn.play();
                }}
                onClick={() => {
                  handleEnter();
                }}
              >
                {t('common.enter')}
              </button>
              {HARD_MODE ? (
                <b class="hard">{t('ui.hardMode')}</b>
              ) : (
                <button type="button" class="stuck" onClick={showHint}>
                  {t('ui.hint')}
                </button>
              )}
              <button
                type="button"
                aria-label={t('game.backspace')}
                onPointerDown={() => {
                  keypressDelete.play();
                }}
                onClick={() => {
                  handleBackspace();
                }}
              >
                <BackspaceIcon width="24" height="24" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
          </div>
        </div>
        <p class="save-note">{t('ui.localProgress')}</p>
        <div class="learn-layout">
          <section class="quick-guide" aria-labelledby="guide-heading">
            <h2 id="guide-heading">{t('guide.heading')}</h2>
            <ol class="guide-steps">
              {[1, 2, 3].map((number) => (
                <li key={number}>
                  <h3>{t(`guide.step${number}Title`)}</h3>
                  <p>{t(`guide.step${number}Body`)}</p>
                </li>
              ))}
            </ol>
          </section>
          <section id="faq" class="faq" aria-labelledby="faq-heading">
            <h2 id="faq-heading">{t('faq.heading')}</h2>
            <div class="faq-list">
              {[1, 2, 3, 4].map((number) => (
                <article class="faq-item" key={number}>
                  <h3>{t(`faq.q${number}`)}</h3>
                  <p>{t(`faq.a${number}`)}</p>
                </article>
              ))}
            </div>
          </section>
        </div>
      </main>
      <div
        ref={gameDialogRef}
        id="modal"
        role="dialog"
        aria-modal="true"
        aria-hidden={!showModal}
        aria-labelledby="game-dialog-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && showModal) setShowModal(null);
        }}
        class={showModal ? 'appear' : ''}
        onClick={(e) => {
          if (e.target === e.currentTarget) setShowModal(null);
        }}
      >
        <div class="content" tabIndex={-1}>
          <CloseIcon
            height="24"
            width="24"
            class="close"
            label={t('game.closeDialog')}
            onClick={() => {
              setShowModal(null);
            }}
          />
          <h2 id="game-dialog-title">
            <span class="dialog-symbol" aria-hidden="true">
              {showModal === 'won' ? '🎉' : showModal === 'lost' ? '答' : '谜'}
            </span>
            {showModal === 'won'
              ? t('game.wonTitle')
              : showModal === 'lost'
              ? t('game.lostTitle')
              : t('game.menuTitle')}
          </h2>
          {showModal === 'play' && (
            <p class="block">
              {t('ui.idiomId')}{' '}
              <CodeInput code={currentGame.id} url={permalink} />
            </p>
          )}
          {/(won|lost)/i.test(showModal) && (
            <>
              <p class="block">
                <b class="answer">
                  <ruby>
                    {currentGame.idiom}
                    <rp>(</rp>
                    <rt>{py(currentGame.idiom)}</rt>
                    <rp>)</rp>
                  </ruby>
                </b>
                <small>
                  <a
                    href={`https://hanyu.baidu.com/s?wd=${currentGame.idiom}&from=zici`}
                    target="_blank"
                  >
                    📖 {t('glossary.baidu')}
                  </a>
                  &nbsp; &nbsp;
                  <a
                    href={`https://www.zdic.net/hans/${currentGame.idiom}`}
                    target="_blank"
                  >
                    📖 {t('glossary.zdic')}
                  </a>
                </small>
              </p>
              <p class="block warning">{t('ui.avoidSpoilers')}</p>
              <div class="block">
                <div class="share-actions">
                  <button
                    id="share"
                    type="button"
                    onClick={() => {
                      copy(shareText, () => {
                        alert(t('ui.copiedResults'));
                      });
                      fireEvent('Click: Share', {
                        props: {
                          type: 'result',
                        },
                      });
                    }}
                  >
                    <ShareIcon width="16" height="16" aria-hidden="true" />
                    {t('common.share')}
                  </button>
                  <ShareImageButton
                    id={currentGame.id}
                    header={t('app.title')}
                    footer={`[${currentGame.id}]${
                      HARD_MODE ? ' 🔥' : ''
                    } ${attemptsText}`}
                    boardStates={boardStates}
                  />
                  &nbsp;
                  <a
                    class="button facebook"
                    href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
                      permalink,
                    )}&hashtag=${encodeURIComponent('#chengyuwordle')}`}
                    target="_blank"
                    onClick={() => {
                      copy(shareTextWithLink);
                      fireEvent('Click: Share', {
                        props: {
                          type: 'facebook',
                        },
                      });
                    }}
                  >
                    <FacebookIcon width="16" height="16" />
                  </a>
                  &nbsp;
                  <a
                    class="button tweet"
                    href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(
                      shareTextWithLink,
                    )}`}
                    target="_blank"
                    onClick={() => {
                      fireEvent('Click: Share', {
                        props: {
                          type: 'twitter',
                        },
                      });
                    }}
                  >
                    <TwitterIcon
                      width="16"
                      height="16"
                      title={t('common.tweet')}
                    />
                  </a>
                </div>
                <p>
                  {t('ui.idiomId')}{' '}
                  <CodeInput code={currentGame.id} url={permalink} />
                </p>
              </div>
            </>
          )}
          {gameState === 'won' && attempts <= 2 && !HARD_MODE && (
            <p
              class="block alert"
              onClick={() => {
                setShowModal(null);
                setTimeout(() => {
                  setShowInfoModal(true);
                }, 300);
              }}
            >
              {t('ui.easyEnableHardMode')}
            </p>
          )}
          {showModal === 'won' &&
            gameState === 'won' &&
            attempts >= 5 &&
            blastConfetti()}
          <div class="block">
            {/won|lost/i.test(gameState) &&
              getTodayGame().id === currentGame.id && (
                <p>
                  <big>
                    <Trans
                      i18nKey="ui.nextIdiom"
                      components={[<Countdown />]}
                    />
                  </big>
                </p>
              )}
            <div>
              {getTodayGame().id !== currentGame.id && (
                <>
                  <a href="./" class="button strong">
                    <PlayIcon width={20} height={20} /> {t('ui.playTodayGame')}
                  </a>
                  <br />
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  fireEvent('Click: Random');
                  const yes = confirm(t('ui.confirmRandom'));
                  if (yes) {
                    const rand = Math.round(Math.random() * (GAMES.length - 1));
                    const randGame = GAMES[rand];
                    location.hash = `#${randGame.id}`;
                    setShowModal(null);
                    fireEvent('Game load: Random');
                  }
                }}
              >
                <PlayIcon width={20} height={20} /> {t('common.random')}
              </button>{' '}
              <button
                type="button"
                onClick={() => {
                  fireEvent('Click: Idiom ID');
                  // Ask user for idiom ID, load game if ID is valid
                  let id = prompt(t('ui.promptIdiom'));
                  try {
                    id = new URL(id).hash.slice(1);
                  } catch (e) {}
                  if (id) {
                    const game = GAMES.find((g) => g.id === id);
                    if (game) {
                      location.hash = `#${game.id}`;
                      setShowModal(null);
                      fireEvent('Game load: Idiom ID');
                    } else {
                      alert(t('ui.invalidIdiomId'));
                    }
                  }
                }}
              >
                <PlayIcon width={20} height={20} /> {t('common.choose')}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div
        ref={infoDialogRef}
        id="info-modal"
        role="dialog"
        aria-modal="true"
        aria-hidden={!infoModalOpen}
        aria-labelledby="info-dialog-title"
        class={infoModalOpen ? 'appear' : ''}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && skipFirstTime) setShowInfoModal(false);
        }}
      >
        <div class="content" tabIndex={-1}>
          {skipFirstTime && (
            <CloseIcon
              height="24"
              width="24"
              class="close"
              label={t('game.closeDialog')}
              onClick={() => {
                setShowInfoModal(false);
              }}
            />
          )}
          <h2 id="info-dialog-title">{t('howToPlay.heading')}</h2>
          <p class="modal-intro">{t('howToPlay.how1')}</p>
          {!skipFirstTime && (
            <p class="welcome-action">
              <button
                type="button"
                class="large"
                onClick={() => {
                  setShowInfoModal(false);
                  LS.setItem(KEY_PREFIX + 'skipFirstTime', 1);
                  setSkipFirstTime(true);
                }}
              >
                <PlayIcon width="20" height="20" aria-hidden="true" />
                {t('ui.startPlay')}
              </button>
            </p>
          )}
          {skipFirstTime && gamesPlayedCount > 0 && (
            <section class="stats-panel" aria-labelledby="stats-heading">
              <h3 id="stats-heading">{t('stats.heading')}</h3>
              <div class="stats-grid">
                <div>
                  <strong><GamesCount /></strong>
                  <span>{t('stats.played')}</span>
                </div>
                <div>
                  <strong>{gameStats.won}</strong>
                  <span>{t('stats.won')}</span>
                </div>
                <div>
                  <strong>{gameStats.lost}</strong>
                  <span>{t('stats.lost')}</span>
                </div>
              </div>
            </section>
          )}
          {skipFirstTime && (
            <section class="settings-panel" aria-labelledby="settings-heading">
              <h3 id="settings-heading">{t('settings.heading')}</h3>
              {prefersColorSchemeSupported && (
                <div class="setting-row">
                  <span>{t('settings.appearance')}</span>
                  <div
                    class="color-scheme-selector"
                    role="group"
                    aria-label={t('settings.appearance')}
                  >
                    <button
                      type="button"
                      aria-pressed={colorScheme === 'light'}
                      class={colorScheme === 'light' ? 'active' : ''}
                      onClick={() => {
                        LS.setItem(`${KEY_PREFIX}colorScheme`, 'light');
                        setColorScheme('light');
                      }}
                    >
                      {t('settings.light')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={colorScheme === 'auto'}
                      class={colorScheme === 'auto' ? 'active' : ''}
                      onClick={() => {
                        LS.removeItem(`${KEY_PREFIX}colorScheme`);
                        setColorScheme('auto');
                      }}
                    >
                      {t('settings.auto')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={colorScheme === 'dark'}
                      class={colorScheme === 'dark' ? 'active' : ''}
                      onClick={() => {
                        LS.setItem(`${KEY_PREFIX}colorScheme`, 'dark');
                        setColorScheme('dark');
                      }}
                    >
                      {t('settings.dark')}
                    </button>
                  </div>
                </div>
              )}
              <div class="setting-row setting-stack-mobile">
                <label for="hard-mode-switch">
                  <span>{t('ui.hardMode')}</span>
                  <small>{t('settings.hardModeDescription')}</small>
                </label>
                <Switch
                  id="hard-mode-switch"
                  aria-label={t('ui.hardMode')}
                  defaultChecked={HARD_MODE}
                  onChange={(checked) => {
                    LS.setItem(
                      `${KEY_PREFIX}hardMode`,
                      checked ? 'true' : 'false',
                    );
                    setTimeout(() => {
                      location.reload();
                    }, 310); // Wait for Switch to animate
                  }}
                />
              </div>
              <div class="setting-row">
                <label>
                  <span>{t('ui.soundEffects')}</span>
                  <VolumeSlider class="config-slider" />
                </label>
              </div>
            </section>
          )}
          <p>{t('howToPlay.how2')}</p>
          <p>{t('howToPlay.how3')}</p>
          <div class="example-idiom">
            {'九牛一毛'.split('').map((letter, i) => (
              <Tile key={letter} letter={letter} state={i === 0 ? '🟩' : ''} />
            ))}
          </div>
          <p>{t('howToPlay.spotCorrect')}</p>
          <div class="example-idiom">
            {'理所当然'.split('').map((letter, i) => (
              <Tile key={letter} letter={letter} state={i === 1 ? '🟧' : ''} />
            ))}
          </div>
          <p>{t('howToPlay.spotPresent')}</p>
          <div class="example-idiom">
            {'爱不释手'.split('').map((letter, i) => (
              <Tile key={letter} letter={letter} state={i === 2 ? '⬜' : ''} />
            ))}
          </div>
          <p>{t('howToPlay.spotAbsent')}</p>
          <p>{t('howToPlay.how4')}</p>
          {skipFirstTime && (
            <>
              <h2>{t('about.heading')}</h2>
              <p>
                <Trans
                  i18nKey="about.about1"
                  components={[
                    <a
                      href="https://github.com/cocogames/chengyu-wordle/"
                      target="_blank"
                    />,
                    <a href="https://www.luomor.com/" target="_blank" />,
                    <a
                      href="https://www.nytimes.com/games/wordle/"
                      target="_blank"
                    />,
                  ]}
                />
              </p>
              <p>
                <Trans
                  i18nKey="about.about2"
                  components={[
                    <a
                      href="https://paypal.me/zhangchunsheng"
                      target="_blank"
                    />,
                  ]}
                />
              </p>
              <h2>{t('feedback.heading')}</h2>
              <ul>
                <li>
                  <a href="https://t.me/+77D00KGL_7U4MThl" target="_blank">
                    {t('feedback.telegramGroup')}
                  </a>
                </li>
                <li>
                  <Trans
                    i18nKey="feedback.githubDiscussions"
                    components={[
                      <a
                        href="https://github.com/cocogames/chengyu-wordle/discussions"
                        target="_blank"
                      />,
                    ]}
                  />
                </li>
                <li>
                  <Trans
                    i18nKey="feedback.githubIssues"
                    components={[
                      <a
                        href="https://github.com/cocogames/chengyu-wordle/issues"
                        target="_blank"
                      />,
                    ]}
                  />
                </li>
                <li>
                  <a href="https://twitter.com/hunterlre" target="_blank">
                    {t('feedback.twitter')}
                  </a>
                </li>
                <li>
                  <a href="https://t.me/yiluxiangbeigp" target="_blank">
                    {t('feedback.telegram')}
                  </a>
                </li>
              </ul>
              <details id="debugging-container">
                <summary>
                  {t('debugging.heading')} ({__COMMIT_HASH__})
                </summary>
                <div>
                  {t('debugging.gameData')}:{' '}
                  <button
                    type="button"
                    onClick={() => {
                      // Construct URL
                      const data = exportGameData();
                      const str = JSON.stringify({
                        version: 1,
                        exportDate: new Date(),
                        data,
                      });
                      const bytes = new TextEncoder().encode(str);
                      const blob = new Blob([bytes], {
                        type: 'application/json;charset=utf-8',
                      });
                      const url = URL.createObjectURL(blob);

                      // Trigger download
                      const $a = document.createElement('a');
                      document.body.appendChild($a);
                      $a.style = 'display: none';
                      $a.href = url;
                      $a.download = 'chengyu-wordle.gamedata.json';
                      $a.click();

                      // Clean up
                      URL.revokeObjectURL(url);
                      $a.remove();
                    }}
                  >
                    {t('debugging.export')}
                  </button>{' '}
                  <label class="input-file-button">
                    <input
                      type="file"
                      accept=".json"
                      onChange={(event) => {
                        if (window.FileReader) {
                          if (confirm(t('debugging.confirmImport'))) {
                            try {
                              const fileList = event.target.files;
                              const file = fileList[0];
                              const reader = new FileReader();
                              reader.addEventListener('load', (e) => {
                                const gameData = JSON.parse(
                                  e.target.result,
                                ).data;
                                const overrides = confirm(
                                  t('debugging.confirmOverride'),
                                );
                                importGameData(gameData, overrides);
                              });
                              reader.readAsText(file);
                            } catch (e) {
                              alert(t('debugging.importFailed'));
                            }
                          }
                        } else {
                          alert(t('debugging.importUnsupported'));
                        }
                      }}
                    />
                    <button type="button">{t('debugging.import')}</button>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(t('debugging.confirmResetGame'))) {
                      LS.removeItem(KEY_PREFIX + currentGame.id);
                      location.reload();
                    }
                  }}
                >
                  {t('debugging.resetGame')}
                </button>
                &nbsp;
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(t('debugging.confirmClearDB'))) {
                      clearGames();
                      location.reload();
                    }
                  }}
                >
                  {t('debugging.clearDB')}
                </button>
              </details>
            </>
          )}
        </div>
      </div>
      {showDashboard && (
        <div
          id="dashboard-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-title"
        >
          <CloseIcon
            height="24"
            width="24"
            class="close"
            label={t('game.closeDialog')}
            onClick={() => {
              setShowDashboard(false);
            }}
          />
          <IdiomsDashboard />
        </div>
      )}
      <Toaster
        containerStyle={{
          top: '3.5em',
        }}
        toastOptions={{
          className: 'toast',
          style: {
            pointerEvents: 'none',
          },
        }}
      />
    </>
  );
}
