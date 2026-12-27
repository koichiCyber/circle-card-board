import * as THREE from 'three';
import './style.css';
import { SoundEngine } from './audio/SoundEngine';
import { BoardStateManager } from './game/boardState';
import { getActionBlock } from './game/evidence';
import { BoardScene } from './scene/BoardScene';
import { CardManager } from './scene/CardManager';
import type { CardCategory, GameMode, LangMode } from './types';
import { HudOverlay } from './ui/HudOverlay';

function bootstrap(): void {
  const app = document.getElementById('app');
  if (!app) {
    throw new Error('Root #app element not found');
  }

  app.style.position = 'relative';
  app.style.width = '100vw';
  app.style.height = '100dvh';
  app.style.overflow = 'hidden';

  const sceneContainer = document.createElement('div');
  sceneContainer.style.width = '100%';
  sceneContainer.style.height = '100%';
  app.appendChild(sceneContainer);

  const stateManager = new BoardStateManager(4, 'team');
  const boardScene = new BoardScene(sceneContainer);
  const cardManager = new CardManager(boardScene.getCardGroup());
  const soundEngine = new SoundEngine();
  let lastAnimId = 0;
  let modalOpen = false;
  // The clock stops while a window is open or the player is in another tab
  const syncTimerPause = () => stateManager.setTimerPaused(modalOpen || document.hidden);
  document.addEventListener('visibilitychange', syncTimerPause);
  let prevPhase: string | null = null;
  let prevActiveSeat: number | null = null;
  let prevCheckingSeat: number | null = null;
  let prevGameStatus: string | null = null;
  let prevTurnTimeLeft = 30;

  const unlockAudio = () => soundEngine.unlock();
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('keydown', unlockAudio, { once: true });

  const lockSeatZeroCamera = () => {
    boardScene.setCameraPreset('seat', stateManager.localSeat);
  };

  lockSeatZeroCamera();

  const hud = new HudOverlay(app, {
    onCreateRoom: (hostName: string) => {
      stateManager.createRoom(hostName);
    },
    onAddPlayer: (name: string) => {
      stateManager.addLobbyPlayer(name);
    },
    onRemovePlayer: (seatIndex: number) => {
      stateManager.removeLobbyPlayer(seatIndex);
    },
    onUpdateSettings: (opts: {
      mode?: GameMode;
      rolesOn?: boolean;
      maxRounds?: number;
    }) => {
      stateManager.updateSettings(opts);
    },
    onStartGame: () => {
      stateManager.startGame();
      lockSeatZeroCamera();
    },
    onBackToLobby: () => {
      stateManager.backToLobby();
    },
    onLeave: () => {
      stateManager.leaveToMenu();
    },
    onSetLang: (lang: LangMode) => {
      stateManager.setLang(lang);
    },
    onToggleNotebook: () => {
      soundEngine.playCardSnap();
      stateManager.toggleNotebook();
    },
    onTogglePov: () => {
      soundEngine.playCardSnap();
      stateManager.togglePovMode();
    },
    onSuggest: (s: string, w: string, l: string) => {
      stateManager.suggest(s, w, l);
    },
    onAccuse: (s: string, w: string, l: string) => {
      stateManager.accuse(s, w, l);
    },
    onDisprove: (cardKey: string) => {
      stateManager.disproveWithCard(cardKey);
    },
    onWithhold: () => {
      stateManager.withholdAsAccomplice();
    },
    onUsePower: (targetSeat?: number, cat?: CardCategory) => {
      soundEngine.playPower();
      stateManager.useRolePower(targetSeat, cat);
    },
    onFlip: () => {
      stateManager.flipSelectedCard();
    },
    onEndTurn: () => {
      stateManager.endTurn();
    },
    onReset: () => {
      stateManager.resetBoard();
      lockSeatZeroCamera();
    },
    onSeatCountChange: (seatCount: number) => {
      stateManager.resetBoard(seatCount);
      lockSeatZeroCamera();
    },
    onModeChange: (mode: GameMode) => {
      stateManager.setGameMode(mode);
      lockSeatZeroCamera();
    },
    onCameraPreset: () => {
      lockSeatZeroCamera();
    },
    onModalChange: (isOpen: boolean) => {
      modalOpen = isOpen;
      syncTimerPause();
    },
    isMuted: () => soundEngine.isMuted(),
    onToggleMute: () => soundEngine.toggleMuted(),
  });

  let lastClickedCard: { cardId: string; time: number } | null = null;
  let currentHoveredCardId: string | null = null;

  boardScene.setCardRaycaster((raycaster) => cardManager.raycastCard(raycaster));
  boardScene.onCardHover((cardId) => {
    if (cardId && cardId !== currentHoveredCardId) {
      soundEngine.playHover();
    }
    currentHoveredCardId = cardId;
    cardManager.setHoveredCard(cardId);

    // Large readable copy, only for cards this player is allowed to see.
    const snapshot = stateManager.getSnapshot();
    const isOwn =
      cardId !== null &&
      snapshot.cards.some((c) => c.id === cardId && c.ownerSeat === snapshot.localSeat);
    hud.setCardPreview(isOwn ? cardManager.getCardFaceCanvas(cardId) : null);
  });

  boardScene.onCardClick((cardId) => {
    const snapshot = stateManager.getSnapshot();
    if (snapshot.phase !== 'play') return;
    const clickedCard = snapshot.cards.find((c) => c.id === cardId);
    if (!clickedCard || clickedCard.isSecretTarget) {
      return;
    }
    if (clickedCard.ownerSeat !== snapshot.localSeat) {
      return;
    }
    soundEngine.playCardSnap();
    if (
      snapshot.pending &&
      snapshot.pending.disprover === snapshot.localSeat &&
      snapshot.pending.matchCardKeys.includes(clickedCard.cardKey)
    ) {
      stateManager.disproveWithCard(clickedCard.cardKey);
      return;
    }
    lastClickedCard = { cardId, time: performance.now() };
    stateManager.selectCard(cardId);
  });

  boardScene.onEmptyClick(() => {
    const snapshot = stateManager.getSnapshot();
    if (snapshot.phase !== 'play') return;
    if (snapshot.notebookOpen) {
      stateManager.toggleNotebook();
      return;
    }
    if (snapshot.selectedCardId !== null) {
      stateManager.selectCard(null);
    }
  });

  boardScene.onUpdate((dt, camera) => {
    cardManager.update(dt, camera);
  });

  boardScene.onHypothesisPick((cat, cardKey) => {
    soundEngine.playPin();
    stateManager.pickHypothesisCard(cat, cardKey);
  });

  boardScene.onEvidenceBoardClick(() => {
    stateManager.setPovMode('board');
  });

  boardScene.onBoardAction((action) => {
    const snapshot = stateManager.getSnapshot();
    if (snapshot.phase !== 'play') return;
    if (action === 'back') {
      stateManager.setPovMode('table');
      return;
    }
    if (getActionBlock(snapshot, action)) return;
    const { s, w, l } = snapshot.selectedHypothesis;
    if (!s || !w || !l) return;
    if (action === 'suggest') {
      stateManager.suggest(s, w, l);
    } else if (action === 'accuse') {
      stateManager.accuse(s, w, l);
    }
  });

  boardScene.onNotebookCellClick((cardKey, seat) => {
    soundEngine.playPin();
    stateManager.cycleNotebookMark(cardKey, seat);
  });

  boardScene.onNotebookOutsideClick(() => {
    if (stateManager.getSnapshot().notebookOpen) {
      stateManager.toggleNotebook();
    }
  });

  boardScene.onTurnBellClick(() => {
    const snap = stateManager.getSnapshot();
    if (
      snap.phase !== 'play' ||
      snap.gameStatus !== 'playing' ||
      snap.pending ||
      snap.activeSeat !== snap.localSeat
    ) {
      return;
    }
    soundEngine.playTurnBell();
    stateManager.endTurn();
  });

  boardScene.onRolePlaqueClick(() => {
    const snap = stateManager.getSnapshot();
    if (snap.phase !== 'play') return;
    soundEngine.playCardSnap();
    hud.openRoleModal();
  });

  boardScene.onCenterGunClick(() => {
    const toggled = stateManager.toggleGunAim();
    if (toggled && stateManager.getSnapshot().gunAiming) {
      soundEngine.playCockHammer();
    }
  });

  boardScene.onPlayerClick((seatIndex) => {
    const snap = stateManager.getSnapshot();
    if (
      snap.phase !== 'play' ||
      snap.gameStatus !== 'playing' ||
      snap.pending ||
      snap.activeSeat !== snap.localSeat ||
      seatIndex === snap.localSeat
    ) {
      return;
    }
    if (snap.gunAiming) {
      stateManager.shootPlayer(seatIndex);
      return;
    }
    if (!snap.rolesOn) {
      return;
    }
    const role = snap.rolesBySeat[snap.localSeat];
    const usage = snap.usedBySeat[snap.localSeat];
    if (role === 'police' && !usage?.power && !snap.eliminatedSeats.includes(seatIndex)) {
      soundEngine.playPower();
      stateManager.useRolePower(seatIndex);
    } else if (
      (role === 'detective' && usage?.lastRound !== snap.round) ||
      (role === 'reporter' && !usage?.power)
    ) {
      soundEngine.playPin();
      hud.promptPowerCategory(seatIndex);
    }
  });

  const handleKeyDown = (event: KeyboardEvent) => {
    const activeTag = (document.activeElement?.tagName ?? '').toUpperCase();
    if (activeTag === 'INPUT' || activeTag === 'SELECT' || activeTag === 'TEXTAREA') {
      return;
    }
    if (event.key === 'q' || event.key === 'Q') {
      stateManager.toggleNotebook();
    } else if (event.key === 'b' || event.key === 'B') {
      stateManager.togglePovMode();
    } else if (event.key === 'h' || event.key === 'H') {
      hud.toggleHistory();
    } else if (event.key === 'Escape') {
      const snap = stateManager.getSnapshot();
      if (snap.gunAiming) {
        stateManager.toggleGunAim();
      } else if (snap.notebookOpen) {
        stateManager.toggleNotebook();
      } else if (snap.povMode === 'board') {
        stateManager.setPovMode('table');
      }
    }
  };
  window.addEventListener('keydown', handleKeyDown);

  const dblClickRaycaster = new THREE.Raycaster();
  const dblClickNdc = new THREE.Vector2();
  const handleDblClick = (event: MouseEvent) => {
    const snapshot = stateManager.getSnapshot();
    if (
      snapshot.phase !== 'play' ||
      !snapshot.pending ||
      snapshot.pending.disprover !== snapshot.localSeat
    ) {
      return;
    }
    const rect = sceneContainer.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    dblClickNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    dblClickNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    dblClickRaycaster.setFromCamera(dblClickNdc, boardScene.getCamera());
    let hitCardId = cardManager.raycastCard(dblClickRaycaster);
    if (!hitCardId && lastClickedCard && performance.now() - lastClickedCard.time < 650) {
      hitCardId = lastClickedCard.cardId;
    }
    if (!hitCardId && currentHoveredCardId) {
      hitCardId = currentHoveredCardId;
    }
    if (!hitCardId) {
      hitCardId = cardManager.getHoveredCardId();
    }
    if (!hitCardId) return;

    const card = snapshot.cards.find((c) => c.id === hitCardId);
    if (
      card &&
      !card.isSecretTarget &&
      card.ownerSeat === snapshot.localSeat &&
      snapshot.pending.matchCardKeys.includes(card.cardKey)
    ) {
      stateManager.disproveWithCard(card.cardKey);
    }
  };
  sceneContainer.addEventListener('dblclick', handleDblClick);

  stateManager.subscribe((snapshot) => {
    const isPlaying = snapshot.phase === 'play';
    const highlightCardKeys =
      isPlaying && snapshot.pending && snapshot.pending.disprover === snapshot.localSeat
        ? snapshot.pending.matchCardKeys
        : undefined;
    boardScene.syncSlots(isPlaying ? snapshot.slots : [], snapshot.activeSeat);
    boardScene.setPovMode(isPlaying ? snapshot.povMode : 'table');
    cardManager.syncCards(
      isPlaying ? snapshot.cards : [],
      isPlaying ? snapshot.slots : [],
      snapshot.selectedCardId,
      snapshot.localSeat,
      'seat',
      isPlaying ? snapshot.povMode : 'table',
      highlightCardKeys
    );
    boardScene.highlightValidSlots([]);
    boardScene.syncCommandTray(snapshot);
    boardScene.syncCenterGun(snapshot);
    boardScene.syncNotebook3D(snapshot, boardScene.getCamera());
    if (isPlaying && snapshot.lastAnimation && snapshot.lastAnimation.id !== lastAnimId) {
      lastAnimId = snapshot.lastAnimation.id;
      cardManager.triggerAnimation(snapshot.lastAnimation, snapshot.slots);
      boardScene.triggerAnimationEffect(snapshot.lastAnimation);
      if (snapshot.lastAnimation.kind === 'suggest') {
        soundEngine.playSuggest();
      } else if (snapshot.lastAnimation.kind === 'show') {
        soundEngine.playReveal();
      } else if (snapshot.lastAnimation.kind === 'accuse') {
        soundEngine.playAccuse(snapshot.lastAnimation.correct);
      } else if (snapshot.lastAnimation.kind === 'gunshot') {
        soundEngine.playGunshot(snapshot.lastAnimation.hitAccomplice);
      }
    }

    if (isPlaying) {
      if (
        prevPhase === 'play' &&
        snapshot.activeSeat === snapshot.localSeat &&
        prevActiveSeat !== snapshot.localSeat
      ) {
        soundEngine.playTurnBell();
      }
      const checkingSeat = snapshot.pending?.checkingSeat ?? null;
      if (checkingSeat !== null && checkingSeat !== prevCheckingSeat) {
        soundEngine.playChainTick();
      }
      if (prevGameStatus === 'playing' && snapshot.gameStatus === 'won') {
        soundEngine.playAccuse(true);
      }
      if (
        snapshot.activeSeat === snapshot.localSeat &&
        !snapshot.pending &&
        snapshot.turnTimeLeft <= 5 &&
        snapshot.turnTimeLeft > 0 &&
        snapshot.turnTimeLeft < prevTurnTimeLeft
      ) {
        soundEngine.playTimerTick();
      }
      prevActiveSeat = snapshot.activeSeat;
      prevCheckingSeat = checkingSeat;
      prevGameStatus = snapshot.gameStatus;
      prevTurnTimeLeft = snapshot.turnTimeLeft;
    } else {
      prevActiveSeat = null;
      prevCheckingSeat = null;
      prevGameStatus = null;
      prevTurnTimeLeft = 30;
    }
    prevPhase = snapshot.phase;
    const inActivePlay =
      snapshot.phase === 'play' && snapshot.gameStatus === 'playing';
    const highTension =
      snapshot.gunAiming ||
      snapshot.pending?.disprover === snapshot.localSeat ||
      (snapshot.activeSeat === snapshot.localSeat &&
        !snapshot.pending &&
        snapshot.turnTimeLeft <= 8);
    soundEngine.updateTension(inActivePlay, highTension);
    hud.update(snapshot);
  });

}

/** Card and tag textures are drawn once, so the fonts have to be in first. */
async function start(): Promise<void> {
  const fonts = Promise.all([
    document.fonts.load("700 16px 'Inter'"),
    document.fonts.load("700 16px 'Playfair Display'"),
  ]).catch(() => undefined);
  await Promise.race([fonts, new Promise((done) => window.setTimeout(done, 2500))]);
  const boot = document.getElementById('boot');
  try {
    bootstrap();
    boot?.remove();
  } catch (error) {
    console.error(error);
    document.querySelectorAll('#app > *').forEach((el) => el.remove());
    if (boot) {
      boot.textContent =
        'Manor Mystery could not start. It needs a browser with 3D graphics (WebGL) turned on. Try updating your browser, or open the game on another device.';
    }
  }
}

void start();
